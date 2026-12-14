import assert from 'node:assert/strict';
import test from 'node:test';
import {
  constantTimeSecretEqual,
  evaluateScheduledMeetingState,
  verifyCronRequestAuth,
  type ScheduledRowSnapshot,
} from './cronProcessorUtils';

test('constantTimeSecretEqual matches identical strings and rejects mismatches', async () => {
  assert.equal(await constantTimeSecretEqual('super-secret-value', 'super-secret-value'), true);
  assert.equal(await constantTimeSecretEqual('super-secret-value', 'super-secret-valuE'), false);
  assert.equal(await constantTimeSecretEqual('short', 'much-longer-secret'), false);
});

test('verifyCronRequestAuth fails closed when CRON_SECRET is missing and authenticates Bearer/header tokens', async () => {
  const unconfigured = await verifyCronRequestAuth(
    new Request('https://example.com/api/push/cron', {
      method: 'POST',
      headers: { Authorization: 'Bearer anything' },
    }),
    ''
  );
  assert.equal(unconfigured.authorized, false);
  assert.equal(unconfigured.status, 503);

  const missingHeader = await verifyCronRequestAuth(
    new Request('https://example.com/api/push/cron', { method: 'POST' }),
    'cron-secret-123'
  );
  assert.equal(missingHeader.authorized, false);
  assert.equal(missingHeader.status, 401);

  const wrongSecret = await verifyCronRequestAuth(
    new Request('https://example.com/api/push/cron', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-secret' },
    }),
    'cron-secret-123'
  );
  assert.equal(wrongSecret.authorized, false);
  assert.equal(wrongSecret.status, 401);

  const validBearer = await verifyCronRequestAuth(
    new Request('https://example.com/api/push/cron', {
      method: 'POST',
      headers: { Authorization: 'Bearer cron-secret-123' },
    }),
    'cron-secret-123'
  );
  assert.equal(validBearer.authorized, true);
  assert.equal(validBearer.status, 200);

  const validHeader = await verifyCronRequestAuth(
    new Request('https://example.com/api/push/cron', {
      method: 'POST',
      headers: { 'X-Cron-Secret': 'cron-secret-123' },
    }),
    'cron-secret-123'
  );
  assert.equal(validHeader.authorized, true);
});

function makeRow(overrides: Partial<ScheduledRowSnapshot> = {}): ScheduledRowSnapshot {
  return {
    id: 'sched-1',
    user_id: 'user-1',
    meeting_id: 'mtg-1',
    interval_minutes: 15,
    scheduled_for: '2026-12-14T09:45:00.000Z',
    status: 'pending',
    attempts: 0,
    sent_at: null,
    meetings: {
      id: 'mtg-1',
      title: 'Architecture Review',
      client_company: 'Acme Corp',
      meeting_date: '2026-12-14',
      start_time: '10:00',
      status: 'Scheduled',
    },
    ...overrides,
  };
}

test('evaluateScheduledMeetingState prevents duplicate sends and cancels non-scheduled meetings', () => {
  const nowMs = new Date('2026-12-14T09:45:30.000Z').getTime();

  const alreadySent = evaluateScheduledMeetingState(
    makeRow({ sent_at: '2026-12-14T09:45:05.000Z' }),
    'UTC',
    nowMs
  );
  assert.equal(alreadySent.action, 'skip-already-sent');

  const cancelledMeeting = evaluateScheduledMeetingState(
    makeRow({
      meetings: {
        id: 'mtg-1',
        title: 'Architecture Review',
        client_company: 'Acme Corp',
        meeting_date: '2026-12-14',
        start_time: '10:00',
        status: 'Cancelled',
      },
    }),
    'UTC',
    nowMs
  );
  assert.equal(cancelledMeeting.action, 'cancel');

  const deletedMeeting = evaluateScheduledMeetingState(
    makeRow({ meetings: null }),
    'UTC',
    nowMs
  );
  assert.equal(deletedMeeting.action, 'cancel');
});

test('evaluateScheduledMeetingState detects rescheduled meetings and expired windows', () => {
  const nowMs = new Date('2026-12-14T09:45:30.000Z').getTime();

  // Meeting moved from 10:00 to 14:00 -> reminder moves from 09:45 to 13:45
  const rescheduled = evaluateScheduledMeetingState(
    makeRow({
      meetings: {
        id: 'mtg-1',
        title: 'Architecture Review',
        client_company: 'Acme Corp',
        meeting_date: '2026-12-14',
        start_time: '14:00',
        status: 'Scheduled',
      },
    }),
    'UTC',
    nowMs
  );
  assert.equal(rescheduled.action, 'reschedule');
  if (rescheduled.action === 'reschedule') {
    assert.equal(rescheduled.newScheduledFor, '2026-12-14T13:45:00.000Z');
  }

  // Due 25 minutes ago (>15m lateness window) -> cancel instead of stale push
  const expiredWindow = evaluateScheduledMeetingState(
    makeRow(),
    'UTC',
    new Date('2026-12-14T10:10:00.000Z').getTime()
  );
  assert.equal(expiredWindow.action, 'cancel');

  // Within active 15m window and meeting still matches -> deliver
  const onTime = evaluateScheduledMeetingState(makeRow(), 'UTC', nowMs);
  assert.equal(onTime.action, 'deliver');
});

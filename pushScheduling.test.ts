import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildScheduledNotificationsForMeeting,
  formatPushNotificationPayload,
  normalizePushIntervals,
  reconcileScheduledNotifications,
  zonedDateTimeToUtcMs,
} from './pushScheduling.ts';

test('normalizePushIntervals filters invalid values, deduplicates, and sorts descending', () => {
  assert.deepEqual(normalizePushIntervals([15, 1440, 15, 999, 0, -5, 60]), [1440, 60, 15, 0]);
  assert.deepEqual(normalizePushIntervals(null), []);
});

test('zonedDateTimeToUtcMs accurately maps wall-clock date/time in UTC and America/New_York', () => {
  const utcMs = zonedDateTimeToUtcMs('2026-10-14', '10:00', 'UTC');
  assert.equal(new Date(utcMs).toISOString(), '2026-10-14T10:00:00.000Z');

  // In October (EDT, UTC-4), 10:00 AM America/New_York == 14:00 UTC
  const nyMs = zonedDateTimeToUtcMs('2026-10-14', '10:00', 'America/New_York');
  assert.equal(new Date(nyMs).toISOString(), '2026-10-14T14:00:00.000Z');
});

test('buildScheduledNotificationsForMeeting skips cancelled/completed and elapsed intervals', () => {
  const now = new Date('2026-10-14T09:40:00.000Z');

  // Cancelled meeting produces zero scheduled notifications
  assert.deepEqual(
    buildScheduledNotificationsForMeeting(
      {
        id: 'm1',
        userId: 'u1',
        date: '2026-10-14',
        startTime: '10:00',
        status: 'Cancelled',
        pushReminderIntervals: [60, 15, 5, 0],
      },
      [1440, 60, 15],
      'UTC',
      now
    ),
    []
  );

  // Scheduled meeting in 20 minutes: 60m already passed, 15m/5m/0m remain valid
  const planned = buildScheduledNotificationsForMeeting(
    {
      id: 'm2',
      userId: 'u1',
      date: '2026-10-14',
      startTime: '10:00',
      status: 'Scheduled',
      pushReminderIntervals: [60, 15, 5, 0],
    },
    [1440, 60, 15],
    'UTC',
    now
  );

  assert.deepEqual(
    planned.map((p) => p.intervalMinutes),
    [15, 5, 0]
  );
  assert.equal(planned[0].scheduledFor, '2026-10-14T09:45:00.000Z');
  assert.equal(planned[2].scheduledFor, '2026-10-14T10:00:00.000Z');
});

test('reconcileScheduledNotifications prevents duplicates and cancels removed intervals', () => {
  const existing = [
    {
      id: 'row-60',
      meetingId: 'm1',
      intervalMinutes: 60,
      scheduledFor: '2026-10-14T09:00:00.000Z',
      status: 'sent' as const,
    },
    {
      id: 'row-30',
      meetingId: 'm1',
      intervalMinutes: 30,
      scheduledFor: '2026-10-14T09:30:00.000Z',
      status: 'pending' as const,
    },
  ];

  const desired = [
    {
      meetingId: 'm1',
      userId: 'u1',
      intervalMinutes: 60 as const,
      scheduledFor: '2026-10-14T09:00:00.000Z',
      dedupeKey: 'm1:60',
    },
    {
      meetingId: 'm1',
      userId: 'u1',
      intervalMinutes: 15 as const,
      scheduledFor: '2026-10-14T09:45:00.000Z',
      dedupeKey: 'm1:15',
    },
  ];

  const plan = reconcileScheduledNotifications(existing, desired);
  assert.deepEqual(plan.toCancelIds, ['row-30']);
  assert.deepEqual(
    plan.toUpsert.map((u) => u.intervalMinutes),
    [15]
  );

  // If meeting time changed, previously sent 60m gets rescheduled cleanly
  const rescheduledPlan = reconcileScheduledNotifications(existing, [
    {
      meetingId: 'm1',
      userId: 'u1',
      intervalMinutes: 60 as const,
      scheduledFor: '2026-10-14T11:00:00.000Z',
      dedupeKey: 'm1:60',
    },
  ]);
  assert.deepEqual(
    rescheduledPlan.toUpsert.map((u) => u.intervalMinutes),
    [60]
  );
});

test('formatPushNotificationPayload builds structured PrimeMeet message and deep link', () => {
  const payload = formatPushNotificationPayload(
    {
      id: 'mtg-123',
      title: 'Enterprise Architecture Review',
      clientCompany: 'Meridian Financial',
      date: '2026-10-14',
      startTime: '14:30',
    },
    15,
    'America/New_York'
  );

  assert.equal(payload.title, 'PRIMEMEET');
  assert.match(payload.body, /Client: Meridian Financial/);
  assert.match(payload.body, /Meeting: Enterprise Architecture Review/);
  assert.match(payload.body, /2:30 PM \(America\/New_York\)/);
  assert.match(payload.body, /Starts in 15 minutes/);
  assert.equal(payload.url, '/meetings?meetingId=mtg-123');
  assert.equal(payload.requireInteraction, false);

  const urgent = formatPushNotificationPayload(
    {
      id: 'mtg-123',
      title: 'Enterprise Architecture Review',
      clientCompany: 'Meridian Financial',
      date: '2026-10-14',
      startTime: '14:30',
    },
    5,
    'UTC'
  );
  assert.equal(urgent.requireInteraction, true);
});

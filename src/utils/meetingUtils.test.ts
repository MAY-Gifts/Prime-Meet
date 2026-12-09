import test from 'node:test';
import assert from 'node:assert/strict';
import type { Meeting, MeetingFormInput } from '../types/meeting';
import {
  buildDuplicateDefaults,
  buildFollowUpDefaults,
  computeDashboardMetrics,
  computeEndTimeFromDuration,
  computeReminderTriggerTime,
  computeWeeklyBreakdown,
  exportMeetingsToJson,
  filterMeetings,
  formatDuration,
  formatPrepBriefMarkdown,
  generateIcsContent,
  getClientHistory,
  isSupabaseSchemaMissingError,
  rescheduleMeetingFromDates,
  sanitizeAvatarUrl,
  sanitizeHttpUrl,
  sanitizeMailtoEmail,
  toFullCalendarEvent,
  toLocalDateString,
  validateMeetingInput,
  validatePasswordStrength,
} from './meetingUtils';

function makeMeeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: 'm-1',
    userId: 'u-1',
    title: 'Architecture Discovery',
    clientCompany: 'Northstar Logistics',
    contactPerson: 'Maya Lin',
    contactEmail: 'maya@northstar.io',
    category: 'Discovery',
    date: '2026-12-09',
    startTime: '14:00',
    endTime: '15:00',
    physicalLocation: '',
    onlineUrl: 'https://meet.google.com/abc-defg-hij',
    agenda: 'Review current ETL pipeline and latency SLAs.',
    notes: '',
    reminderMinutes: 15,
    status: 'Scheduled',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

test('computeDashboardMetrics counts today, upcoming, this week, and completed accurately', () => {
  // Reference: Wednesday Dec 9, 2026 at 10:00 local
  const now = new Date(2026, 11, 9, 10, 0, 0);
  const meetings: Meeting[] = [
    makeMeeting({ id: '1', date: '2026-12-09', startTime: '09:00', endTime: '09:45', status: 'Completed' }),
    makeMeeting({ id: '2', date: '2026-12-09', startTime: '14:00', endTime: '15:00', status: 'Scheduled' }),
    makeMeeting({ id: '3', date: '2026-12-10', startTime: '11:00', endTime: '12:00', status: 'Scheduled' }),
    makeMeeting({ id: '4', date: '2026-12-15', startTime: '16:00', endTime: '17:00', status: 'Scheduled' }),
    makeMeeting({ id: '5', date: '2026-12-09', startTime: '16:00', endTime: '17:00', status: 'Cancelled' }),
  ];

  const metrics = computeDashboardMetrics(meetings, now);
  assert.equal(metrics.todayCount, 2); // 1 completed + 1 scheduled today (excludes cancelled)
  assert.equal(metrics.upcomingCount, 3); // id 2, 3, 4
  assert.equal(metrics.thisWeekCount, 3); // id 1, 2, 3 (Mon Dec 7 - Sun Dec 13)
  assert.equal(metrics.completedCount, 1);
  assert.deepEqual(metrics.todayMeetings.map((m) => m.id), ['1', '2']);
});

test('filterMeetings searches across title, client, contact, and filters by category and status', () => {
  const meetings: Meeting[] = [
    makeMeeting({ id: '1', title: 'Security Deep Dive', clientCompany: 'Acme Corp', category: 'Technical Discussion', status: 'Scheduled' }),
    makeMeeting({ id: '2', title: 'Executive Demo', clientCompany: 'Beta Health', category: 'Product Demonstration', status: 'Completed' }),
    makeMeeting({ id: '3', title: 'Pricing Review', clientCompany: 'Acme Corp', category: 'Proposal Presentation', status: 'Cancelled' }),
  ];

  assert.equal(
    filterMeetings(meetings, { search: 'acme', category: 'All', status: 'All' }).length,
    2
  );
  assert.equal(
    filterMeetings(meetings, { search: '', category: 'Product Demonstration', status: 'Completed' }).length,
    1
  );
  assert.equal(
    filterMeetings(meetings, { search: 'nonexistent', category: 'All', status: 'All' }).length,
    0
  );
});

test('validateMeetingInput catches missing required fields, bad time range, invalid email and url', () => {
  const invalid: MeetingFormInput = {
    title: '  ',
    clientCompany: '',
    contactPerson: 'Alex',
    contactEmail: 'not-an-email',
    category: 'Discovery',
    date: '2026-12-09',
    startTime: '15:00',
    endTime: '14:00',
    physicalLocation: '',
    onlineUrl: 'ftp://invalid-scheme',
    agenda: '',
    notes: '',
    reminderMinutes: 15,
    status: 'Scheduled',
  };

  const errors = validateMeetingInput(invalid);
  assert.ok(errors.title);
  assert.ok(errors.clientCompany);
  assert.ok(errors.contactEmail);
  assert.ok(errors.endTime);
  assert.ok(errors.onlineUrl);

  const valid: MeetingFormInput = {
    ...invalid,
    title: 'Q1 POC Check-in',
    clientCompany: 'Vanguard Systems',
    contactEmail: 'alex@vanguard.com',
    endTime: '16:00',
    onlineUrl: 'https://zoom.us/j/123456',
  };
  assert.deepEqual(validateMeetingInput(valid), {});
});

test('computeReminderTriggerTime calculates exact reminder timestamp for scheduled meetings', () => {
  const scheduled = makeMeeting({ date: '2026-12-09', startTime: '14:00', reminderMinutes: 30, status: 'Scheduled' });
  const trigger = computeReminderTriggerTime(scheduled);
  assert.ok(trigger !== null);
  assert.equal(trigger.getHours(), 13);
  assert.equal(trigger.getMinutes(), 30);

  const cancelled = makeMeeting({ status: 'Cancelled', reminderMinutes: 30 });
  assert.equal(computeReminderTriggerTime(cancelled), null);
});

test('rescheduleMeetingFromDates preserves duration and formats updated date/time', () => {
  const original = makeMeeting({ date: '2026-12-09', startTime: '10:00', endTime: '10:45' });
  const newStart = new Date(2026, 11, 11, 13, 15, 0);
  const updated = rescheduleMeetingFromDates(original, newStart, null);
  assert.equal(updated.date, '2026-12-11');
  assert.equal(updated.startTime, '13:15');
  assert.equal(updated.endTime, '14:00');
});

test('toFullCalendarEvent and formatDuration return expected shapes', () => {
  const m = makeMeeting({ startTime: '09:30', endTime: '11:00' });
  assert.equal(formatDuration(m.startTime, m.endTime), '1h 30m');
  const evt = toFullCalendarEvent(m);
  assert.equal(evt.id, m.id);
  assert.equal(evt.start, '2026-12-09T09:30:00');
  assert.equal(evt.end, '2026-12-09T11:00:00');
  assert.equal(toLocalDateString(new Date(2026, 0, 5)), '2026-01-05');
});

test('isSupabaseSchemaMissingError detects schema cache and missing table errors', () => {
  assert.equal(
    isSupabaseSchemaMissingError(
      "Unable to load meetings: Could not find the table 'public.meetings' in the schema cache"
    ),
    true
  );
  assert.equal(
    isSupabaseSchemaMissingError('relation "public.profiles" does not exist'),
    true
  );
  assert.equal(isSupabaseSchemaMissingError('Invalid login credentials'), false);
});

test('sanitizeHttpUrl and sanitizeMailtoEmail reject unsafe schemes and malformed inputs', () => {
  assert.equal(sanitizeHttpUrl('https://meet.google.com/abc'), 'https://meet.google.com/abc');
  assert.equal(sanitizeHttpUrl('http://localhost:3000/room'), 'http://localhost:3000/room');
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeHttpUrl('vbscript:msgbox(1)'), null);
  assert.equal(sanitizeHttpUrl('   '), null);

  assert.equal(sanitizeMailtoEmail('maya@northstar.io'), 'maya@northstar.io');
  assert.equal(sanitizeMailtoEmail('bad\ncc@evil.com'), null);
  assert.equal(sanitizeMailtoEmail('not-email'), null);
});

test('validatePasswordStrength enforces minimum length and character diversity', () => {
  assert.equal(validatePasswordStrength('short').valid, false);
  assert.equal(validatePasswordStrength('alllowercase1').valid, false);
  assert.equal(validatePasswordStrength('NoDigitsHere').valid, false);
  const strong = validatePasswordStrength('Presales2026!');
  assert.equal(strong.valid, true);
  assert.deepEqual(strong.checks, {
    minLength: true,
    hasUpper: true,
    hasLower: true,
    hasNumber: true,
  });
});

test('generateIcsContent and formatPrepBriefMarkdown produce RFC-5545 and markdown briefs', () => {
  const m = makeMeeting({
    title: 'POC Review, Phase 2',
    physicalLocation: 'HQ; Room 4',
    onlineUrl: 'javascript:alert(1)', // should be stripped from ICS and brief!
    notes: 'Confirmed SOC2 timeline.',
  });
  const ics = generateIcsContent(m);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('DTSTART:20261209T140000'));
  assert.ok(ics.includes('DTEND:20261209T150000'));
  assert.ok(ics.includes('SUMMARY:POC Review\\, Phase 2 (Northstar Logistics)'));
  assert.ok(ics.includes('LOCATION:HQ\\; Room 4'));
  assert.ok(!ics.includes('javascript:'));

  const brief = formatPrepBriefMarkdown(m);
  assert.ok(brief.includes('# POC Review, Phase 2'));
  assert.ok(brief.includes('**Client:** Northstar Logistics'));
  assert.ok(brief.includes('Confirmed SOC2 timeline.'));
  assert.ok(!brief.includes('javascript:'));
});

test('getClientHistory, buildFollowUpDefaults, buildDuplicateDefaults, and computeEndTimeFromDuration work cleanly', () => {
  const meetings: Meeting[] = [
    makeMeeting({ id: 'm-1', clientCompany: 'Northstar Logistics', date: '2026-12-09', startTime: '14:00' }),
    makeMeeting({ id: 'm-2', clientCompany: 'northstar logistics ', date: '2026-12-02', startTime: '09:00', status: 'Completed' }),
    makeMeeting({ id: 'm-3', clientCompany: 'Other Co', date: '2026-12-05', startTime: '11:00' }),
    makeMeeting({ id: 'm-4', clientCompany: 'Northstar Logistics', date: '2026-12-11', startTime: '16:00' }),
  ];

  const history = getClientHistory(meetings, 'Northstar Logistics', 'm-1');
  assert.deepEqual(history.map((h) => h.id), ['m-4', 'm-2']);

  assert.equal(computeEndTimeFromDuration('09:30', 45), '10:15');
  assert.equal(computeEndTimeFromDuration('23:30', 60), '23:59');

  const refNow = new Date(2026, 11, 9, 10, 0, 0);
  const followUp = buildFollowUpDefaults(meetings[0], 60, refNow);
  assert.equal(followUp.category, 'Follow-up');
  assert.equal(followUp.date, '2026-12-12');
  assert.equal(followUp.startTime, '14:00');
  assert.equal(followUp.endTime, '15:00');
  assert.equal(followUp.clientCompany, 'Northstar Logistics');

  const dup = buildDuplicateDefaults(meetings[0], refNow);
  assert.equal(dup.title, 'Architecture Discovery (Copy)');
  assert.equal(dup.date, '2026-12-10');

  const json = exportMeetingsToJson(meetings);
  const parsed = JSON.parse(json) as { count: number; meetings: Meeting[] };
  assert.equal(parsed.count, 4);
});

test('sanitizeAvatarUrl allows raster data URLs, HTTPS URLs, and bundled assets while blocking SVG/scripts', () => {
  assert.equal(
    sanitizeAvatarUrl('/src/assets/images/avatar_presales_user_1796838396780.jpg'),
    '/src/assets/images/avatar_presales_user_1796838396780.jpg'
  );
  assert.equal(
    sanitizeAvatarUrl('https://cdn.example.com/avatar.png'),
    'https://cdn.example.com/avatar.png'
  );
  assert.equal(
    sanitizeAvatarUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='),
    'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  );
  assert.equal(
    sanitizeAvatarUrl('data:image/svg+xml;base64,PHN2Zz4='),
    null
  );
  assert.equal(sanitizeAvatarUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeAvatarUrl(''), null);
});

test('computeWeeklyBreakdown aggregates active week scheduled, completed, and category totals', () => {
  // Reference: Wednesday Dec 9, 2026 (week is Mon Dec 7 - Sun Dec 13)
  const now = new Date(2026, 11, 9, 10, 0, 0);
  const meetings: Meeting[] = [
    makeMeeting({ id: 'w1', date: '2026-12-07', category: 'Discovery', status: 'Completed' }),
    makeMeeting({ id: 'w2', date: '2026-12-09', category: 'Discovery', status: 'Scheduled' }),
    makeMeeting({ id: 'w3', date: '2026-12-10', category: 'Product Demonstration', status: 'Scheduled' }),
    makeMeeting({ id: 'w4', date: '2026-12-11', category: 'POC Review', status: 'Cancelled' }),
    makeMeeting({ id: 'w5', date: '2026-12-15', category: 'Follow-up', status: 'Scheduled' }),
  ];

  const weekly = computeWeeklyBreakdown(meetings, now);
  assert.equal(weekly.weekStart, '2026-12-07');
  assert.equal(weekly.weekEnd, '2026-12-13');
  assert.equal(weekly.totalActive, 3);
  assert.equal(weekly.scheduledCount, 2);
  assert.equal(weekly.completedCount, 1);
  assert.deepEqual(weekly.topCategories, [
    { category: 'Discovery', count: 2 },
    { category: 'Product Demonstration', count: 1 },
  ]);
});



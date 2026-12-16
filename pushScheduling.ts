import type { Meeting } from '../types/meeting';

export const PUSH_REMINDER_INTERVALS = [1440, 720, 60, 30, 15, 5, 0] as const;
export type PushReminderInterval = (typeof PUSH_REMINDER_INTERVALS)[number];

export interface PushIntervalOption {
  value: PushReminderInterval;
  shortLabel: string;
  label: string;
  leadPhrase: string;
}

export const PUSH_INTERVAL_OPTIONS: readonly PushIntervalOption[] = [
  { value: 1440, shortLabel: '24h', label: '24 hours before', leadPhrase: 'Starts in 24 hours' },
  { value: 720, shortLabel: '12h', label: '12 hours before', leadPhrase: 'Starts in 12 hours' },
  { value: 60, shortLabel: '1h', label: '1 hour before', leadPhrase: 'Starts in 1 hour' },
  { value: 30, shortLabel: '30m', label: '30 minutes before', leadPhrase: 'Starts in 30 minutes' },
  { value: 15, shortLabel: '15m', label: '15 minutes before', leadPhrase: 'Starts in 15 minutes' },
  { value: 5, shortLabel: '5m', label: '5 minutes before', leadPhrase: 'Starts in 5 minutes' },
  { value: 0, shortLabel: 'Start', label: 'At meeting start time', leadPhrase: 'Starting now' },
] as const;

export const DEFAULT_PUSH_INTERVALS: PushReminderInterval[] = [1440, 60, 15];

const ALLOWED_INTERVAL_SET = new Set<number>(PUSH_REMINDER_INTERVALS);

export function normalizePushIntervals(intervals: readonly number[] | null | undefined): PushReminderInterval[] {
  if (!Array.isArray(intervals)) return [];
  const unique = new Set<PushReminderInterval>();
  for (const val of intervals) {
    const num = Number(val);
    if (ALLOWED_INTERVAL_SET.has(num)) {
      unique.add(num as PushReminderInterval);
    }
  }
  return Array.from(unique).sort((a, b) => b - a);
}

export function formatPushLeadPhrase(intervalMinutes: number): string {
  const match = PUSH_INTERVAL_OPTIONS.find((opt) => opt.value === intervalMinutes);
  if (match) return match.leadPhrase;
  if (intervalMinutes <= 0) return 'Starting now';
  if (intervalMinutes >= 60 && intervalMinutes % 60 === 0) {
    const hrs = intervalMinutes / 60;
    return `Starts in ${hrs} hour${hrs === 1 ? '' : 's'}`;
  }
  return `Starts in ${intervalMinutes} minute${intervalMinutes === 1 ? '' : 's'}`;
}

export function formatPushIntervalLabel(intervalMinutes: number): string {
  const match = PUSH_INTERVAL_OPTIONS.find((opt) => opt.value === intervalMinutes);
  if (match) return match.label;
  if (intervalMinutes === 0) return 'At meeting start time';
  return `${intervalMinutes} minutes before`;
}

/**
 * Converts a wall-clock meeting date (YYYY-MM-DD) and time (HH:mm) in a given IANA timezone
 * into a UTC epoch timestamp in milliseconds, without relying on the host OS timezone.
 */
export function zonedDateTimeToUtcMs(
  dateStr: string,
  timeStr: string,
  timeZone: string = 'UTC'
): number {
  const [year, month, day] = dateStr.split('-').map(Number);
  const [hour, minute] = timeStr.split(':').map(Number);

  const safeYear = year || 1970;
  const safeMonth = month || 1;
  const safeDay = day || 1;
  const safeHour = Number.isFinite(hour) ? hour : 0;
  const safeMinute = Number.isFinite(minute) ? minute : 0;

  const utcGuess = Date.UTC(safeYear, safeMonth - 1, safeDay, safeHour, safeMinute, 0, 0);

  let validTz = timeZone || 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: validTz }).format(new Date(utcGuess));
  } catch {
    validTz = 'UTC';
  }

  const getOffsetMs = (epochMs: number): number => {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: validTz,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = dtf.formatToParts(new Date(epochMs));
    const map: Record<string, number> = {};
    for (const p of parts) {
      if (p.type !== 'literal') {
        map[p.type] = Number(p.value);
      }
    }
    const h = map.hour === 24 ? 0 : map.hour;
    const asUtc = Date.UTC(map.year, map.month - 1, map.day, h, map.minute, map.second, 0);
    return asUtc - epochMs;
  };

  // Two-pass offset refinement handles DST transitions accurately
  const offset1 = getOffsetMs(utcGuess);
  const candidate1 = utcGuess - offset1;
  const offset2 = getOffsetMs(candidate1);
  return utcGuess - offset2;
}

export interface DesiredScheduledNotification {
  meetingId: string;
  userId: string;
  intervalMinutes: PushReminderInterval;
  scheduledFor: string; // ISO 8601 UTC
  dedupeKey: string;
}

export function buildScheduledNotificationsForMeeting(
  meeting: Pick<Meeting, 'id' | 'userId' | 'date' | 'startTime' | 'status' | 'pushReminderIntervals'>,
  fallbackIntervals: readonly number[],
  timeZone: string = 'UTC',
  now: Date = new Date()
): DesiredScheduledNotification[] {
  if (meeting.status !== 'Scheduled') {
    return [];
  }

  const activeIntervals =
    meeting.pushReminderIntervals !== undefined && meeting.pushReminderIntervals !== null
      ? normalizePushIntervals(meeting.pushReminderIntervals)
      : normalizePushIntervals(fallbackIntervals);

  if (activeIntervals.length === 0) {
    return [];
  }

  const meetingStartMs = zonedDateTimeToUtcMs(meeting.date, meeting.startTime, timeZone);
  const nowMs = now.getTime();

  // Do not schedule notifications for meetings whose start time passed more than 2 minutes ago
  if (meetingStartMs < nowMs - 120_000) {
    return [];
  }

  const results: DesiredScheduledNotification[] = [];

  for (const intervalMinutes of activeIntervals) {
    const triggerMs = meetingStartMs - intervalMinutes * 60_000;
    // Skip lead windows that already elapsed more than 60 seconds ago
    if (triggerMs < nowMs - 60_000) {
      continue;
    }

    results.push({
      meetingId: meeting.id,
      userId: meeting.userId,
      intervalMinutes,
      scheduledFor: new Date(triggerMs).toISOString(),
      dedupeKey: `${meeting.id}:${intervalMinutes}`,
    });
  }

  return results;
}

export interface ExistingScheduledNotificationRow {
  id: string;
  meetingId: string;
  intervalMinutes: number;
  scheduledFor: string;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'cancelled';
}

export interface NotificationSyncPlan {
  toUpsert: DesiredScheduledNotification[];
  toCancelIds: string[];
}

/**
 * Reconciles existing database scheduled_notifications against newly desired reminders
 * without resetting already-sent notifications (preventing duplicate deliveries).
 */
export function reconcileScheduledNotifications(
  existingRows: readonly ExistingScheduledNotificationRow[],
  desiredList: readonly DesiredScheduledNotification[]
): NotificationSyncPlan {
  const desiredByKey = new Map<string, DesiredScheduledNotification>();
  for (const item of desiredList) {
    desiredByKey.set(item.dedupeKey, item);
  }

  const existingByKey = new Map<string, ExistingScheduledNotificationRow>();
  for (const row of existingRows) {
    existingByKey.set(`${row.meetingId}:${row.intervalMinutes}`, row);
  }

  const toCancelIds: string[] = [];
  const toUpsert: DesiredScheduledNotification[] = [];

  for (const row of existingRows) {
    const key = `${row.meetingId}:${row.intervalMinutes}`;
    const desired = desiredByKey.get(key);
    if (!desired && (row.status === 'pending' || row.status === 'failed')) {
      toCancelIds.push(row.id);
    }
  }

  for (const desired of desiredList) {
    const existing = existingByKey.get(desired.dedupeKey);
    if (!existing) {
      toUpsert.push(desired);
      continue;
    }

    const existingTimeMs = new Date(existing.scheduledFor).getTime();
    const desiredTimeMs = new Date(desired.scheduledFor).getTime();
    const timeChanged = Math.abs(existingTimeMs - desiredTimeMs) > 1000;

    if (existing.status === 'sent' && !timeChanged) {
      // Never re-send an already delivered reminder unless the meeting was rescheduled
      continue;
    }

    if (timeChanged || existing.status === 'cancelled') {
      toUpsert.push(desired);
    }
  }

  return { toUpsert, toCancelIds };
}

export interface FormattedPushPayload {
  title: string;
  body: string;
  meetingId: string;
  clientCompany: string;
  meetingTitle: string;
  dateLabel: string;
  timeLabel: string;
  leadLabel: string;
  url: string;
  tag: string;
  requireInteraction: boolean;
}

export function formatPushNotificationPayload(
  meeting: Pick<Meeting, 'id' | 'title' | 'clientCompany' | 'date' | 'startTime'>,
  intervalMinutes: number,
  timeZone: string = 'UTC'
): FormattedPushPayload {
  const [y, m, d] = meeting.date.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0));

  let dateLabel = meeting.date;
  try {
    dateLabel = new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(utcDate);
  } catch {
    dateLabel = meeting.date;
  }

  const [hhStr, mmStr] = meeting.startTime.split(':');
  const hh = Number(hhStr);
  const mm = Number(mmStr);
  const suffix = hh >= 12 ? 'PM' : 'AM';
  const hour12 = hh % 12 === 0 ? 12 : hh % 12;
  const timeLabel = Number.isFinite(hh) && Number.isFinite(mm)
    ? `${hour12}:${String(mm).padStart(2, '0')} ${suffix} (${timeZone})`
    : meeting.startTime;

  const leadLabel = formatPushLeadPhrase(intervalMinutes);

  const body = [
    'Upcoming Meeting',
    `Client: ${meeting.clientCompany}`,
    `Meeting: ${meeting.title}`,
    `Date: ${dateLabel}`,
    `Time: ${timeLabel} · ${leadLabel}`,
  ].join('\n');

  return {
    title: 'PRIMEMEET',
    body,
    meetingId: meeting.id,
    clientCompany: meeting.clientCompany,
    meetingTitle: meeting.title,
    dateLabel,
    timeLabel,
    leadLabel,
    url: `/meetings?meetingId=${encodeURIComponent(meeting.id)}`,
    tag: `primemeet-${meeting.id}-${intervalMinutes}`,
    requireInteraction: intervalMinutes <= 5,
  };
}

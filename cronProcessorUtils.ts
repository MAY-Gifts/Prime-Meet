import { zonedDateTimeToUtcMs } from '../src/utils/pushScheduling';

export interface CronAuthResult {
  authorized: boolean;
  status: number;
  error?: string;
}

export interface ScheduledMeetingSnapshot {
  id: string;
  title: string;
  client_company: string;
  meeting_date: string;
  start_time: string;
  status: string;
}

export interface ScheduledRowSnapshot {
  id: string;
  user_id: string;
  meeting_id: string;
  interval_minutes: number;
  scheduled_for: string;
  status: string;
  attempts: number;
  sent_at?: string | null;
  meetings: ScheduledMeetingSnapshot | null;
}

export type ScheduledEvaluationDecision =
  | { action: 'deliver' }
  | { action: 'skip-already-sent' }
  | { action: 'cancel'; reason: string }
  | { action: 'reschedule'; newScheduledFor: string; reason: string };

const MAX_DELIVERY_LATENESS_MS = 15 * 60_000;
const RESCHEDULE_DRIFT_TOLERANCE_MS = 60_000;

/**
 * Constant-time equality check using SHA-256 digests so secret length and prefix
 * differences cannot be inferred via timing side channels.
 */
export async function constantTimeSecretEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

/**
 * Authenticates scheduled HTTP trigger requests strictly against the server-side
 * CRON_SECRET Worker Secret. Fails closed if CRON_SECRET is missing or mismatched.
 * Never reads secrets from query parameters.
 */
export async function verifyCronRequestAuth(
  request: Request,
  configuredSecret?: string | null
): Promise<CronAuthResult> {
  const expected = (configuredSecret || '').trim();
  if (!expected) {
    return {
      authorized: false,
      status: 503,
      error: 'CRON_SECRET is not configured in Cloudflare Worker Secrets.',
    };
  }

  const authHeader = (request.headers.get('Authorization') || '').trim();
  const cronHeader = (request.headers.get('X-Cron-Secret') || '').trim();

  let provided = '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    provided = authHeader.slice(7).trim();
  } else if (cronHeader) {
    provided = cronHeader;
  }

  if (!provided) {
    return {
      authorized: false,
      status: 401,
      error: 'Missing scheduled authentication token.',
    };
  }

  const matches = await constantTimeSecretEqual(provided, expected);
  if (!matches) {
    return {
      authorized: false,
      status: 401,
      error: 'Invalid scheduled authentication token.',
    };
  }

  return { authorized: true, status: 200 };
}

/**
 * Evaluates whether a claimed scheduled notification row should be delivered,
 * cancelled (deleted/cancelled/completed/expired meeting), skipped (already sent),
 * or rescheduled (meeting date/time/timezone shifted).
 */
export function evaluateScheduledMeetingState(
  row: ScheduledRowSnapshot,
  timeZone: string = 'UTC',
  nowMs: number = Date.now()
): ScheduledEvaluationDecision {
  if (row.sent_at) {
    return { action: 'skip-already-sent' };
  }

  const meeting = row.meetings;
  if (!meeting) {
    return {
      action: 'cancel',
      reason: 'Associated meeting record no longer exists.',
    };
  }

  if (meeting.status !== 'Scheduled') {
    return {
      action: 'cancel',
      reason: `Meeting status is ${meeting.status}.`,
    };
  }

  const existingScheduledMs = new Date(row.scheduled_for).getTime();
  const meetingStartMs = zonedDateTimeToUtcMs(
    meeting.meeting_date,
    meeting.start_time,
    timeZone || 'UTC'
  );
  const expectedScheduledMs = meetingStartMs - row.interval_minutes * 60_000;

  if (
    Number.isFinite(existingScheduledMs) &&
    Number.isFinite(expectedScheduledMs) &&
    Math.abs(expectedScheduledMs - existingScheduledMs) > RESCHEDULE_DRIFT_TOLERANCE_MS
  ) {
    if (expectedScheduledMs > nowMs) {
      return {
        action: 'reschedule',
        newScheduledFor: new Date(expectedScheduledMs).toISOString(),
        reason: 'Meeting time changed; reminder rescheduled to updated window.',
      };
    }

    if (expectedScheduledMs < nowMs - MAX_DELIVERY_LATENESS_MS) {
      return {
        action: 'cancel',
        reason: 'Meeting rescheduled into an elapsed reminder window.',
      };
    }

    return { action: 'deliver' };
  }

  if (Number.isFinite(existingScheduledMs) && existingScheduledMs < nowMs - MAX_DELIVERY_LATENESS_MS) {
    return {
      action: 'cancel',
      reason: 'Reminder delivery window expired before execution.',
    };
  }

  return { action: 'deliver' };
}

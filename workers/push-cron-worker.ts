import {
  PUSH_SUBSCRIPTION_SELECT_ALL,
  PUSH_SUBSCRIPTION_SELECT_LEGACY_COMPAT,
  resolvePushSubscriptionFromRow,
  validatePushSubscriptionPayload,
  type PushSubscriptionDbRow,
} from '../src/utils/pushSubscriptionUtils';
import { verifyVapidKeyPair } from '../src/utils/vapidValidation';
import {
  evaluateScheduledMeetingState,
  verifyCronRequestAuth,
  type ScheduledRowSnapshot,
} from './cronProcessorUtils';
import { sendWebPush, type VapidConfig } from './webpush';

export interface Env {
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
  VITE_VAPID_PUBLIC_KEY?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
  SUPABASE_URL?: string;
  VITE_SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  CRON_SECRET?: string;
}

type PushSubRow = PushSubscriptionDbRow;

interface DueScheduledRow extends ScheduledRowSnapshot {
  id: string;
  user_id: string;
  meeting_id: string;
  interval_minutes: number;
  scheduled_for: string;
  status: string;
  attempts: number;
  sent_at: string | null;
  meetings: {
    id: string;
    title: string;
    client_company: string;
    meeting_date: string;
    start_time: string;
    status: string;
  } | null;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function getWorkerVapidValues(env: Env): {
  publicKey: string;
  privateKey: string;
  subject: string;
} {
  return {
    publicKey: (env.VITE_VAPID_PUBLIC_KEY || env.VAPID_PUBLIC_KEY || '').trim(),
    privateKey: (env.VAPID_PRIVATE_KEY || '').trim(),
    subject: (env.VAPID_SUBJECT || '').trim(),
  };
}

function getSupabaseConfig(env: Env): {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
} {
  return {
    url: (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, ''),
    anonKey: (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim(),
    serviceRoleKey: (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  };
}

function getCronSecret(env: Env): string {
  return (env.CRON_SECRET || '').trim();
}

function formatLeadPhrase(minutes: number): string {
  if (minutes <= 0) return 'Starting now';
  if (minutes === 1440) return 'Starts in 24 hours';
  if (minutes === 720) return 'Starts in 12 hours';
  if (minutes === 60) return 'Starts in 1 hour';
  if (minutes >= 60 && minutes % 60 === 0) return `Starts in ${minutes / 60} hours`;
  return `Starts in ${minutes} minutes`;
}

function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

function formatTime12h(timeStr: string): string {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`;
}

async function supabaseRest<T>(
  baseUrl: string,
  path: string,
  apiKey: string,
  bearerToken: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null; errorText?: string }> {
  const headers = new Headers(init.headers);
  headers.set('apikey', apiKey);
  headers.set('Authorization', `Bearer ${bearerToken}`);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${baseUrl}/rest/v1/${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    const errorText = await res.text().catch(() => '');
    return { ok: false, status: res.status, data: null, errorText: errorText.slice(0, 300) };
  }

  const text = await res.text();
  if (!text) {
    return { ok: true, status: res.status, data: null };
  }
  try {
    return { ok: true, status: res.status, data: JSON.parse(text) as T };
  } catch {
    return { ok: true, status: res.status, data: null };
  }
}

async function logDeliverySafe(
  baseUrl: string,
  apiKey: string,
  bearerToken: string,
  entry: Record<string, unknown>
): Promise<void> {
  // Optional delivery audit table; ignore 404 if not yet provisioned
  await supabaseRest(baseUrl, 'notification_delivery_logs', apiKey, bearerToken, {
    method: 'POST',
    body: JSON.stringify(entry),
  }).catch(() => undefined);
}

async function fetchActiveUserPushSubscriptions(
  baseUrl: string,
  userId: string,
  apiKey: string,
  bearerToken: string
): Promise<{ ok: boolean; status: number; data: PushSubRow[] | null; errorText?: string }> {
  const baseQuery = `push_subscriptions?user_id=eq.${encodeURIComponent(userId)}&is_active=eq.true`;
  const primary = await supabaseRest<PushSubRow[]>(
    baseUrl,
    `${baseQuery}&select=${encodeURIComponent(PUSH_SUBSCRIPTION_SELECT_ALL)}`,
    apiKey,
    bearerToken
  );

  if (
    !primary.ok &&
    primary.errorText &&
    primary.errorText.toLowerCase().includes('platform') &&
    (primary.errorText.includes('42703') || primary.errorText.includes('PGRST204'))
  ) {
    return supabaseRest<PushSubRow[]>(
      baseUrl,
      `${baseQuery}&select=${encodeURIComponent(PUSH_SUBSCRIPTION_SELECT_LEGACY_COMPAT)}`,
      apiKey,
      bearerToken
    );
  }

  return primary;
}

async function touchSubscriptionLastUsed(
  baseUrl: string,
  subscriptionId: string,
  userId: string,
  apiKey: string,
  bearerToken: string
): Promise<void> {
  await supabaseRest(
    baseUrl,
    `push_subscriptions?id=eq.${encodeURIComponent(subscriptionId)}&user_id=eq.${encodeURIComponent(userId)}`,
    apiKey,
    bearerToken,
    {
      method: 'PATCH',
      body: JSON.stringify({ last_used_at: new Date().toISOString() }),
    }
  ).catch(() => undefined);
}

async function handlePushStatus(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const clientPublicKey = (url.searchParams.get('clientPublicKey') || '').trim();
  const { publicKey, privateKey, subject } = getWorkerVapidValues(env);
  const sb = getSupabaseConfig(env);
  const cronSecret = getCronSecret(env);

  const pairCheck = await verifyVapidKeyPair(publicKey, privateKey, subject);

  const issues: string[] = [];
  if (!publicKey) issues.push('VITE_VAPID_PUBLIC_KEY is missing in Worker environment.');
  else if (pairCheck.publicKeyError) issues.push(pairCheck.publicKeyError);

  if (!privateKey) issues.push('VAPID_PRIVATE_KEY is missing in Cloudflare Worker Secrets.');
  else if (pairCheck.privateKeyError) issues.push(pairCheck.privateKeyError);

  if (pairCheck.keyPairError) issues.push(pairCheck.keyPairError);

  if (!subject) issues.push('VAPID_SUBJECT is missing in Worker variables.');
  else if (pairCheck.subjectError) issues.push(pairCheck.subjectError);

  if (!cronSecret) issues.push('CRON_SECRET is missing in Cloudflare Worker Secrets.');

  const clientMatchesWorker =
    Boolean(clientPublicKey && publicKey) && clientPublicKey === publicKey;
  if (clientPublicKey && publicKey && !clientMatchesWorker) {
    issues.push('Frontend VITE_VAPID_PUBLIC_KEY does not match Worker public key.');
  }

  return jsonResponse({
    workerActive: true,
    publicKeyConfigured: Boolean(publicKey),
    publicKeyValid: pairCheck.publicKeyValid,
    privateKeyConfigured: Boolean(privateKey),
    privateKeyValid: pairCheck.privateKeyValid,
    subjectConfigured: Boolean(subject),
    subjectValid: pairCheck.subjectValid,
    keyPairValid: pairCheck.keyPairMatch,
    ready: pairCheck.valid && (!clientPublicKey || clientMatchesWorker),
    clientMatchesWorker: clientPublicKey ? clientMatchesWorker : null,
    supabaseConfigured: Boolean(sb.url && (sb.serviceRoleKey || sb.anonKey)),
    cronSecretConfigured: Boolean(cronSecret),
    cronSchedule: '*/1 * * * *',
    cronConfigured: Boolean(cronSecret && sb.url && (sb.serviceRoleKey || pairCheck.valid)),
    issues,
  });
}

async function handlePushTest(request: Request, env: Env): Promise<Response> {
  const { publicKey, privateKey, subject } = getWorkerVapidValues(env);
  const pairCheck = await verifyVapidKeyPair(publicKey, privateKey, subject);

  if (!pairCheck.valid) {
    return jsonResponse(
      {
        ok: false,
        code: 'VAPID_NOT_CONFIGURED',
        error:
          pairCheck.keyPairError ||
          pairCheck.privateKeyError ||
          pairCheck.publicKeyError ||
          pairCheck.subjectError ||
          'VAPID keys are not configured or invalid on the Cloudflare Worker.',
      },
      503
    );
  }

  const sb = getSupabaseConfig(env);
  const readApiKey = sb.anonKey || sb.serviceRoleKey;
  if (!sb.url || !readApiKey) {
    return jsonResponse(
      {
        ok: false,
        code: 'SUPABASE_NOT_CONFIGURED',
        error: 'Cloudflare Worker is missing SUPABASE_URL or SUPABASE_ANON_KEY.',
      },
      503
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ ok: false, error: 'Missing bearer authorization token.' }, 401);
  }
  const userJwt = authHeader.slice('Bearer '.length).trim();

  const userRes = await fetch(`${sb.url}/auth/v1/user`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${userJwt}`,
      apikey: readApiKey,
    },
  });

  if (!userRes.ok) {
    return jsonResponse({ ok: false, error: 'Unauthorized session.' }, 401);
  }

  const user = (await userRes.json()) as { id?: string };
  if (!user?.id) {
    return jsonResponse({ ok: false, error: 'Unable to resolve authenticated user.' }, 401);
  }

  const dbApiKey = sb.serviceRoleKey || readApiKey;
  const dbBearer = sb.serviceRoleKey || userJwt;

  const subsRes = await fetchActiveUserPushSubscriptions(sb.url, user.id, dbApiKey, dbBearer);

  if (!subsRes.ok) {
    return jsonResponse({ ok: false, error: subsRes.errorText || 'Failed to read subscriptions.' }, 500);
  }

  const subs = subsRes.data ?? [];
  if (subs.length === 0) {
    return jsonResponse(
      {
        ok: false,
        code: 'NO_SUBSCRIPTIONS',
        error: 'No active Web Push device subscriptions found. Click "Register This Device" first.',
      },
      404
    );
  }

  let body: { clientCompany?: string; meetingTitle?: string; meetingId?: string } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const testPayload = {
    title: 'PRIMEMEET',
    body: [
      'Upcoming Meeting (Test)',
      `Client: ${body.clientCompany || 'Meridian Financial'}`,
      `Meeting: ${body.meetingTitle || 'Architecture Walkthrough'}`,
      'Status: Encrypted Web Push active via Cloudflare Worker.',
    ].join('\n'),
    url: body.meetingId ? `/meetings?meetingId=${encodeURIComponent(body.meetingId)}` : '/meetings',
    meetingId: body.meetingId || undefined,
    tag: 'primemeet-test-push',
    requireInteraction: false,
  };

  const vapid: VapidConfig = { publicKey, privateKey, subject };
  let sent = 0;
  let failed = 0;
  let expired = 0;
  let lastError = '';

  for (const sub of subs) {
    const serialized = resolvePushSubscriptionFromRow(sub);
    const validation = validatePushSubscriptionPayload(serialized);

    if (!validation.valid) {
      expired += 1;
      lastError = validation.reason || 'Expired or invalid push subscription removed.';
      await supabaseRest(
        sb.url,
        `push_subscriptions?id=eq.${encodeURIComponent(sub.id)}&user_id=eq.${encodeURIComponent(user.id)}`,
        dbApiKey,
        dbBearer,
        { method: 'DELETE' }
      );
      continue;
    }

    const result = await sendWebPush(
      {
        endpoint: serialized.endpoint,
        p256dh: serialized.keys.p256dh,
        auth: serialized.keys.auth,
      },
      testPayload,
      vapid
    );

    if (result.ok) {
      sent += 1;
      await Promise.all([
        touchSubscriptionLastUsed(sb.url, sub.id, user.id, dbApiKey, dbBearer),
        logDeliverySafe(sb.url, dbApiKey, dbBearer, {
          user_id: user.id,
          subscription_id: sub.id,
          status: 'sent',
          http_status: result.status,
        }),
      ]);
    } else if (result.expired) {
      expired += 1;
      lastError = result.errorText || 'Push subscription expired';
      await supabaseRest(
        sb.url,
        `push_subscriptions?id=eq.${encodeURIComponent(sub.id)}&user_id=eq.${encodeURIComponent(user.id)}`,
        dbApiKey,
        dbBearer,
        { method: 'DELETE' }
      );
      await logDeliverySafe(sb.url, dbApiKey, dbBearer, {
        user_id: user.id,
        subscription_id: sub.id,
        status: 'expired',
        http_status: result.status,
        error_message: result.errorText,
      });
    } else {
      failed += 1;
      lastError = result.errorText || `Push service HTTP ${result.status}`;
      await logDeliverySafe(sb.url, dbApiKey, dbBearer, {
        user_id: user.id,
        subscription_id: sub.id,
        status: 'failed',
        http_status: result.status,
        error_message: result.errorText,
      });
    }
  }

  return jsonResponse(
    {
      ok: sent > 0,
      sent,
      failed,
      expired,
      error: sent > 0 ? undefined : lastError || 'Web Push delivery failed for active subscriptions.',
    },
    sent > 0 ? 200 : 502
  );
}

interface DispatchSummary {
  processed: number;
  sent: number;
  cancelled: number;
  rescheduled: number;
  skipped: number;
  failed: number;
}

async function dispatchDuePushNotificationsFromWorker(env: Env): Promise<DispatchSummary> {
  const sb = getSupabaseConfig(env);
  const { publicKey, privateKey, subject } = getWorkerVapidValues(env);

  if (!sb.url || !sb.serviceRoleKey) {
    return { processed: 0, sent: 0, cancelled: 0, rescheduled: 0, skipped: 0, failed: 0 };
  }

  const pairCheck = await verifyVapidKeyPair(publicKey, privateKey, subject);
  if (!pairCheck.valid) {
    console.warn('[PrimeMeet Cron] Skipping Worker push dispatch: VAPID key pair invalid/unconfigured.');
    return { processed: 0, sent: 0, cancelled: 0, rescheduled: 0, skipped: 0, failed: 0 };
  }

  const nowMs = Date.now();
  const nowIso = encodeURIComponent(new Date(nowMs).toISOString());
  const dueRes = await supabaseRest<DueScheduledRow[]>(
    sb.url,
    `scheduled_notifications?select=id,user_id,meeting_id,interval_minutes,scheduled_for,status,attempts,sent_at,meetings(id,title,client_company,meeting_date,start_time,status)&status=in.(pending,failed)&attempts=lt.3&sent_at=is.null&scheduled_for=lte.${nowIso}&order=scheduled_for.asc&limit=50`,
    sb.serviceRoleKey,
    sb.serviceRoleKey
  );

  if (!dueRes.ok || !dueRes.data) {
    if (dueRes.status === 404) {
      console.warn('[PrimeMeet Cron] scheduled_notifications table not provisioned yet.');
    }
    return { processed: 0, sent: 0, cancelled: 0, rescheduled: 0, skipped: 0, failed: 0 };
  }

  const vapid: VapidConfig = { publicKey, privateKey, subject };
  let sentCount = 0;
  let cancelledCount = 0;
  let rescheduledCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const row of dueRes.data) {
    // Atomic compare-and-swap claim prevents duplicate sends across overlapping 1-minute ticks
    const claimRes = await supabaseRest<Array<{ id: string }>>(
      sb.url,
      `scheduled_notifications?id=eq.${encodeURIComponent(row.id)}&status=in.(pending,failed)&attempts=eq.${row.attempts}&sent_at=is.null&select=id`,
      sb.serviceRoleKey,
      sb.serviceRoleKey,
      {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status: 'processing', attempts: row.attempts + 1 }),
      }
    );

    if (!claimRes.ok || !claimRes.data || claimRes.data.length === 0) {
      continue;
    }

    const [prefsRes, profileRes, subsRes] = await Promise.all([
      supabaseRest<Array<{ push_enabled: boolean }>>(
        sb.url,
        `notification_preferences?user_id=eq.${encodeURIComponent(row.user_id)}&select=push_enabled&limit=1`,
        sb.serviceRoleKey,
        sb.serviceRoleKey
      ),
      supabaseRest<Array<{ timezone?: string; browser_notifications_enabled?: boolean }>>(
        sb.url,
        `profiles?id=eq.${encodeURIComponent(row.user_id)}&select=timezone,browser_notifications_enabled&limit=1`,
        sb.serviceRoleKey,
        sb.serviceRoleKey
      ),
      fetchActiveUserPushSubscriptions(
        sb.url,
        row.user_id,
        sb.serviceRoleKey,
        sb.serviceRoleKey
      ),
    ]);

    const prefs = prefsRes.data?.[0];
    const profile = profileRes.data?.[0];
    const subscriptions = subsRes.data ?? [];
    const tz = profile?.timezone || 'UTC';

    const decision = evaluateScheduledMeetingState(row, tz, nowMs);

    if (decision.action === 'skip-already-sent') {
      await supabaseRest(
        sb.url,
        `scheduled_notifications?id=eq.${encodeURIComponent(row.id)}`,
        sb.serviceRoleKey,
        sb.serviceRoleKey,
        { method: 'PATCH', body: JSON.stringify({ status: 'sent' }) }
      );
      skippedCount += 1;
      continue;
    }

    if (decision.action === 'cancel') {
      await supabaseRest(
        sb.url,
        `scheduled_notifications?id=eq.${encodeURIComponent(row.id)}`,
        sb.serviceRoleKey,
        sb.serviceRoleKey,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: 'cancelled', last_error: decision.reason }),
        }
      );
      await logDeliverySafe(sb.url, sb.serviceRoleKey, sb.serviceRoleKey, {
        user_id: row.user_id,
        scheduled_notification_id: row.id,
        meeting_id: row.meetings?.id ?? row.meeting_id,
        status: 'skipped',
        error_message: decision.reason,
      });
      cancelledCount += 1;
      continue;
    }

    if (decision.action === 'reschedule') {
      await supabaseRest(
        sb.url,
        `scheduled_notifications?id=eq.${encodeURIComponent(row.id)}`,
        sb.serviceRoleKey,
        sb.serviceRoleKey,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'pending',
            scheduled_for: decision.newScheduledFor,
            attempts: 0,
            sent_at: null,
            last_error: null,
          }),
        }
      );
      await logDeliverySafe(sb.url, sb.serviceRoleKey, sb.serviceRoleKey, {
        user_id: row.user_id,
        scheduled_notification_id: row.id,
        meeting_id: row.meetings?.id ?? row.meeting_id,
        status: 'skipped',
        error_message: `${decision.reason} (${decision.newScheduledFor})`,
      });
      rescheduledCount += 1;
      continue;
    }

    const meeting = row.meetings!;
    const pushAllowed = prefs
      ? prefs.push_enabled
      : Boolean(profile?.browser_notifications_enabled ?? true);

    if (!pushAllowed || subscriptions.length === 0) {
      const reason = !pushAllowed ? 'Push notifications disabled' : 'No active device subscriptions';
      await supabaseRest(
        sb.url,
        `scheduled_notifications?id=eq.${encodeURIComponent(row.id)}`,
        sb.serviceRoleKey,
        sb.serviceRoleKey,
        { method: 'PATCH', body: JSON.stringify({ status: 'cancelled', last_error: reason }) }
      );
      await logDeliverySafe(sb.url, sb.serviceRoleKey, sb.serviceRoleKey, {
        user_id: row.user_id,
        scheduled_notification_id: row.id,
        meeting_id: meeting.id,
        status: 'skipped',
        error_message: reason,
      });
      cancelledCount += 1;
      continue;
    }

    const leadLabel = formatLeadPhrase(row.interval_minutes);
    const dateLabel = formatDateLabel(meeting.meeting_date);
    const timeLabel = `${formatTime12h(meeting.start_time)} (${tz})`;

    const payload = {
      title: 'PRIMEMEET',
      body: [
        'Upcoming Meeting',
        `Client: ${meeting.client_company}`,
        `Meeting: ${meeting.title}`,
        `Date: ${dateLabel}`,
        `Time: ${timeLabel} · ${leadLabel}`,
      ].join('\n'),
      meetingId: meeting.id,
      clientCompany: meeting.client_company,
      meetingTitle: meeting.title,
      dateLabel,
      timeLabel,
      leadLabel,
      url: `/meetings?meetingId=${encodeURIComponent(meeting.id)}`,
      tag: `primemeet-${meeting.id}-${row.interval_minutes}`,
      requireInteraction: row.interval_minutes <= 5,
    };

    let delivered = false;
    let lastError = '';

    for (const sub of subscriptions) {
      const serialized = resolvePushSubscriptionFromRow(sub);
      const validation = validatePushSubscriptionPayload(serialized);

      if (!validation.valid) {
        lastError = validation.reason || 'Expired or invalid subscription removed';
        await supabaseRest(
          sb.url,
          `push_subscriptions?id=eq.${encodeURIComponent(sub.id)}&user_id=eq.${encodeURIComponent(row.user_id)}`,
          sb.serviceRoleKey,
          sb.serviceRoleKey,
          { method: 'DELETE' }
        );
        await logDeliverySafe(sb.url, sb.serviceRoleKey, sb.serviceRoleKey, {
          user_id: row.user_id,
          scheduled_notification_id: row.id,
          subscription_id: sub.id,
          meeting_id: meeting.id,
          status: 'expired',
          error_message: lastError,
        });
        continue;
      }

      const result = await sendWebPush(
        {
          endpoint: serialized.endpoint,
          p256dh: serialized.keys.p256dh,
          auth: serialized.keys.auth,
        },
        payload,
        vapid
      );

      if (result.ok) {
        delivered = true;
        await Promise.all([
          touchSubscriptionLastUsed(
            sb.url,
            sub.id,
            row.user_id,
            sb.serviceRoleKey,
            sb.serviceRoleKey
          ),
          logDeliverySafe(sb.url, sb.serviceRoleKey, sb.serviceRoleKey, {
            user_id: row.user_id,
            scheduled_notification_id: row.id,
            subscription_id: sub.id,
            meeting_id: meeting.id,
            status: 'sent',
            http_status: result.status,
          }),
        ]);
      } else if (result.expired) {
        lastError = result.errorText || 'Subscription expired';
        await supabaseRest(
          sb.url,
          `push_subscriptions?id=eq.${encodeURIComponent(sub.id)}&user_id=eq.${encodeURIComponent(row.user_id)}`,
          sb.serviceRoleKey,
          sb.serviceRoleKey,
          { method: 'DELETE' }
        );
        await logDeliverySafe(sb.url, sb.serviceRoleKey, sb.serviceRoleKey, {
          user_id: row.user_id,
          scheduled_notification_id: row.id,
          subscription_id: sub.id,
          meeting_id: meeting.id,
          status: 'expired',
          http_status: result.status,
          error_message: result.errorText,
        });
      } else {
        lastError = result.errorText || 'Push delivery failed';
        await logDeliverySafe(sb.url, sb.serviceRoleKey, sb.serviceRoleKey, {
          user_id: row.user_id,
          scheduled_notification_id: row.id,
          subscription_id: sub.id,
          meeting_id: meeting.id,
          status: 'failed',
          http_status: result.status,
          error_message: result.errorText,
        });
      }
    }

    if (delivered) {
      await supabaseRest(
        sb.url,
        `scheduled_notifications?id=eq.${encodeURIComponent(row.id)}`,
        sb.serviceRoleKey,
        sb.serviceRoleKey,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: 'sent', sent_at: new Date().toISOString(), last_error: null }),
        }
      );
      sentCount += 1;
    } else {
      await supabaseRest(
        sb.url,
        `scheduled_notifications?id=eq.${encodeURIComponent(row.id)}`,
        sb.serviceRoleKey,
        sb.serviceRoleKey,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: 'failed', last_error: lastError || 'All subscriptions failed' }),
        }
      );
      failedCount += 1;
    }
  }

  return {
    processed: dueRes.data.length,
    sent: sentCount,
    cancelled: cancelledCount,
    rescheduled: rescheduledCount,
    skipped: skippedCount,
    failed: failedCount,
  };
}

async function triggerSupabaseEndpoint(
  baseUrl: string,
  fnName: string,
  cronSecret: string
): Promise<{ function: string; ok: boolean; status: number }> {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/functions/v1/${fnName}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cronSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ source: 'cloudflare-cron', triggeredAt: new Date().toISOString() }),
  });

  return {
    function: fnName,
    ok: res.ok,
    status: res.status,
  };
}

async function runScheduledNotificationProcessor(env: Env): Promise<{
  pushSummary: DispatchSummary | null;
  remoteFunctions: Array<{ function: string; ok: boolean; status: number }>;
}> {
  const sb = getSupabaseConfig(env);
  const { publicKey, privateKey, subject } = getWorkerVapidValues(env);
  const cronSecret = getCronSecret(env);

  let pushSummary: DispatchSummary | null = null;
  const remoteFunctions: Array<{ function: string; ok: boolean; status: number }> = [];
  const tasks: Array<Promise<unknown>> = [];

  if (sb.url && sb.serviceRoleKey && publicKey && privateKey && subject) {
    tasks.push(
      dispatchDuePushNotificationsFromWorker(env).then((summary) => {
        pushSummary = summary;
        console.log('[PrimeMeet Cron] Worker Web Push dispatch:', JSON.stringify(summary));
      })
    );
  } else if (sb.url && cronSecret) {
    tasks.push(
      triggerSupabaseEndpoint(sb.url, 'send-due-push-notifications', cronSecret).then((res) => {
        remoteFunctions.push(res);
      })
    );
  }

  if (sb.url && cronSecret) {
    tasks.push(
      triggerSupabaseEndpoint(sb.url, 'send-due-reminders', cronSecret).then((res) => {
        remoteFunctions.push(res);
      })
    );
  }

  await Promise.allSettled(tasks);
  return { pushSummary, remoteFunctions };
}

async function handlePushCron(request: Request, env: Env): Promise<Response> {
  const auth = await verifyCronRequestAuth(request, getCronSecret(env));
  if (!auth.authorized) {
    return jsonResponse({ ok: false, error: auth.error }, auth.status);
  }

  const sb = getSupabaseConfig(env);
  if (!sb.url) {
    return jsonResponse(
      { ok: false, error: 'SUPABASE_URL is not configured in Worker environment.' },
      503
    );
  }

  const result = await runScheduledNotificationProcessor(env);
  return jsonResponse({
    ok: true,
    executedAt: new Date().toISOString(),
    ...result,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/legacy-config.js' && request.method === 'GET') {
      const supabaseUrl = (env.VITE_SUPABASE_URL || env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
      const supabaseAnonKey = (env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_ANON_KEY || '').trim();
      const config = `window.PRIMEMEET_CONFIG = ${JSON.stringify({
        supabaseUrl,
        supabaseAnonKey,
      })};`;
      return new Response(config, {
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (url.pathname === '/api/push/status' && request.method === 'GET') {
      return handlePushStatus(request, env);
    }

    if (url.pathname === '/api/push/test' && request.method === 'POST') {
      return handlePushTest(request, env);
    }

    if (url.pathname === '/api/push/cron' && request.method === 'POST') {
      return handlePushCron(request, env);
    }

    if (url.pathname === '/sw.js') {
      const swResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(swResponse.headers);
      headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
      headers.set('Service-Worker-Allowed', '/');
      return new Response(swResponse.body, {
        status: swResponse.status,
        statusText: swResponse.statusText,
        headers,
      });
    }

    if (url.pathname === '/manifest.webmanifest') {
      const manifestResponse = await env.ASSETS.fetch(request);
      const headers = new Headers(manifestResponse.headers);
      headers.set('Content-Type', 'application/manifest+json; charset=utf-8');
      return new Response(manifestResponse.body, {
        status: manifestResponse.status,
        statusText: manifestResponse.statusText,
        headers,
      });
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(
    _controller: unknown,
    env: Env,
    ctx: { waitUntil(promise: Promise<unknown>): void }
  ) {
    const cronSecret = getCronSecret(env);
    if (!cronSecret) {
      console.warn(
        '[PrimeMeet Cron] Skipping scheduled run: CRON_SECRET is not configured in Cloudflare Worker Secrets.'
      );
      return;
    }

    const sb = getSupabaseConfig(env);
    if (!sb.url) {
      console.warn('[PrimeMeet Cron] Skipping scheduled run: SUPABASE_URL is missing.');
      return;
    }

    ctx.waitUntil(runScheduledNotificationProcessor(env));
  },
};

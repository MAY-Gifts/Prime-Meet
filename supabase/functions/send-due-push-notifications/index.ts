// Supabase Edge Function: send-due-push-notifications
// Dispatches scheduled Web Push reminders to users' registered devices via VAPID.
// Designed to be invoked every 1 minute by Cloudflare Workers Cron Trigger or pg_cron.
//
// Required Edge Function Secrets:
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//   VAPID_PUBLIC_KEY
//   VAPID_PRIVATE_KEY
//   VAPID_SUBJECT (e.g. "mailto:support@koastatech.com")
//   CRON_SECRET (Authorization: Bearer <CRON_SECRET>)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { sendWebPush } from '../_shared/webpush.ts';

interface DueScheduledRow {
  id: string;
  user_id: string;
  meeting_id: string;
  interval_minutes: number;
  scheduled_for: string;
  attempts: number;
  meetings: {
    id: string;
    title: string;
    client_company: string;
    meeting_date: string;
    start_time: string;
    status: string;
  } | null;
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

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const cronSecret = Deno.env.get('CRON_SECRET');
  if (!cronSecret) {
    return new Response(JSON.stringify({ error: 'CRON_SECRET is not configured' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('Authorization') || '';
  if (authHeader !== `Bearer ${cronSecret}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@koastatech.com';

  if (!supabaseUrl || !serviceRoleKey || !vapidPublic || !vapidPrivate) {
    return new Response(
      JSON.stringify({ error: 'Missing required Supabase or VAPID secrets' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const nowIso = new Date().toISOString();

  // Fetch due pending notifications OR retryable transient failures (< 3 attempts)
  const { data: dueRows, error: queryError } = await adminClient
    .from('scheduled_notifications')
    .select(
      `
      id,
      user_id,
      meeting_id,
      interval_minutes,
      scheduled_for,
      attempts,
      meetings (
        id,
        title,
        client_company,
        meeting_date,
        start_time,
        status
      )
    `
    )
    .in('status', ['pending', 'failed'])
    .lt('attempts', 3)
    .lte('scheduled_for', nowIso)
    .order('scheduled_for', { ascending: true })
    .limit(50);

  if (queryError) {
    return new Response(JSON.stringify({ error: queryError.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rows = (dueRows ?? []) as unknown as DueScheduledRow[];
  let sentCount = 0;
  let cancelledCount = 0;
  let failedCount = 0;

  for (const row of rows) {
    // Atomic claim to prevent duplicate sends across concurrent invocations
    const { data: claimed } = await adminClient
      .from('scheduled_notifications')
      .update({ status: 'processing', attempts: row.attempts + 1 })
      .eq('id', row.id)
      .in('status', ['pending', 'failed'])
      .select('id')
      .maybeSingle();

    if (!claimed) {
      continue;
    }

    const meeting = row.meetings;
    if (!meeting || meeting.status !== 'Scheduled') {
      await adminClient
        .from('scheduled_notifications')
        .update({ status: 'cancelled' })
        .eq('id', row.id);
      cancelledCount += 1;
      continue;
    }

    const [{ data: prefs }, { data: profile }, { data: subscriptions }] = await Promise.all([
      adminClient
        .from('notification_preferences')
        .select('push_enabled')
        .eq('user_id', row.user_id)
        .maybeSingle(),
      adminClient
        .from('profiles')
        .select('timezone, browser_notifications_enabled')
        .eq('id', row.user_id)
        .maybeSingle(),
      adminClient
        .from('push_subscriptions')
        .select('id, endpoint, p256dh, auth')
        .eq('user_id', row.user_id)
        .eq('is_active', true),
    ]);

    const pushAllowed = prefs ? prefs.push_enabled : Boolean(profile?.browser_notifications_enabled);
    if (!pushAllowed || !subscriptions || subscriptions.length === 0) {
      await adminClient
        .from('scheduled_notifications')
        .update({
          status: 'cancelled',
          last_error: !pushAllowed ? 'Push notifications disabled' : 'No active device subscriptions',
        })
        .eq('id', row.id);
      await adminClient.from('notification_delivery_logs').insert({
        user_id: row.user_id,
        scheduled_notification_id: row.id,
        meeting_id: meeting.id,
        status: 'skipped',
        error_message: !pushAllowed ? 'Push notifications disabled' : 'No active subscriptions',
      });
      cancelledCount += 1;
      continue;
    }

    const tz = profile?.timezone || 'UTC';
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

    let deliveredToAnyDevice = false;
    let lastErrorMessage = '';

    for (const sub of subscriptions) {
      const result = await sendWebPush(
        { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
        payload,
        { publicKey: vapidPublic, privateKey: vapidPrivate, subject: vapidSubject }
      );

      if (result.ok) {
        deliveredToAnyDevice = true;
        await adminClient
          .from('push_subscriptions')
          .update({ last_used_at: new Date().toISOString() })
          .eq('id', sub.id);
        await adminClient.from('notification_delivery_logs').insert({
          user_id: row.user_id,
          scheduled_notification_id: row.id,
          subscription_id: sub.id,
          meeting_id: meeting.id,
          status: 'sent',
          http_status: result.status,
        });
      } else if (result.expired) {
        await adminClient
          .from('push_subscriptions')
          .update({ is_active: false })
          .eq('id', sub.id);
        await adminClient.from('notification_delivery_logs').insert({
          user_id: row.user_id,
          scheduled_notification_id: row.id,
          subscription_id: sub.id,
          meeting_id: meeting.id,
          status: 'expired',
          http_status: result.status,
          error_message: result.errorText,
        });
        lastErrorMessage = result.errorText || 'Subscription expired';
      } else {
        await adminClient.from('notification_delivery_logs').insert({
          user_id: row.user_id,
          scheduled_notification_id: row.id,
          subscription_id: sub.id,
          meeting_id: meeting.id,
          status: 'failed',
          http_status: result.status,
          error_message: result.errorText,
        });
        lastErrorMessage = result.errorText || 'Push delivery failed';
      }
    }

    if (deliveredToAnyDevice) {
      await adminClient
        .from('scheduled_notifications')
        .update({ status: 'sent', sent_at: new Date().toISOString(), last_error: null })
        .eq('id', row.id);
      sentCount += 1;
    } else {
      await adminClient
        .from('scheduled_notifications')
        .update({ status: 'failed', last_error: lastErrorMessage || 'All subscriptions failed' })
        .eq('id', row.id);
      failedCount += 1;
    }
  }

  return new Response(
    JSON.stringify({
      processed: rows.length,
      sent: sentCount,
      cancelled: cancelledCount,
      failed: failedCount,
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});

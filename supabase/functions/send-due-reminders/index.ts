// Supabase Edge Function: send-due-reminders
// Processes due rows in public.reminders and dispatches reminder emails via Resend
// when the user's profile has email_reminders_enabled = true.
//
// Required Edge Function Secrets (configured via `supabase secrets set`):
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
//   RESEND_API_KEY
//   REMINDER_FROM_EMAIL (e.g. "PrimeMeet Reminders <reminders@yourdomain.com>")
//   CRON_SECRET (shared secret passed in Authorization: Bearer <CRON_SECRET>)

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface DueReminderRow {
  id: string;
  user_id: string;
  meeting_id: string;
  minutes_before: number;
  remind_at: string;
  meetings: {
    id: string;
    title: string;
    client_company: string;
    contact_person: string;
    meeting_date: string;
    start_time: string;
    end_time: string;
    online_url: string;
    physical_location: string;
    status: string;
  } | null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeUrl(raw: string): string | null {
  if (!raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const bytesA = new Uint8Array(hashA);
  const bytesB = new Uint8Array(hashB);
  let diff = 0;
  for (let i = 0; i < bytesA.length; i += 1) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const cronSecret = (Deno.env.get('CRON_SECRET') || '').trim();
  if (!cronSecret) {
    return new Response(JSON.stringify({ error: 'CRON_SECRET is not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = (req.headers.get('Authorization') || '').trim();
  const providedToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (!providedToken || !(await constantTimeEqual(providedToken, cronSecret))) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const resendApiKey = Deno.env.get('RESEND_API_KEY');
  const fromEmail = Deno.env.get('REMINDER_FROM_EMAIL') || 'PrimeMeet <onboarding@resend.dev>';

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(JSON.stringify({ error: 'Missing Supabase server credentials' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const nowIso = new Date().toISOString();
  const { data: dueReminders, error: queryError } = await adminClient
    .from('reminders')
    .select(
      `
      id,
      user_id,
      meeting_id,
      minutes_before,
      remind_at,
      meetings (
        id,
        title,
        client_company,
        contact_person,
        meeting_date,
        start_time,
        end_time,
        online_url,
        physical_location,
        status
      )
    `
    )
    .eq('sent', false)
    .lte('remind_at', nowIso)
    .limit(50);

  if (queryError) {
    return new Response(JSON.stringify({ error: queryError.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rows = (dueReminders ?? []) as unknown as DueReminderRow[];
  let sentCount = 0;
  let skippedCount = 0;

  for (const row of rows) {
    // Atomic claim prevents duplicate email sends on overlapping 1-minute cron ticks
    const { data: claimed } = await adminClient
      .from('reminders')
      .update({ sent: true, sent_at: nowIso })
      .eq('id', row.id)
      .eq('sent', false)
      .select('id')
      .maybeSingle();

    if (!claimed) {
      continue;
    }

    const meeting = row.meetings;
    if (!meeting || meeting.status !== 'Scheduled') {
      skippedCount += 1;
      continue;
    }

    const { data: profile } = await adminClient
      .from('profiles')
      .select('email, full_name, email_reminders_enabled, timezone')
      .eq('id', row.user_id)
      .maybeSingle();

    if (!profile?.email || !profile.email_reminders_enabled || !resendApiKey) {
      skippedCount += 1;
      continue;
    }

    const safeMeetingLink = sanitizeUrl(meeting.online_url || '');
    const leadLabel =
      row.minutes_before >= 60
        ? `${row.minutes_before / 60} hour${row.minutes_before === 60 ? '' : 's'}`
        : `${row.minutes_before} minutes`;

    const htmlBody = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #0f172a; max-width: 560px;">
        <p style="font-size: 12px; color: #64748b; text-transform: uppercase; letter-spacing: 0.06em;">PrimeMeet Reminder · Starts in ${escapeHtml(leadLabel)}</p>
        <h2 style="margin: 8px 0 12px; font-size: 18px;">${escapeHtml(meeting.title)}</h2>
        <p style="margin: 4px 0; font-size: 14px;"><strong>Client:</strong> ${escapeHtml(meeting.client_company)}</p>
        ${meeting.contact_person ? `<p style="margin: 4px 0; font-size: 14px;"><strong>Contact:</strong> ${escapeHtml(meeting.contact_person)}</p>` : ''}
        <p style="margin: 4px 0; font-size: 14px;"><strong>When:</strong> ${escapeHtml(meeting.meeting_date)} · ${escapeHtml(meeting.start_time.slice(0, 5))} – ${escapeHtml(meeting.end_time.slice(0, 5))} (${escapeHtml(profile.timezone || 'UTC')})</p>
        ${meeting.physical_location ? `<p style="margin: 4px 0; font-size: 14px;"><strong>Location:</strong> ${escapeHtml(meeting.physical_location)}</p>` : ''}
        ${safeMeetingLink ? `<p style="margin: 16px 0 0;"><a href="${escapeHtml(safeMeetingLink)}" style="display:inline-block;background:#0f172a;color:#ffffff;padding:10px 16px;border-radius:6px;text-decoration:none;font-size:13px;font-weight:600;">Join Online Meeting</a></p>` : ''}
      </div>
    `;

    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [profile.email],
        subject: `Reminder (${leadLabel}): ${meeting.title} · ${meeting.client_company}`,
        html: htmlBody,
      }),
    });

    if (emailRes.ok) {
      sentCount += 1;
    } else {
      // Revert claim so transient Resend errors can retry on next tick
      await adminClient
        .from('reminders')
        .update({ sent: false, sent_at: null })
        .eq('id', row.id);
    }
  }

  return new Response(
    JSON.stringify({ processed: rows.length, sent: sentCount, skipped: skippedCount }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
});

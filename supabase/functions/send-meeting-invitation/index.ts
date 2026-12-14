// Supabase Edge Function: send-meeting-invitation
// Dispatches RFC 5545 iTIP meeting invitations, updates, and cancellations
// strictly using the authenticated user's configured email integration (no global fallback).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  buildCorsHeaders,
  decryptEnvelopeSecret,
  sanitizeSmtpErrorMessage,
} from '../_shared/security.ts';
import {
  buildInvitationEmailBodies,
  buildItipCalendarInvite,
  type AttendeePayload,
  type MeetingRow,
} from '../_shared/itip.ts';
import {
  getEmailTransport,
  type IntegrationConfigRow,
} from '../_shared/transport.ts';

interface SendInvitationRequest {
  meetingId: string;
  method?: 'REQUEST' | 'CANCEL';
  attendeeIds?: string[];
  isUpdate?: boolean;
  idempotencyKey?: string;
  timezone?: string;
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: Record<string, string>
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const masterKey = (Deno.env.get('EMAIL_ENCRYPTION_MASTER_KEY') || '').trim();

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Server environment is missing Supabase credentials.' },
      500,
      corsHeaders
    );
  }

  const authHeader = req.headers.get('Authorization') || '';
  const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!jwt) {
    return jsonResponse({ error: 'Authentication required.' }, 401, corsHeaders);
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(jwt);
  if (authError || !authData?.user) {
    return jsonResponse({ error: 'Invalid or expired session.' }, 401, corsHeaders);
  }

  const user = authData.user;
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  let body: SendInvitationRequest;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
  }

  const meetingId = (body.meetingId || '').trim();
  const method: 'REQUEST' | 'CANCEL' = body.method === 'CANCEL' ? 'CANCEL' : 'REQUEST';

  if (!meetingId) {
    return jsonResponse({ error: 'meetingId is required.' }, 400, corsHeaders);
  }

  // 1. Verify meeting ownership
  const { data: meetingRow } = await adminClient
    .from('meetings')
    .select('*')
    .eq('id', meetingId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!meetingRow) {
    return jsonResponse({ error: 'Meeting not found.' }, 404, corsHeaders);
  }
  const meeting = meetingRow as unknown as MeetingRow;

  // 2. Enforce strict per-user active email configuration (NO global SMTP fallback)
  const { data: integrations } = await adminClient
    .from('email_integrations')
    .select('*')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .neq('connection_status', 'disconnected')
    .order('is_primary', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(1);

  const integration = (integrations?.[0] ?? null) as unknown as IntegrationConfigRow | null;
  if (!integration) {
    return jsonResponse(
      {
        error:
          'No active personal email configuration found. Open Settings → Integrations → Email Configuration to connect your email account.',
      },
      400,
      corsHeaders
    );
  }

  const { data: secretRow } = await adminClient
    .from('email_integration_secrets')
    .select('*')
    .eq('integration_id', integration.id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!secretRow) {
    return jsonResponse(
      {
        error:
          'Saved SMTP credentials were disconnected or missing. Re-enter your password in Settings → Integrations → Email Configuration.',
      },
      400,
      corsHeaders
    );
  }

  // 3. Enforce per-user hourly invitation rate limit
  const oneHourAgo = new Date(Date.now() - 60 * 60_000).toISOString();
  const { count: recentSendCount } = await adminClient
    .from('email_audit_logs')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .in('action', ['send_invitation', 'send_update', 'send_cancellation'])
    .gte('created_at', oneHourAgo);

  if ((recentSendCount ?? 0) >= 60) {
    await adminClient.from('email_audit_logs').insert({
      user_id: user.id,
      integration_id: integration.id,
      action: 'rate_limited',
      transport_type: integration.transport_type,
      outcome: 'failure',
      error_code: 'SEND_RATE_LIMIT',
    });
    return jsonResponse(
      { error: 'Hourly email invitation quota reached. Try again later.' },
      429,
      corsHeaders
    );
  }

  // 4. Load meeting attendees from dedicated meeting_attendees table
  let attendeeQuery = adminClient
    .from('meeting_attendees')
    .select('*')
    .eq('meeting_id', meetingId)
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (Array.isArray(body.attendeeIds) && body.attendeeIds.length > 0) {
    attendeeQuery = attendeeQuery.in('id', body.attendeeIds);
  }

  const { data: attendeeRows, error: attendeeErr } = await attendeeQuery;
  if (attendeeErr) {
    return jsonResponse({ error: attendeeErr.message }, 500, corsHeaders);
  }
  if (!attendeeRows || attendeeRows.length === 0) {
    return jsonResponse(
      { error: 'Add at least one attendee to this meeting before sending invitations.' },
      400,
      corsHeaders
    );
  }

  // 5. Determine iTIP sequence number cleanly
  const { count: priorSentCount } = await adminClient
    .from('meeting_invitations')
    .select('id', { count: 'exact', head: true })
    .eq('meeting_id', meetingId)
    .eq('user_id', user.id)
    .in('invitation_status', ['SENT', 'CANCELLED', 'ACCEPTED', 'DECLINED', 'TENTATIVE']);

  const hasPriorSent = (priorSentCount ?? 0) > 0;
  const shouldIncrementSequence =
    method === 'CANCEL' || Boolean(body.isUpdate) || hasPriorSent;
  const currentSeq = Number(meeting.event_sequence || 0);
  const nextSequence = shouldIncrementSequence ? currentSeq + 1 : currentSeq;
  const eventUid = meeting.event_uid || `${meeting.id}@primemeet.app`;

  if (nextSequence !== currentSeq || !meeting.event_uid) {
    await adminClient
      .from('meetings')
      .update({ event_sequence: nextSequence, event_uid: eventUid })
      .eq('id', meetingId)
      .eq('user_id', user.id);
  }

  // Fetch user profile timezone if not supplied
  const { data: profile } = await adminClient
    .from('profiles')
    .select('timezone')
    .eq('id', user.id)
    .maybeSingle();

  const timezone = (body.timezone || profile?.timezone || 'UTC').trim() || 'UTC';
  const updatedMeeting: MeetingRow = {
    ...meeting,
    event_uid: eventUid,
    event_sequence: nextSequence,
  };

  const attendeesPayload: AttendeePayload[] = attendeeRows.map((row) => ({
    email: String(row.email),
    name: String(row.name || row.email),
    responseStatus: String(row.response_status || 'NEEDS-ACTION'),
  }));

  const icsContent = buildItipCalendarInvite({
    meeting: updatedMeeting,
    organizerName: integration.sender_name,
    organizerEmail: integration.sender_email,
    attendees: attendeesPayload,
    method,
    sequence: nextSequence,
    timezone,
  });

  const { subject, text, html } = buildInvitationEmailBodies({
    meeting: updatedMeeting,
    organizerName: integration.sender_name,
    organizerEmail: integration.sender_email,
    method,
    sequence: nextSequence,
    timezone,
    isUpdate: Boolean(body.isUpdate) || (method === 'REQUEST' && nextSequence > 0),
  });

  const transport = getEmailTransport(integration, jwt);
  let smtpPassword = '';
  if (transport.transportId === 'direct_ssl') {
    if (!masterKey) {
      return jsonResponse(
        { error: 'EMAIL_ENCRYPTION_MASTER_KEY is missing on the server.' },
        500,
        corsHeaders
      );
    }
    const decrypted = await decryptEnvelopeSecret(
      {
        keyVersion: secretRow.key_version as number,
        wrappedDek: secretRow.wrapped_dek as string,
        dekIv: secretRow.dek_iv as string,
        encryptedPayload: secretRow.encrypted_payload as string,
        payloadIv: secretRow.payload_iv as string,
      },
      masterKey,
      { userId: user.id, integrationId: integration.id }
    );
    smtpPassword = decrypted.smtpPassword;
  }

  const baseIdempotency = (body.idempotencyKey || `${meetingId}:${method}:${nextSequence}:${crypto.randomUUID()}`).trim();
  let sentCount = 0;
  let failedCount = 0;
  const results: Array<{
    attendeeId: string;
    recipientEmail: string;
    status: string;
    errorMessage?: string;
  }> = [];

  for (const row of attendeeRows) {
    const attendeeId = String(row.id);
    const recipientEmail = String(row.email);
    const recipientName = String(row.name || '');
    const rowIdempotencyKey = `${baseIdempotency}:${attendeeId}`;

    // Idempotency guard against accidental duplicate clicks
    const { data: existingInvite } = await adminClient
      .from('meeting_invitations')
      .select('id, invitation_status')
      .eq('idempotency_key', rowIdempotencyKey)
      .maybeSingle();

    if (
      existingInvite &&
      (existingInvite.invitation_status === 'SENT' ||
        existingInvite.invitation_status === 'CANCELLED')
    ) {
      sentCount += 1;
      results.push({
        attendeeId,
        recipientEmail,
        status: String(existingInvite.invitation_status),
      });
      continue;
    }

    const { data: pendingRow, error: insertErr } = await adminClient
      .from('meeting_invitations')
      .upsert(
        {
          user_id: user.id,
          meeting_id: meetingId,
          attendee_id: attendeeId,
          integration_id: integration.id,
          provider_type: integration.provider_type,
          sender_email: integration.sender_email,
          recipient_email: recipientEmail,
          recipient_name: recipientName,
          event_uid: eventUid,
          event_sequence: nextSequence,
          invitation_method: method,
          invitation_status: 'PENDING',
          idempotency_key: rowIdempotencyKey,
          error_message: null,
        },
        { onConflict: 'idempotency_key' }
      )
      .select('id')
      .single();

    if (insertErr || !pendingRow) {
      failedCount += 1;
      results.push({
        attendeeId,
        recipientEmail,
        status: 'FAILED',
        errorMessage: 'Failed to create invitation ledger record.',
      });
      continue;
    }

    try {
      const payload = {
        toEmail: recipientEmail,
        toName: recipientName,
        subject,
        text,
        html,
        icsContent,
        icsMethod: method,
        icsFilename: 'invite.ics',
      };

      const dispatchResult =
        method === 'CANCEL'
          ? await transport.sendCalendarCancellation(
              integration,
              { username: integration.smtp_username, password: smtpPassword },
              payload
            )
          : nextSequence > 0
            ? await transport.sendCalendarUpdate(
                integration,
                { username: integration.smtp_username, password: smtpPassword },
                payload
              )
            : await transport.sendCalendarInvitation(
                integration,
                { username: integration.smtp_username, password: smtpPassword },
                payload
              );

      const finalStatus = method === 'CANCEL' ? 'CANCELLED' : 'SENT';
      await adminClient
        .from('meeting_invitations')
        .update({
          invitation_status: finalStatus,
          provider_message_id: dispatchResult.messageId || null,
          sent_at: new Date().toISOString(),
          error_message: null,
        })
        .eq('id', pendingRow.id);

      sentCount += 1;
      results.push({
        attendeeId,
        recipientEmail,
        status: finalStatus,
      });
    } catch (err) {
      const safeErr = sanitizeSmtpErrorMessage(err);
      await adminClient
        .from('meeting_invitations')
        .update({
          invitation_status: 'FAILED',
          error_message: safeErr,
        })
        .eq('id', pendingRow.id);

      failedCount += 1;
      results.push({
        attendeeId,
        recipientEmail,
        status: 'FAILED',
        errorMessage: safeErr,
      });
    }
  }

  const auditAction =
    method === 'CANCEL'
      ? 'send_cancellation'
      : nextSequence > 0
        ? 'send_update'
        : 'send_invitation';

  await adminClient.from('email_audit_logs').insert({
    user_id: user.id,
    integration_id: integration.id,
    action: auditAction,
    transport_type: transport.transportId,
    outcome: sentCount > 0 ? 'success' : 'failure',
    error_code: failedCount > 0 && sentCount === 0 ? 'DELIVERY_FAILED' : null,
  });

  if (sentCount === 0 && failedCount > 0) {
    return jsonResponse(
      {
        error: results[0]?.errorMessage || 'Failed to deliver invitations.',
        sentCount,
        failedCount,
        eventSequence: nextSequence,
        results,
      },
      400,
      corsHeaders
    );
  }

  return jsonResponse(
    {
      sentCount,
      failedCount,
      eventSequence: nextSequence,
      senderEmail: integration.sender_email,
      results,
    },
    200,
    corsHeaders
  );
});

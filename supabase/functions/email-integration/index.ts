// Supabase Edge Function: email-integration
// Manages per-user outgoing email accounts (configure, update, test SMTP, set primary, disconnect).
// Never returns plaintext or encrypted SMTP passwords to the client.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import {
  buildCorsHeaders,
  decryptEnvelopeSecret,
  encryptEnvelopeSecret,
  sanitizeSmtpErrorMessage,
  validateHostnameSyntax,
} from '../_shared/security.ts';
import {
  getEmailTransport,
  type IntegrationConfigRow,
} from '../_shared/transport.ts';

type ActionType =
  | 'list'
  | 'save'
  | 'test_connection'
  | 'set_primary'
  | 'disconnect';

interface SavePayload {
  integrationId?: string;
  providerType?: 'custom_smtp' | 'gmail_oauth' | 'microsoft_oauth' | 'hosted_provider';
  senderName: string;
  senderEmail: string;
  smtpHost: string;
  smtpPort: number;
  encryptionProtocol: 'SSL/TLS' | 'STARTTLS';
  smtpUsername: string;
  smtpPassword?: string;
  isPrimary?: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toPublicIntegration(row: Record<string, unknown>, hasPassword: boolean) {
  return {
    id: row.id,
    userId: row.user_id,
    providerType: row.provider_type,
    senderName: row.sender_name,
    senderEmail: row.sender_email,
    smtpHost: row.smtp_host,
    smtpPort: row.smtp_port,
    encryptionProtocol: row.encryption_protocol,
    smtpUsername: row.smtp_username,
    transportType: row.transport_type,
    isActive: row.is_active,
    isPrimary: row.is_primary,
    connectionStatus: row.connection_status,
    lastTestedAt: row.last_tested_at,
    lastError: row.last_error,
    hasPassword,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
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

  let body: { action?: ActionType; integrationId?: string; payload?: SavePayload };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, corsHeaders);
  }

  const action = body.action;
  if (!action) {
    return jsonResponse({ error: 'Missing action.' }, 400, corsHeaders);
  }

  if (action === 'list') {
    const { data: rows, error } = await adminClient
      .from('email_integrations')
      .select('*')
      .eq('user_id', user.id)
      .order('is_primary', { ascending: false })
      .order('updated_at', { ascending: false });

    if (error) {
      return jsonResponse({ error: error.message }, 500, corsHeaders);
    }

    const { data: secrets } = await adminClient
      .from('email_integration_secrets')
      .select('integration_id')
      .eq('user_id', user.id);

    const secretSet = new Set((secrets ?? []).map((s) => s.integration_id as string));
    const integrations = (rows ?? []).map((row) =>
      toPublicIntegration(row, secretSet.has(row.id as string))
    );

    return jsonResponse({ integrations }, 200, corsHeaders);
  }

  if (action === 'save') {
    const p = body.payload;
    if (!p) {
      return jsonResponse({ error: 'Missing email configuration payload.' }, 400, corsHeaders);
    }

    const senderName = (p.senderName || '').trim();
    const senderEmail = (p.senderEmail || '').trim().toLowerCase();
    const smtpUsername = (p.smtpUsername || '').trim();
    const smtpPassword = p.smtpPassword || '';
    const encryptionProtocol = p.encryptionProtocol;
    const smtpPort = Number(p.smtpPort);
    const providerType = p.providerType || 'custom_smtp';

    if (!senderName) {
      return jsonResponse({ error: 'Sender display name is required.' }, 400, corsHeaders);
    }
    if (!EMAIL_RE.test(senderEmail)) {
      return jsonResponse({ error: 'Enter a valid sender email address.' }, 400, corsHeaders);
    }
    if (!smtpUsername) {
      return jsonResponse({ error: 'SMTP authentication username is required.' }, 400, corsHeaders);
    }
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
      return jsonResponse({ error: 'SMTP port must be between 1 and 65535.' }, 400, corsHeaders);
    }
    if (encryptionProtocol !== 'SSL/TLS' && encryptionProtocol !== 'STARTTLS') {
      return jsonResponse({ error: 'Encryption protocol must be SSL/TLS or STARTTLS.' }, 400, corsHeaders);
    }
    if (encryptionProtocol === 'SSL/TLS' && smtpPort !== 465) {
      return jsonResponse({ error: 'Implicit SSL/TLS requires port 465.' }, 400, corsHeaders);
    }
    if (encryptionProtocol === 'STARTTLS' && smtpPort === 465) {
      return jsonResponse({ error: 'STARTTLS cannot be used on port 465. Use port 587.' }, 400, corsHeaders);
    }

    let cleanHost: string;
    try {
      cleanHost = validateHostnameSyntax(p.smtpHost || '');
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Invalid SMTP host.' },
        400,
        corsHeaders
      );
    }

    if (smtpPassword && !masterKey) {
      return jsonResponse(
        { error: 'EMAIL_ENCRYPTION_MASTER_KEY is not configured on the server.' },
        500,
        corsHeaders
      );
    }

    const transportType =
      encryptionProtocol === 'SSL/TLS' && smtpPort === 465
        ? 'direct_ssl'
        : 'starttls_relay';

    const targetId = p.integrationId?.trim() || crypto.randomUUID();

    let existingRow: Record<string, unknown> | null = null;
    if (p.integrationId) {
      const { data } = await adminClient
        .from('email_integrations')
        .select('*')
        .eq('id', targetId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (!data) {
        return jsonResponse({ error: 'Email integration not found.' }, 404, corsHeaders);
      }
      existingRow = data;
    }

    const { data: existingSecret } = await adminClient
      .from('email_integration_secrets')
      .select('id')
      .eq('integration_id', targetId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!smtpPassword && !existingSecret) {
      return jsonResponse(
        { error: 'SMTP password or application password is required.' },
        400,
        corsHeaders
      );
    }

    const { count: activeCount } = await adminClient
      .from('email_integrations')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('is_active', true);

    const shouldBePrimary = Boolean(p.isPrimary ?? (activeCount === 0 || existingRow?.is_primary));

    if (shouldBePrimary) {
      await adminClient
        .from('email_integrations')
        .update({ is_primary: false })
        .eq('user_id', user.id)
        .neq('id', targetId);
    }

    const rowPayload = {
      id: targetId,
      user_id: user.id,
      provider_type: providerType,
      sender_name: senderName,
      sender_email: senderEmail,
      smtp_host: cleanHost,
      smtp_port: smtpPort,
      encryption_protocol: encryptionProtocol,
      smtp_username: smtpUsername,
      transport_type: transportType,
      is_active: true,
      is_primary: shouldBePrimary,
      connection_status: existingRow?.connection_status === 'connected' && !smtpPassword
        ? 'connected'
        : 'not_configured',
      last_error: null,
    };

    const { data: savedRow, error: saveError } = await adminClient
      .from('email_integrations')
      .upsert(rowPayload, { onConflict: 'id' })
      .select('*')
      .single();

    if (saveError || !savedRow) {
      return jsonResponse(
        { error: saveError?.message || 'Failed to save email configuration.' },
        500,
        corsHeaders
      );
    }

    if (smtpPassword) {
      const envelope = await encryptEnvelopeSecret(
        { smtpPassword },
        masterKey,
        { userId: user.id, integrationId: targetId, keyVersion: 1 }
      );
      const { error: secretError } = await adminClient
        .from('email_integration_secrets')
        .upsert(
          {
            integration_id: targetId,
            user_id: user.id,
            key_version: envelope.keyVersion,
            wrapped_dek: envelope.wrappedDek,
            dek_iv: envelope.dekIv,
            encrypted_payload: envelope.encryptedPayload,
            payload_iv: envelope.payloadIv,
          },
          { onConflict: 'integration_id' }
        );

      if (secretError) {
        return jsonResponse(
          { error: 'Failed to store encrypted SMTP credentials.' },
          500,
          corsHeaders
        );
      }
    }

    await adminClient.from('email_audit_logs').insert({
      user_id: user.id,
      integration_id: targetId,
      action: 'save_config',
      transport_type: transportType,
      outcome: 'success',
    });

    return jsonResponse(
      { integration: toPublicIntegration(savedRow, true) },
      200,
      corsHeaders
    );
  }

  if (action === 'test_connection') {
    const integrationId = (body.integrationId || '').trim();
    if (!integrationId) {
      return jsonResponse({ error: 'integrationId is required.' }, 400, corsHeaders);
    }

    const tenMinAgo = new Date(Date.now() - 10 * 60_000).toISOString();
    const { count: recentTests } = await adminClient
      .from('email_audit_logs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .eq('action', 'test_connection')
      .gte('created_at', tenMinAgo);

    if ((recentTests ?? 0) >= 12) {
      await adminClient.from('email_audit_logs').insert({
        user_id: user.id,
        integration_id: integrationId,
        action: 'rate_limited',
        transport_type: 'none',
        outcome: 'failure',
        error_code: 'TEST_RATE_LIMIT',
      });
      return jsonResponse(
        { error: 'Too many connection tests in a short window. Wait a few minutes and retry.' },
        429,
        corsHeaders
      );
    }

    const { data: integration } = await adminClient
      .from('email_integrations')
      .select('*')
      .eq('id', integrationId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!integration) {
      return jsonResponse({ error: 'Email integration not found.' }, 404, corsHeaders);
    }

    const { data: secretRow } = await adminClient
      .from('email_integration_secrets')
      .select('*')
      .eq('integration_id', integrationId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!secretRow) {
      return jsonResponse(
        { error: 'No SMTP credentials are saved for this configuration. Re-enter your password and save first.' },
        400,
        corsHeaders
      );
    }

    await adminClient
      .from('email_integrations')
      .update({ connection_status: 'testing', last_error: null })
      .eq('id', integrationId)
      .eq('user_id', user.id);

    const typedIntegration = integration as unknown as IntegrationConfigRow;
    const transport = getEmailTransport(typedIntegration, jwt);
    const testedAt = new Date().toISOString();

    try {
      let smtpPassword = '';
      if (transport.transportId === 'direct_ssl') {
        if (!masterKey) {
          throw new Error('EMAIL_ENCRYPTION_MASTER_KEY is missing.');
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
          { userId: user.id, integrationId }
        );
        smtpPassword = decrypted.smtpPassword;
      }

      await transport.verifyConnection(typedIntegration, {
        username: typedIntegration.smtp_username,
        password: smtpPassword,
      });

      const { data: updated } = await adminClient
        .from('email_integrations')
        .update({
          connection_status: 'connected',
          is_active: true,
          last_tested_at: testedAt,
          last_error: null,
        })
        .eq('id', integrationId)
        .eq('user_id', user.id)
        .select('*')
        .single();

      await adminClient.from('email_audit_logs').insert({
        user_id: user.id,
        integration_id: integrationId,
        action: 'test_connection',
        transport_type: transport.transportId,
        outcome: 'success',
      });

      return jsonResponse(
        { integration: toPublicIntegration(updated ?? integration, true), ok: true },
        200,
        corsHeaders
      );
    } catch (err) {
      const safeError = sanitizeSmtpErrorMessage(err);
      const { data: updated } = await adminClient
        .from('email_integrations')
        .update({
          connection_status: 'error',
          last_tested_at: testedAt,
          last_error: safeError,
        })
        .eq('id', integrationId)
        .eq('user_id', user.id)
        .select('*')
        .single();

      await adminClient.from('email_audit_logs').insert({
        user_id: user.id,
        integration_id: integrationId,
        action: 'test_connection',
        transport_type: transport.transportId,
        outcome: 'failure',
        error_code: 'VERIFY_FAILED',
      });

      return jsonResponse(
        {
          error: safeError,
          integration: toPublicIntegration(updated ?? integration, true),
          ok: false,
        },
        400,
        corsHeaders
      );
    }
  }

  if (action === 'set_primary') {
    const integrationId = (body.integrationId || '').trim();
    if (!integrationId) {
      return jsonResponse({ error: 'integrationId is required.' }, 400, corsHeaders);
    }

    const { data: target } = await adminClient
      .from('email_integrations')
      .select('*')
      .eq('id', integrationId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!target) {
      return jsonResponse({ error: 'Email integration not found.' }, 404, corsHeaders);
    }

    await adminClient
      .from('email_integrations')
      .update({ is_primary: false })
      .eq('user_id', user.id)
      .neq('id', integrationId);

    const { data: updated } = await adminClient
      .from('email_integrations')
      .update({ is_primary: true, is_active: true })
      .eq('id', integrationId)
      .eq('user_id', user.id)
      .select('*')
      .single();

    await adminClient.from('email_audit_logs').insert({
      user_id: user.id,
      integration_id: integrationId,
      action: 'set_primary',
      transport_type: String(target.transport_type || 'none'),
      outcome: 'success',
    });

    const { data: secretRow } = await adminClient
      .from('email_integration_secrets')
      .select('id')
      .eq('integration_id', integrationId)
      .eq('user_id', user.id)
      .maybeSingle();

    return jsonResponse(
      { integration: toPublicIntegration(updated ?? target, Boolean(secretRow)) },
      200,
      corsHeaders
    );
  }

  if (action === 'disconnect') {
    const integrationId = (body.integrationId || '').trim();
    if (!integrationId) {
      return jsonResponse({ error: 'integrationId is required.' }, 400, corsHeaders);
    }

    const { data: target } = await adminClient
      .from('email_integrations')
      .select('*')
      .eq('id', integrationId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!target) {
      return jsonResponse({ error: 'Email integration not found.' }, 404, corsHeaders);
    }

    await adminClient
      .from('email_integration_secrets')
      .delete()
      .eq('integration_id', integrationId)
      .eq('user_id', user.id);

    const { data: updated } = await adminClient
      .from('email_integrations')
      .update({
        is_active: false,
        is_primary: false,
        connection_status: 'disconnected',
        last_error: null,
      })
      .eq('id', integrationId)
      .eq('user_id', user.id)
      .select('*')
      .single();

    await adminClient.from('email_audit_logs').insert({
      user_id: user.id,
      integration_id: integrationId,
      action: 'disconnect',
      transport_type: String(target.transport_type || 'none'),
      outcome: 'success',
    });

    return jsonResponse(
      { integration: toPublicIntegration(updated ?? target, false) },
      200,
      corsHeaders
    );
  }

  return jsonResponse({ error: 'Unsupported action.' }, 400, corsHeaders);
});

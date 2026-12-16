// Dedicated Authenticated Node.js SMTP Relay for PrimeMeet (Option B: Port 587 STARTTLS)
// Required because hosted Supabase Edge Functions block outbound TCP on ports 25 & 587.
// Security: Verifies BOTH `x-relay-secret` (timing-safe) AND Supabase user JWT, enforces
// ownership of `email_integrations` + `email_integration_secrets`, performs DNS SSRF IP
// validation, and decrypts envelope-encrypted credentials in memory only.

import 'dotenv/config';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import express, { type Request, type Response } from 'express';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';
import {
  decryptEnvelopeSecret,
  isBlockedIpAddress,
  sanitizeSmtpErrorMessage,
  validateSmtpHostname,
} from '../src/utils/emailSecurity.ts';

interface RelayIntegrationRow {
  id: string;
  user_id: string;
  sender_name: string;
  sender_email: string;
  smtp_host: string;
  smtp_port: number;
  encryption_protocol: 'SSL/TLS' | 'STARTTLS';
  smtp_username: string;
  is_active: boolean;
}

interface RelaySecretRow {
  key_version: number;
  wrapped_dek: string;
  dek_iv: string;
  encrypted_payload: string;
  payload_iv: string;
}

interface OutboundPayload {
  toEmail: string;
  toName?: string;
  subject: string;
  text: string;
  html: string;
  icsContent?: string;
  icsMethod?: 'REQUEST' | 'CANCEL';
  icsFilename?: string;
}

const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const EMAIL_ENCRYPTION_MASTER_KEY = (process.env.EMAIL_ENCRYPTION_MASTER_KEY || '').trim();
const RELAY_INTERNAL_SECRET = (process.env.RELAY_INTERNAL_SECRET || '').trim();
const RELAY_PORT = Number(process.env.RELAY_PORT || process.env.PORT || 8787);

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function formatFromHeader(name: string, email: string): string {
  const cleanName = name.replace(/["\r\n]/g, '').trim();
  return cleanName ? `"${cleanName}" <${email.trim()}>` : email.trim();
}

async function resolveAndValidateHostNode(rawHost: string): Promise<{ hostname: string; resolvedIp: string }> {
  const hostCheck = validateSmtpHostname(rawHost);
  if (!hostCheck.valid) {
    throw new Error(hostCheck.error || 'Invalid SMTP hostname.');
  }
  const hostname = hostCheck.host;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
    return { hostname, resolvedIp: hostname };
  }

  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('ENOTFOUND: SMTP hostname could not be resolved.');
  }

  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      throw new Error('SSRF blocked: SMTP hostname resolved to a private or restricted IP.');
    }
  }
  return { hostname, resolvedIp: records[0].address };
}

async function authorizeAndLoadCredentials(req: Request): Promise<{
  integration: RelayIntegrationRow;
  password: string;
}> {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !EMAIL_ENCRYPTION_MASTER_KEY || !RELAY_INTERNAL_SECRET) {
    throw Object.assign(new Error('SMTP relay server is missing required environment secrets.'), { statusCode: 500 });
  }

  const providedSecret = (req.header('x-relay-secret') || '').trim();
  if (!timingSafeEquals(providedSecret, RELAY_INTERNAL_SECRET)) {
    throw Object.assign(new Error('Unauthorized relay caller.'), { statusCode: 401 });
  }

  const authHeader = (req.header('authorization') || '').trim();
  const jwt = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!jwt) {
    throw Object.assign(new Error('Missing user authorization token.'), { statusCode: 401 });
  }

  const integrationId = String(req.body?.integrationId || '').trim();
  if (!integrationId) {
    throw Object.assign(new Error('integrationId is required.'), { statusCode: 400 });
  }

  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const { data: userRes, error: userErr } = await adminClient.auth.getUser(jwt);
  if (userErr || !userRes?.user) {
    throw Object.assign(new Error('Invalid or expired user token.'), { statusCode: 401 });
  }
  const userId = userRes.user.id;

  const { data: integration } = await adminClient
    .from('email_integrations')
    .select('id, user_id, sender_name, sender_email, smtp_host, smtp_port, encryption_protocol, smtp_username, is_active')
    .eq('id', integrationId)
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle();

  if (!integration) {
    throw Object.assign(new Error('Active email integration not found for user.'), { statusCode: 404 });
  }

  const { data: secretRow } = await adminClient
    .from('email_integration_secrets')
    .select('key_version, wrapped_dek, dek_iv, encrypted_payload, payload_iv')
    .eq('integration_id', integrationId)
    .eq('user_id', userId)
    .maybeSingle();

  if (!secretRow) {
    throw Object.assign(new Error('Saved SMTP credentials not found.'), { statusCode: 400 });
  }

  const typedSecret = secretRow as unknown as RelaySecretRow;
  const decrypted = await decryptEnvelopeSecret(
    {
      keyVersion: typedSecret.key_version,
      wrappedDek: typedSecret.wrapped_dek,
      dekIv: typedSecret.dek_iv,
      encryptedPayload: typedSecret.encrypted_payload,
      payloadIv: typedSecret.payload_iv,
    },
    EMAIL_ENCRYPTION_MASTER_KEY,
    { userId, integrationId }
  );

  return {
    integration: integration as unknown as RelayIntegrationRow,
    password: decrypted.smtpPassword,
  };
}

async function createNodemailerTransport(integration: RelayIntegrationRow, password: string) {
  const { hostname, resolvedIp } = await resolveAndValidateHostNode(integration.smtp_host);
  const isImplicitSsl = integration.encryption_protocol === 'SSL/TLS' && integration.smtp_port === 465;

  return nodemailer.createTransport({
    host: resolvedIp,
    port: integration.smtp_port,
    secure: isImplicitSsl,
    requireTLS: integration.encryption_protocol === 'STARTTLS',
    auth: {
      user: integration.smtp_username,
      pass: password,
    },
    tls: {
      servername: hostname,
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

const app = express();
app.use(express.json({ limit: '512kb' }));

app.get('/health', (_req: Request, res: Response) => {
  res.json({ ok: true, service: 'primemeet-smtp-relay' });
});

app.post('/relay/verify', async (req: Request, res: Response) => {
  try {
    const { integration, password } = await authorizeAndLoadCredentials(req);
    const transporter = await createNodemailerTransport(integration, password);
    try {
      await transporter.verify();
      res.json({ ok: true });
    } finally {
      transporter.close();
    }
  } catch (err) {
    const statusCode = (err as { statusCode?: number }).statusCode || 400;
    const message =
      statusCode === 401 || statusCode === 404 || statusCode === 500
        ? (err as Error).message
        : sanitizeSmtpErrorMessage(err);
    res.status(statusCode).json({ error: message });
  }
});

app.post('/relay/send', async (req: Request, res: Response) => {
  try {
    const { integration, password } = await authorizeAndLoadCredentials(req);
    const payload = req.body?.payload as OutboundPayload | undefined;
    if (!payload?.toEmail || !payload?.subject) {
      res.status(400).json({ error: 'Invalid outbound message payload.' });
      return;
    }

    const transporter = await createNodemailerTransport(integration, password);
    try {
      const info = await transporter.sendMail({
        from: formatFromHeader(integration.sender_name, integration.sender_email),
        to: payload.toName
          ? formatFromHeader(payload.toName, payload.toEmail)
          : payload.toEmail.trim(),
        replyTo: integration.sender_email.trim(),
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
        ...(payload.icsContent
          ? {
              icalEvent: {
                filename: payload.icsFilename || 'invite.ics',
                method: payload.icsMethod || 'REQUEST',
                content: payload.icsContent,
              },
              attachments: [
                {
                  filename: payload.icsFilename || 'invite.ics',
                  content: payload.icsContent,
                  contentType: `text/calendar; charset=utf-8; method=${payload.icsMethod || 'REQUEST'}`,
                },
              ],
            }
          : {}),
      });
      res.json({ ok: true, messageId: String(info.messageId || '') });
    } finally {
      transporter.close();
    }
  } catch (err) {
    const statusCode = (err as { statusCode?: number }).statusCode || 400;
    const message =
      statusCode === 401 || statusCode === 404 || statusCode === 500
        ? (err as Error).message
        : sanitizeSmtpErrorMessage(err);
    res.status(statusCode).json({ error: message });
  }
});

app.listen(RELAY_PORT, '0.0.0.0', () => {
  console.log(`PrimeMeet authenticated SMTP relay listening on port ${RELAY_PORT}`);
});

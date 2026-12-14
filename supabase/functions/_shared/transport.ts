// EmailTransport Abstraction Layer
// Supports:
// - SmtpSslProvider (Option A: Direct Implicit SSL/TLS on Port 465 from Edge Function)
// - SmtpStartTlsRelayProvider (Option B: Authenticated Node.js SMTP Relay for Port 587 STARTTLS)
// - Extensible slots for FutureGmailProvider & FutureMicrosoftProvider

import nodemailer from 'npm:nodemailer@6.10.0';
import { resolveAndValidateSmtpHost } from './security.ts';

export interface IntegrationConfigRow {
  id: string;
  user_id: string;
  provider_type: string;
  sender_name: string;
  sender_email: string;
  smtp_host: string;
  smtp_port: number;
  encryption_protocol: 'SSL/TLS' | 'STARTTLS';
  smtp_username: string;
  transport_type: 'direct_ssl' | 'starttls_relay' | 'oauth_api';
  is_active: boolean;
}

export interface SmtpCredentials {
  username: string;
  password: string;
}

export interface OutboundEmailPayload {
  toEmail: string;
  toName?: string;
  subject: string;
  text: string;
  html: string;
  icsContent?: string;
  icsMethod?: 'REQUEST' | 'CANCEL';
  icsFilename?: string;
}

export interface TransportSendResult {
  messageId: string;
  transportUsed: string;
}

export interface EmailTransport {
  readonly transportId: string;
  verifyConnection(config: IntegrationConfigRow, creds: SmtpCredentials): Promise<void>;
  sendMessage(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ): Promise<TransportSendResult>;
  sendCalendarInvitation(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ): Promise<TransportSendResult>;
  sendCalendarUpdate(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ): Promise<TransportSendResult>;
  sendCalendarCancellation(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ): Promise<TransportSendResult>;
}

function formatFromHeader(name: string, email: string): string {
  const cleanName = name.replace(/["\r\n]/g, '').trim();
  return cleanName ? `"${cleanName}" <${email.trim()}>` : email.trim();
}

export class SmtpSslProvider implements EmailTransport {
  readonly transportId = 'direct_ssl';

  private async createVerifiedTransporter(config: IntegrationConfigRow, creds: SmtpCredentials) {
    if (config.encryption_protocol !== 'SSL/TLS' || config.smtp_port !== 465) {
      throw new Error('Direct Edge transport requires port 465 with SSL/TLS encryption.');
    }

    const { hostname, resolvedIp } = await resolveAndValidateSmtpHost(config.smtp_host);
    return nodemailer.createTransport({
      host: resolvedIp,
      port: 465,
      secure: true,
      auth: {
        user: creds.username,
        pass: creds.password,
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

  async verifyConnection(config: IntegrationConfigRow, creds: SmtpCredentials): Promise<void> {
    const transporter = await this.createVerifiedTransporter(config, creds);
    try {
      await transporter.verify();
    } finally {
      transporter.close();
    }
  }

  async sendMessage(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ): Promise<TransportSendResult> {
    const transporter = await this.createVerifiedTransporter(config, creds);
    try {
      const info = await transporter.sendMail({
        from: formatFromHeader(config.sender_name, config.sender_email),
        to: payload.toName
          ? formatFromHeader(payload.toName, payload.toEmail)
          : payload.toEmail.trim(),
        replyTo: config.sender_email.trim(),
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
      return {
        messageId: String(info.messageId || ''),
        transportUsed: this.transportId,
      };
    } finally {
      transporter.close();
    }
  }

  sendCalendarInvitation(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ) {
    return this.sendMessage(config, creds, { ...payload, icsMethod: 'REQUEST' });
  }

  sendCalendarUpdate(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ) {
    return this.sendMessage(config, creds, { ...payload, icsMethod: 'REQUEST' });
  }

  sendCalendarCancellation(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ) {
    return this.sendMessage(config, creds, { ...payload, icsMethod: 'CANCEL' });
  }
}

export class SmtpStartTlsRelayProvider implements EmailTransport {
  readonly transportId = 'starttls_relay';

  constructor(private readonly userJwt: string) {}

  private getRelayConfig(): { relayUrl: string; relaySecret: string } {
    const relayUrl = (Deno.env.get('SMTP_RELAY_URL') || '').trim().replace(/\/$/, '');
    const relaySecret = (Deno.env.get('RELAY_INTERNAL_SECRET') || '').trim();
    if (!relayUrl || !relaySecret) {
      throw new Error(
        'Port 587 STARTTLS requires the dedicated SMTP relay service (SMTP_RELAY_URL and RELAY_INTERNAL_SECRET).'
      );
    }
    return { relayUrl, relaySecret };
  }

  private async callRelay<T>(path: string, body: Record<string, unknown>): Promise<T> {
    const { relayUrl, relaySecret } = this.getRelayConfig();
    const res = await fetch(`${relayUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.userJwt}`,
        'x-relay-secret': relaySecret,
      },
      body: JSON.stringify(body),
    });

    const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) {
      throw new Error(data.error || `SMTP relay returned status ${res.status}`);
    }
    return data;
  }

  async verifyConnection(config: IntegrationConfigRow, _creds: SmtpCredentials): Promise<void> {
    await this.callRelay('/relay/verify', { integrationId: config.id });
  }

  async sendMessage(
    config: IntegrationConfigRow,
    _creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ): Promise<TransportSendResult> {
    const result = await this.callRelay<{ messageId: string }>('/relay/send', {
      integrationId: config.id,
      payload,
    });
    return {
      messageId: result.messageId || '',
      transportUsed: this.transportId,
    };
  }

  sendCalendarInvitation(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ) {
    return this.sendMessage(config, creds, { ...payload, icsMethod: 'REQUEST' });
  }

  sendCalendarUpdate(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ) {
    return this.sendMessage(config, creds, { ...payload, icsMethod: 'REQUEST' });
  }

  sendCalendarCancellation(
    config: IntegrationConfigRow,
    creds: SmtpCredentials,
    payload: OutboundEmailPayload
  ) {
    return this.sendMessage(config, creds, { ...payload, icsMethod: 'CANCEL' });
  }
}

export class FutureOAuthProvider implements EmailTransport {
  readonly transportId = 'oauth_api';

  constructor(private readonly providerLabel: string) {}

  async verifyConnection(): Promise<void> {
    throw new Error(`${this.providerLabel} OAuth adapter is reserved for a future release.`);
  }
  async sendMessage(): Promise<TransportSendResult> {
    throw new Error(`${this.providerLabel} OAuth adapter is reserved for a future release.`);
  }
  async sendCalendarInvitation(): Promise<TransportSendResult> {
    throw new Error(`${this.providerLabel} OAuth adapter is reserved for a future release.`);
  }
  async sendCalendarUpdate(): Promise<TransportSendResult> {
    throw new Error(`${this.providerLabel} OAuth adapter is reserved for a future release.`);
  }
  async sendCalendarCancellation(): Promise<TransportSendResult> {
    throw new Error(`${this.providerLabel} OAuth adapter is reserved for a future release.`);
  }
}

export function getEmailTransport(
  config: IntegrationConfigRow,
  userJwt: string
): EmailTransport {
  if (config.provider_type === 'gmail_oauth') {
    return new FutureOAuthProvider('Gmail');
  }
  if (config.provider_type === 'microsoft_oauth') {
    return new FutureOAuthProvider('Microsoft 365');
  }
  if (config.encryption_protocol === 'SSL/TLS' && config.smtp_port === 465) {
    return new SmtpSslProvider();
  }
  return new SmtpStartTlsRelayProvider(userJwt);
}

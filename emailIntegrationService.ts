import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  EmailIntegration,
  EmailIntegrationFormInput,
  InvitationMethod,
  MeetingAttendee,
  MeetingInvitation,
} from '../types/meeting';
import {
  sanitizeSmtpErrorMessage,
  validateEmailIntegrationInput,
} from '../utils/emailSecurity';

const LOCAL_INTEGRATIONS_PREFIX = 'primemeet_email_integrations_';

function readLocalIntegrations(userId: string): EmailIntegration[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_INTEGRATIONS_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as EmailIntegration[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalIntegrations(userId: string, items: EmailIntegration[]): void {
  localStorage.setItem(`${LOCAL_INTEGRATIONS_PREFIX}${userId}`, JSON.stringify(items));
}

async function invokeEdgeFunction<T>(
  functionName: string,
  body: Record<string, unknown>
): Promise<T> {
  if (!supabase) {
    throw new Error('Supabase client is not initialized.');
  }

  const { data, error } = await supabase.functions.invoke(functionName, {
    body,
  });

  if (error) {
    // Extract structured error returned by the Edge Function when available
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === 'function') {
      try {
        const parsed = (await context.json()) as { error?: string };
        if (parsed?.error) {
          throw new Error(parsed.error);
        }
      } catch (inner) {
        if (inner instanceof Error && inner.message && !inner.message.includes('JSON')) {
          throw inner;
        }
      }
    }
    throw new Error(error.message || `Edge Function ${functionName} failed.`);
  }

  if (data && typeof data === 'object' && 'error' in data && (data as { error?: string }).error) {
    throw new Error(String((data as { error: string }).error));
  }

  return data as T;
}

export interface SendInvitationResponse {
  sentCount: number;
  failedCount: number;
  eventSequence: number;
  senderEmail?: string;
  results: Array<{
    attendeeId: string;
    recipientEmail: string;
    status: string;
    errorMessage?: string;
  }>;
}

export const emailIntegrationService = {
  async listIntegrations(userId: string): Promise<EmailIntegration[]> {
    if (isSupabaseConfigured && supabase) {
      const res = await invokeEdgeFunction<{ integrations: EmailIntegration[] }>(
        'email-integration',
        { action: 'list' }
      );
      return res.integrations ?? [];
    }

    return readLocalIntegrations(userId);
  },

  async saveIntegration(
    userId: string,
    input: EmailIntegrationFormInput & { integrationId?: string }
  ): Promise<EmailIntegration> {
    const validation = validateEmailIntegrationInput(input, {
      requirePassword: !input.integrationId,
    });
    const firstErr = Object.values(validation.errors)[0];
    if (firstErr) {
      throw new Error(firstErr);
    }

    if (isSupabaseConfigured && supabase) {
      const res = await invokeEdgeFunction<{ integration: EmailIntegration }>(
        'email-integration',
        {
          action: 'save',
          payload: {
            integrationId: input.integrationId,
            providerType: input.providerType,
            senderName: input.senderName.trim(),
            senderEmail: input.senderEmail.trim().toLowerCase(),
            smtpHost: input.smtpHost.trim().toLowerCase(),
            smtpPort: Number(input.smtpPort),
            encryptionProtocol: input.encryptionProtocol,
            smtpUsername: input.smtpUsername.trim(),
            smtpPassword: input.smtpPassword || undefined,
            isPrimary: input.isPrimary,
          },
        }
      );
      return res.integration;
    }

    // Local preview persistence (never stores plaintext password in browser storage)
    const now = new Date().toISOString();
    const list = readLocalIntegrations(userId);
    const targetId = input.integrationId || `smtp-${Date.now()}`;
    const existing = list.find((item) => item.id === targetId);
    if (!input.smtpPassword && !existing?.hasPassword) {
      throw new Error('SMTP password or application password is required.');
    }

    const transportType =
      input.encryptionProtocol === 'SSL/TLS' && Number(input.smtpPort) === 465
        ? 'direct_ssl'
        : 'starttls_relay';

    const shouldBePrimary = Boolean(input.isPrimary || list.filter((i) => i.isActive).length === 0);
    const saved: EmailIntegration = {
      id: targetId,
      userId,
      providerType: input.providerType,
      senderName: input.senderName.trim(),
      senderEmail: input.senderEmail.trim().toLowerCase(),
      smtpHost: input.smtpHost.trim().toLowerCase(),
      smtpPort: Number(input.smtpPort),
      encryptionProtocol: input.encryptionProtocol,
      smtpUsername: input.smtpUsername.trim(),
      transportType,
      isActive: true,
      isPrimary: shouldBePrimary,
      connectionStatus: existing?.connectionStatus === 'connected' && !input.smtpPassword ? 'connected' : 'not_configured',
      lastTestedAt: existing?.lastTestedAt ?? null,
      lastError: null,
      hasPassword: true,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const next = list
      .filter((item) => item.id !== targetId)
      .map((item) => (shouldBePrimary ? { ...item, isPrimary: false } : item));
    next.unshift(saved);
    writeLocalIntegrations(userId, next);
    return saved;
  },

  async testConnection(
    userId: string,
    integrationId: string
  ): Promise<{ integration: EmailIntegration; ok: boolean; error?: string }> {
    if (isSupabaseConfigured && supabase) {
      const res = await invokeEdgeFunction<{
        integration: EmailIntegration;
        ok: boolean;
        error?: string;
      }>('email-integration', {
        action: 'test_connection',
        integrationId,
      });
      return res;
    }

    const list = readLocalIntegrations(userId);
    const target = list.find((i) => i.id === integrationId);
    if (!target) {
      throw new Error('Email integration not found.');
    }

    try {
      const validation = validateEmailIntegrationInput(
        {
          providerType: target.providerType,
          senderName: target.senderName,
          senderEmail: target.senderEmail,
          smtpHost: target.smtpHost,
          smtpPort: target.smtpPort,
          encryptionProtocol: target.encryptionProtocol,
          smtpUsername: target.smtpUsername,
          smtpPassword: target.hasPassword ? 'stored-secret' : '',
          isPrimary: target.isPrimary,
        },
        { requirePassword: true }
      );
      const errMsg = Object.values(validation.errors)[0];
      if (errMsg) throw new Error(errMsg);

      const updated: EmailIntegration = {
        ...target,
        isActive: true,
        connectionStatus: 'connected',
        lastTestedAt: new Date().toISOString(),
        lastError: null,
        updatedAt: new Date().toISOString(),
      };
      writeLocalIntegrations(
        userId,
        list.map((item) => (item.id === integrationId ? updated : item))
      );
      return { integration: updated, ok: true };
    } catch (err) {
      const safe = sanitizeSmtpErrorMessage(err);
      const updated: EmailIntegration = {
        ...target,
        connectionStatus: 'error',
        lastTestedAt: new Date().toISOString(),
        lastError: safe,
        updatedAt: new Date().toISOString(),
      };
      writeLocalIntegrations(
        userId,
        list.map((item) => (item.id === integrationId ? updated : item))
      );
      return { integration: updated, ok: false, error: safe };
    }
  },

  async setPrimary(userId: string, integrationId: string): Promise<EmailIntegration> {
    if (isSupabaseConfigured && supabase) {
      const res = await invokeEdgeFunction<{ integration: EmailIntegration }>(
        'email-integration',
        { action: 'set_primary', integrationId }
      );
      return res.integration;
    }

    const list = readLocalIntegrations(userId);
    let updatedItem: EmailIntegration | null = null;
    const next = list.map((item) => {
      if (item.id === integrationId) {
        updatedItem = {
          ...item,
          isPrimary: true,
          isActive: true,
          updatedAt: new Date().toISOString(),
        };
        return updatedItem;
      }
      return { ...item, isPrimary: false };
    });
    if (!updatedItem) throw new Error('Email integration not found.');
    writeLocalIntegrations(userId, next);
    return updatedItem;
  },

  async disconnect(userId: string, integrationId: string): Promise<EmailIntegration> {
    if (isSupabaseConfigured && supabase) {
      const res = await invokeEdgeFunction<{ integration: EmailIntegration }>(
        'email-integration',
        { action: 'disconnect', integrationId }
      );
      return res.integration;
    }

    const list = readLocalIntegrations(userId);
    let disconnected: EmailIntegration | null = null;
    const next = list.map((item) => {
      if (item.id === integrationId) {
        disconnected = {
          ...item,
          isActive: false,
          isPrimary: false,
          hasPassword: false,
          connectionStatus: 'disconnected',
          lastError: null,
          updatedAt: new Date().toISOString(),
        };
        return disconnected;
      }
      return item;
    });
    if (!disconnected) throw new Error('Email integration not found.');
    writeLocalIntegrations(userId, next);
    return disconnected;
  },

  async sendMeetingInvitation(params: {
    userId: string;
    meetingId: string;
    method: InvitationMethod;
    attendeeIds?: string[];
    isUpdate?: boolean;
    idempotencyKey?: string;
    timezone?: string;
    // Used in local preview mode only
    localAttendees?: MeetingAttendee[];
    localEventUid?: string;
    localNextSequence?: number;
    onLocalRecordInvitations?: (records: MeetingInvitation[]) => void;
  }): Promise<SendInvitationResponse> {
    if (isSupabaseConfigured && supabase) {
      return invokeEdgeFunction<SendInvitationResponse>('send-meeting-invitation', {
        meetingId: params.meetingId,
        method: params.method,
        attendeeIds: params.attendeeIds,
        isUpdate: params.isUpdate,
        idempotencyKey: params.idempotencyKey,
        timezone: params.timezone,
      });
    }

    // Local preview enforcement: strictly require active configured integration (no global fallback)
    const list = readLocalIntegrations(params.userId);
    const active =
      list.find((i) => i.isActive && i.isPrimary && i.connectionStatus !== 'disconnected') ||
      list.find((i) => i.isActive && i.connectionStatus !== 'disconnected');

    if (!active || !active.hasPassword) {
      throw new Error(
        'No active personal email configuration found. Open Settings → Integrations → Email Configuration to connect your email account.'
      );
    }

    const targetAttendees = (params.localAttendees ?? []).filter(
      (a) => !params.attendeeIds?.length || params.attendeeIds.includes(a.id)
    );
    if (targetAttendees.length === 0) {
      throw new Error('Add at least one attendee to this meeting before sending invitations.');
    }

    const now = new Date().toISOString();
    const seq = params.localNextSequence ?? 0;
    const uid = params.localEventUid || `${params.meetingId}@primemeet.app`;
    const finalStatus = params.method === 'CANCEL' ? 'CANCELLED' : 'SENT';

    const createdInvites: MeetingInvitation[] = targetAttendees.map((att) => ({
      id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      userId: params.userId,
      meetingId: params.meetingId,
      attendeeId: att.id,
      integrationId: active.id,
      providerType: active.providerType,
      senderEmail: active.senderEmail,
      recipientEmail: att.email,
      recipientName: att.name,
      eventUid: uid,
      eventSequence: seq,
      invitationMethod: params.method,
      invitationStatus: finalStatus,
      providerMessageId: `<${uid}.${seq}@local-preview>`,
      errorMessage: null,
      sentAt: now,
      createdAt: now,
      updatedAt: now,
    }));

    params.onLocalRecordInvitations?.(createdInvites);

    return {
      sentCount: createdInvites.length,
      failedCount: 0,
      eventSequence: seq,
      senderEmail: active.senderEmail,
      results: createdInvites.map((inv) => ({
        attendeeId: inv.attendeeId || '',
        recipientEmail: inv.recipientEmail,
        status: inv.invitationStatus,
      })),
    };
  },
};

import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  Meeting,
  NotificationDeliveryLog,
  NotificationPreferences,
  PushSubscriptionRecord,
} from '../types/meeting';
import {
  DEFAULT_PUSH_INTERVALS,
  buildScheduledNotificationsForMeeting,
  normalizePushIntervals,
  reconcileScheduledNotifications,
  type ExistingScheduledNotificationRow,
} from '../utils/pushScheduling';
import {
  bytesToBase64Url,
  validateVapidPublicKey,
  validateVapidPublicKeyFormatSync,
} from '../utils/vapidValidation';

const PREFS_STORAGE_PREFIX = 'primemeet_push_prefs_';
const SUBS_STORAGE_PREFIX = 'primemeet_push_subs_';

export interface VapidBuildStatus {
  configured: boolean;
  valid: boolean;
  reason?: string;
  keyFingerprint?: string;
}

export interface WorkerPushStatus {
  workerActive: boolean;
  previewMode: boolean;
  publicKeyConfigured: boolean;
  publicKeyValid: boolean;
  privateKeyConfigured: boolean;
  privateKeyValid: boolean;
  subjectConfigured: boolean;
  subjectValid: boolean;
  keyPairValid: boolean;
  ready: boolean;
  clientMatchesWorker: boolean | null;
  supabaseConfigured: boolean;
  cronConfigured: boolean;
  issues: string[];
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replaceAll('-', '+').replaceAll('_', '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function getRawVapidPublicKey(): string {
  return ((import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || '').trim();
}

export function getVapidPublicKey(): string | null {
  const key = getRawVapidPublicKey();
  if (!key) return null;
  return validateVapidPublicKeyFormatSync(key).valid ? key : null;
}

export async function getVapidBuildStatus(): Promise<VapidBuildStatus> {
  const raw = getRawVapidPublicKey();
  if (!raw) {
    return {
      configured: false,
      valid: false,
      reason: 'VITE_VAPID_PUBLIC_KEY is not set in the Vite build environment.',
    };
  }
  const check = await validateVapidPublicKey(raw);
  return {
    configured: true,
    valid: check.valid,
    reason: check.reason,
    keyFingerprint: `${raw.slice(0, 12)}...${raw.slice(-8)}`,
  };
}

export async function fetchWorkerPushStatus(): Promise<WorkerPushStatus> {
  const rawKey = getRawVapidPublicKey();
  const query = rawKey ? `?clientPublicKey=${encodeURIComponent(rawKey)}` : '';

  try {
    const res = await fetch(`/api/push/status${query}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        workerActive: false,
        previewMode: true,
        publicKeyConfigured: false,
        publicKeyValid: false,
        privateKeyConfigured: false,
        privateKeyValid: false,
        subjectConfigured: false,
        subjectValid: false,
        keyPairValid: false,
        ready: false,
        clientMatchesWorker: null,
        supabaseConfigured: false,
        cronConfigured: false,
        issues: [
          'Cloudflare Worker endpoint (/api/push/status) is unavailable in local Vite preview.',
        ],
      };
    }

    const data = (await res.json()) as Partial<WorkerPushStatus>;
    return {
      workerActive: Boolean(data.workerActive),
      previewMode: false,
      publicKeyConfigured: Boolean(data.publicKeyConfigured),
      publicKeyValid: Boolean(data.publicKeyValid),
      privateKeyConfigured: Boolean(data.privateKeyConfigured),
      privateKeyValid: Boolean(data.privateKeyValid),
      subjectConfigured: Boolean(data.subjectConfigured),
      subjectValid: Boolean(data.subjectValid),
      keyPairValid: Boolean(data.keyPairValid),
      ready: Boolean(data.ready),
      clientMatchesWorker:
        typeof data.clientMatchesWorker === 'boolean' ? data.clientMatchesWorker : null,
      supabaseConfigured: Boolean(data.supabaseConfigured),
      cronConfigured: Boolean(data.cronConfigured),
      issues: Array.isArray(data.issues) ? data.issues : [],
    };
  } catch {
    return {
      workerActive: false,
      previewMode: true,
      publicKeyConfigured: false,
      publicKeyValid: false,
      privateKeyConfigured: false,
      privateKeyValid: false,
      subjectConfigured: false,
      subjectValid: false,
      keyPairValid: false,
      ready: false,
      clientMatchesWorker: null,
      supabaseConfigured: false,
      cronConfigured: false,
      issues: ['Unable to reach /api/push/status endpoint.'],
    };
  }
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function detectDeviceInfo(): { deviceLabel: string; platform: string } {
  if (typeof navigator === 'undefined') {
    return { deviceLabel: 'Web Browser', platform: 'web' };
  }
  const ua = navigator.userAgent || '';
  let os = 'Desktop';
  if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/CrOS/i.test(ua)) os = 'Chromebook';
  else if (/Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return {
    deviceLabel: `${browser} on ${os}`,
    platform: os.toLowerCase(),
  };
}

function defaultPreferences(userId: string): NotificationPreferences {
  return {
    userId,
    pushEnabled: false,
    emailEnabled: false,
    reminderIntervals: [...DEFAULT_PUSH_INTERVALS],
    quietHoursEnabled: false,
    quietHoursStart: null,
    quietHoursEnd: null,
  };
}

function readLocalPrefs(userId: string): NotificationPreferences {
  try {
    const raw = localStorage.getItem(`${PREFS_STORAGE_PREFIX}${userId}`);
    if (!raw) return defaultPreferences(userId);
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      ...defaultPreferences(userId),
      ...parsed,
      userId,
      reminderIntervals: normalizePushIntervals(parsed.reminderIntervals ?? DEFAULT_PUSH_INTERVALS),
    };
  } catch {
    return defaultPreferences(userId);
  }
}

function writeLocalPrefs(prefs: NotificationPreferences): void {
  localStorage.setItem(`${PREFS_STORAGE_PREFIX}${prefs.userId}`, JSON.stringify(prefs));
}

function readLocalSubs(userId: string): PushSubscriptionRecord[] {
  try {
    const raw = localStorage.getItem(`${SUBS_STORAGE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PushSubscriptionRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalSubs(userId: string, subs: PushSubscriptionRecord[]): void {
  localStorage.setItem(`${SUBS_STORAGE_PREFIX}${userId}`, JSON.stringify(subs));
}

export async function getActiveBrowserPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await navigator.serviceWorker.ready;
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export const pushNotificationService = {
  async getPreferences(userId: string): Promise<NotificationPreferences> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('notification_preferences')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        return readLocalPrefs(userId);
      }
      if (!data) {
        return defaultPreferences(userId);
      }
      return {
        userId,
        pushEnabled: Boolean(data.push_enabled),
        emailEnabled: Boolean(data.email_enabled),
        reminderIntervals: normalizePushIntervals(
          (data.reminder_intervals as number[] | null) ?? DEFAULT_PUSH_INTERVALS
        ),
        quietHoursEnabled: Boolean(data.quiet_hours_enabled),
        quietHoursStart: (data.quiet_hours_start as string | null) ?? null,
        quietHoursEnd: (data.quiet_hours_end as string | null) ?? null,
      };
    }

    return readLocalPrefs(userId);
  },

  async savePreferences(prefs: NotificationPreferences): Promise<NotificationPreferences> {
    const normalized: NotificationPreferences = {
      ...prefs,
      reminderIntervals: normalizePushIntervals(prefs.reminderIntervals),
    };
    writeLocalPrefs(normalized);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.from('notification_preferences').upsert({
        user_id: normalized.userId,
        push_enabled: normalized.pushEnabled,
        email_enabled: normalized.emailEnabled,
        reminder_intervals: normalized.reminderIntervals,
        quiet_hours_enabled: normalized.quietHoursEnabled,
        quiet_hours_start: normalized.quietHoursStart,
        quiet_hours_end: normalized.quietHoursEnd,
      });

      if (error && !error.message.includes('does not exist')) {
        throw new Error(`Unable to save notification preferences: ${error.message}`);
      }
    }

    return normalized;
  },

  async listSubscriptions(userId: string): Promise<PushSubscriptionRecord[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('push_subscriptions')
        .select('id, user_id, endpoint, device_label, platform, is_active, last_used_at, created_at')
        .eq('user_id', userId)
        .eq('is_active', true)
        .order('created_at', { ascending: false });

      if (!error && data) {
        return data.map((row) => ({
          id: String(row.id),
          userId: String(row.user_id),
          endpoint: String(row.endpoint),
          deviceLabel: String(row.device_label || 'Web Browser'),
          platform: String(row.platform || 'web'),
          isActive: Boolean(row.is_active),
          lastUsedAt: (row.last_used_at as string | null) ?? null,
          createdAt: String(row.created_at),
        }));
      }
    }
    return readLocalSubs(userId);
  },

  async listDeliveryLogs(userId: string): Promise<NotificationDeliveryLog[]> {
    if (!isSupabaseConfigured || !supabase) return [];
    const { data, error } = await supabase
      .from('notification_delivery_logs')
      .select('id, meeting_id, status, http_status, error_message, delivered_at')
      .eq('user_id', userId)
      .order('delivered_at', { ascending: false })
      .limit(10);

    if (error || !data) return [];
    return data.map((row) => ({
      id: String(row.id),
      meetingId: (row.meeting_id as string | null) ?? null,
      status: row.status as NotificationDeliveryLog['status'],
      httpStatus: row.http_status !== null ? Number(row.http_status) : null,
      errorMessage: (row.error_message as string | null) ?? null,
      deliveredAt: String(row.delivered_at),
    }));
  },

  async subscribeCurrentDevice(userId: string): Promise<{
    mode: 'web-push';
    endpoint: string;
    deviceLabel: string;
  }> {
    if (!isPushSupported()) {
      throw new Error('Web Push notifications are not supported in this browser.');
    }

    const rawKey = getRawVapidPublicKey();
    const keyValidation = await validateVapidPublicKey(rawKey);
    if (!keyValidation.valid) {
      throw new Error(
        keyValidation.reason ||
          'VITE_VAPID_PUBLIC_KEY is missing or invalid in this build. Set it in Google AI Studio and Cloudflare Build Variables, then redeploy.'
      );
    }

    const permission = await window.Notification.requestPermission();
    if (permission !== 'granted') {
      throw new Error(
        permission === 'denied'
          ? 'Notification permission was blocked by your browser. Enable it in site settings.'
          : 'Notification permission was not granted.'
      );
    }

    const { deviceLabel, platform } = detectDeviceInfo();
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();

    // If an older subscription used a different VAPID applicationServerKey, replace it cleanly
    if (subscription?.options?.applicationServerKey) {
      const existingKey = bytesToBase64Url(
        new Uint8Array(subscription.options.applicationServerKey)
      );
      if (existingKey !== rawKey) {
        await subscription.unsubscribe().catch(() => false);
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(rawKey) as BufferSource,
      });
    }

    const json = subscription.toJSON();
    const endpoint = subscription.endpoint;
    const p256dh = json.keys?.p256dh || '';
    const auth = json.keys?.auth || '';

    if (!p256dh || !auth) {
      throw new Error('Browser did not return Web Push encryption keys.');
    }

    if (isSupabaseConfigured && supabase) {
      const { error: tableErr } = await supabase.from('push_subscriptions').upsert(
        {
          user_id: userId,
          endpoint,
          p256dh,
          auth,
          user_agent: navigator.userAgent.slice(0, 300),
          device_label: deviceLabel,
          platform,
          is_active: true,
          last_used_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,endpoint' }
      );
      if (tableErr) {
        throw new Error(`Unable to register push subscription: ${tableErr.message}`);
      }
    } else {
      const localRecord: PushSubscriptionRecord = {
        id: `push-${Date.now()}`,
        userId,
        endpoint,
        deviceLabel,
        platform,
        isActive: true,
        lastUsedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      const existing = readLocalSubs(userId).filter((s) => s.endpoint !== endpoint);
      writeLocalSubs(userId, [localRecord, ...existing]);
    }

    return { mode: 'web-push', endpoint, deviceLabel };
  },

  async unsubscribeDevice(userId: string, subscriptionId?: string): Promise<void> {
    const activeBrowserSub = await getActiveBrowserPushSubscription();
    const endpointToRemove = activeBrowserSub?.endpoint;

    if (!subscriptionId && activeBrowserSub) {
      await activeBrowserSub.unsubscribe().catch(() => false);
    }

    if (isSupabaseConfigured && supabase) {
      if (subscriptionId) {
        await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', userId)
          .eq('id', subscriptionId);
      } else if (endpointToRemove) {
        await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', userId)
          .eq('endpoint', endpointToRemove);
      }
    }

    const remaining = readLocalSubs(userId).filter((s) =>
      subscriptionId ? s.id !== subscriptionId : s.endpoint !== endpointToRemove
    );
    writeLocalSubs(userId, remaining);
  },

  async sendTestNotification(sampleMeeting?: Meeting): Promise<{
    channel: 'remote-web-push';
    message: string;
  }> {
    if (!isPushSupported()) {
      throw new Error('Web Push notifications are not supported in this browser.');
    }
    if (window.Notification.permission !== 'granted') {
      throw new Error('Please allow notifications first before testing delivery.');
    }

    const rawKey = getRawVapidPublicKey();
    const keyValidation = await validateVapidPublicKey(rawKey);
    if (!keyValidation.valid) {
      throw new Error(
        keyValidation.reason ||
          'VITE_VAPID_PUBLIC_KEY is not configured or invalid. Real Web Push requires valid VAPID keys.'
      );
    }

    if (!isSupabaseConfigured || !supabase) {
      throw new Error(
        'Connect Supabase (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) to dispatch authenticated Web Push notifications.'
      );
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (!session?.access_token) {
      throw new Error('Your session has expired. Sign in again before sending a test push.');
    }

    const res = await fetch('/api/push/test', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        meetingId: sampleMeeting?.id,
        meetingTitle: sampleMeeting?.title,
        clientCompany: sampleMeeting?.clientCompany,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error(
        'Cloudflare Worker push relay (/api/push/test) is only available on your deployed Cloudflare Worker URL, not in local Vite preview.'
      );
    }

    const data = (await res.json()) as {
      ok?: boolean;
      sent?: number;
      error?: string;
    };

    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Web Push test failed (HTTP ${res.status}).`);
    }

    return {
      channel: 'remote-web-push',
      message: `Encrypted Web Push dispatched to ${data.sent ?? 1} registered device(s) via Cloudflare Worker.`,
    };
  },

  async syncMeetingNotifications(
    meeting: Meeting,
    defaultIntervals: readonly number[],
    timeZone: string
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) return;

    const desired = buildScheduledNotificationsForMeeting(meeting, defaultIntervals, timeZone);

    const { data: existingData, error: fetchError } = await supabase
      .from('scheduled_notifications')
      .select('id, meeting_id, interval_minutes, scheduled_for, status')
      .eq('user_id', meeting.userId)
      .eq('meeting_id', meeting.id);

    if (fetchError) {
      return;
    }

    const existingRows: ExistingScheduledNotificationRow[] = (existingData ?? []).map((row) => ({
      id: String(row.id),
      meetingId: String(row.meeting_id),
      intervalMinutes: Number(row.interval_minutes),
      scheduledFor: String(row.scheduled_for),
      status: row.status as ExistingScheduledNotificationRow['status'],
    }));

    const plan = reconcileScheduledNotifications(existingRows, desired);

    if (plan.toCancelIds.length > 0) {
      await supabase
        .from('scheduled_notifications')
        .update({ status: 'cancelled' })
        .in('id', plan.toCancelIds)
        .eq('user_id', meeting.userId);
    }

    if (plan.toUpsert.length > 0) {
      const upsertRows = plan.toUpsert.map((item) => ({
        user_id: item.userId,
        meeting_id: item.meetingId,
        interval_minutes: item.intervalMinutes,
        scheduled_for: item.scheduledFor,
        status: 'pending',
        attempts: 0,
        last_error: null,
      }));
      await supabase
        .from('scheduled_notifications')
        .upsert(upsertRows, { onConflict: 'meeting_id,interval_minutes' });
    }
  },

  async syncAllUpcomingMeetings(
    meetings: Meeting[],
    defaultIntervals: readonly number[],
    timeZone: string
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) return;
    await Promise.all(
      meetings
        .filter((m) => m.status === 'Scheduled')
        .map((m) => this.syncMeetingNotifications(m, defaultIntervals, timeZone))
    );
  },
};

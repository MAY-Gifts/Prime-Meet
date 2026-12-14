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
  PUSH_SUBSCRIPTION_SELECT_ALL,
  PUSH_SUBSCRIPTION_SELECT_LEGACY_COMPAT,
  buildPushSubscriptionDbPayload,
  inferDeviceLabelFromEndpoint,
  isMissingColumnSchemaError,
  resolvePushSubscriptionFromRow,
  serializePushSubscription,
  validatePushSubscriptionPayload,
  type PushSubscriptionDbRow,
  type PushSubscriptionLike,
  type SerializedPushSubscription,
} from '../utils/pushSubscriptionUtils';
import {
  bytesToBase64Url,
  validateVapidPublicKey,
  validateVapidPublicKeyFormatSync,
} from '../utils/vapidValidation';

const PREFS_STORAGE_PREFIX = 'primemeet_push_prefs_';
const SUBS_STORAGE_PREFIX = 'primemeet_push_subs_';
const DEVICE_LABELS_KEY = 'primemeet_push_device_labels';

// Avoid repeated 404 network calls during a session if optional companion tables haven't been migrated yet
const unavailableOptionalTables = new Set<string>();
// Tracks if the consolidated migration adding `platform` has not yet been applied in SQL Editor
let platformColumnUnavailable = false;

function isTableMissingError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

function isOnConflictMismatchError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42P10' ||
    msg.includes('no unique or exclusion constraint matching the on conflict')
  );
}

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
  cronSecretConfigured: boolean;
  cronSchedule: string | null;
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
        cronSecretConfigured: false,
        cronSchedule: null,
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
      cronSecretConfigured: Boolean(data.cronSecretConfigured),
      cronSchedule: typeof data.cronSchedule === 'string' ? data.cronSchedule : null,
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
      cronSecretConfigured: false,
      cronSchedule: null,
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

function saveLocalDeviceLabel(endpoint: string, label: string, platform: string): void {
  try {
    const raw = localStorage.getItem(DEVICE_LABELS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, { deviceLabel: string; platform: string }>) : {};
    map[endpoint] = { deviceLabel: label, platform };
    localStorage.setItem(DEVICE_LABELS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

function getLocalDeviceLabel(endpoint: string): { deviceLabel: string; platform: string } | null {
  try {
    const raw = localStorage.getItem(DEVICE_LABELS_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, { deviceLabel: string; platform: string }>;
    return map[endpoint] || null;
  } catch {
    return null;
  }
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

async function getAuthenticatedSupabaseUserId(): Promise<string> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase client is not configured.');
  }
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user?.id) {
    throw new Error('You must be signed in with an active Supabase session to manage push subscriptions.');
  }

  return user.id;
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

function getPushSelectColumns(): string {
  return platformColumnUnavailable
    ? PUSH_SUBSCRIPTION_SELECT_LEGACY_COMPAT
    : PUSH_SUBSCRIPTION_SELECT_ALL;
}

function mapRowToRecord(
  row: PushSubscriptionDbRow,
  currentBrowserEndpoint?: string | null
): PushSubscriptionRecord {
  const isCurrentDevice = Boolean(currentBrowserEndpoint && row.endpoint === currentBrowserEndpoint);
  const localLabel = getLocalDeviceLabel(row.endpoint);
  const inferred = inferDeviceLabelFromEndpoint(row.endpoint);
  const currentInfo = isCurrentDevice ? detectDeviceInfo() : null;
  const resolvedSub = resolvePushSubscriptionFromRow(row);

  return {
    id: String(row.id),
    userId: String(row.user_id),
    endpoint: String(row.endpoint),
    subscription: resolvedSub,
    deviceLabel:
      (row.device_label || '').trim() ||
      currentInfo?.deviceLabel ||
      localLabel?.deviceLabel ||
      inferred.deviceLabel,
    platform:
      (row.platform || '').trim() ||
      currentInfo?.platform ||
      localLabel?.platform ||
      inferred.platform,
    isCurrentDevice,
    isActive: row.is_active ?? true,
    lastUsedAt: row.last_used_at ? String(row.last_used_at) : row.updated_at ? String(row.updated_at) : null,
    createdAt: String(row.created_at),
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export const pushNotificationService = {
  async getPreferences(userId: string): Promise<NotificationPreferences> {
    if (
      isSupabaseConfigured &&
      supabase &&
      !unavailableOptionalTables.has('notification_preferences')
    ) {
      const { data, error } = await supabase
        .from('notification_preferences')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error) {
        if (isTableMissingError(error)) {
          unavailableOptionalTables.add('notification_preferences');
        }
        return readLocalPrefs(userId);
      }
      if (!data) {
        return readLocalPrefs(userId);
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

    if (
      isSupabaseConfigured &&
      supabase &&
      !unavailableOptionalTables.has('notification_preferences')
    ) {
      const authUserId = await getAuthenticatedSupabaseUserId();
      const { error } = await supabase.from('notification_preferences').upsert({
        user_id: authUserId,
        push_enabled: normalized.pushEnabled,
        email_enabled: normalized.emailEnabled,
        reminder_intervals: normalized.reminderIntervals,
        quiet_hours_enabled: normalized.quietHoursEnabled,
        quiet_hours_start: normalized.quietHoursStart,
        quiet_hours_end: normalized.quietHoursEnd,
      });

      if (error) {
        if (isTableMissingError(error)) {
          unavailableOptionalTables.add('notification_preferences');
        } else {
          throw new Error(`Unable to save notification preferences: ${error.message}`);
        }
      }
    }

    return normalized;
  },

  async listSubscriptions(userId: string): Promise<PushSubscriptionRecord[]> {
    const activeBrowserSub = await getActiveBrowserPushSubscription();
    const currentEndpoint = activeBrowserSub?.endpoint ?? null;

    if (isSupabaseConfigured && supabase) {
      const authUserId = await getAuthenticatedSupabaseUserId();
      const primaryRes = await supabase
        .from('push_subscriptions')
        .select(getPushSelectColumns())
        .eq('user_id', authUserId)
        .eq('is_active', true)
        .order('created_at', { ascending: false })
        .returns<PushSubscriptionDbRow[]>();

      let rows: PushSubscriptionDbRow[] | null = primaryRes.data;
      let queryError = primaryRes.error;

      if (queryError && isMissingColumnSchemaError(queryError, 'platform')) {
        platformColumnUnavailable = true;
        const fallbackRes = await supabase
          .from('push_subscriptions')
          .select(PUSH_SUBSCRIPTION_SELECT_LEGACY_COMPAT)
          .eq('user_id', authUserId)
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .returns<PushSubscriptionDbRow[]>();
        rows = fallbackRes.data;
        queryError = fallbackRes.error;
      }

      if (queryError) {
        throw new Error(`Unable to load push subscriptions: ${queryError.message}`);
      }

      const validRecords: PushSubscriptionRecord[] = [];
      const invalidIds: string[] = [];

      for (const row of rows ?? []) {
        const subPayload = resolvePushSubscriptionFromRow(row);
        const validation = validatePushSubscriptionPayload(subPayload);

        if (!validation.valid) {
          invalidIds.push(row.id);
          continue;
        }

        validRecords.push(mapRowToRecord(row, currentEndpoint));
      }

      // Prune expired or malformed rows automatically for this user
      if (invalidIds.length > 0) {
        await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', authUserId)
          .in('id', invalidIds);
      }

      return validRecords;
    }

    return readLocalSubs(userId).filter((s) => s.isActive);
  },

  async listDeliveryLogs(userId: string): Promise<NotificationDeliveryLog[]> {
    if (
      !isSupabaseConfigured ||
      !supabase ||
      unavailableOptionalTables.has('notification_delivery_logs')
    ) {
      return [];
    }
    const { data, error } = await supabase
      .from('notification_delivery_logs')
      .select('id, meeting_id, status, http_status, error_message, delivered_at')
      .eq('user_id', userId)
      .order('delivered_at', { ascending: false })
      .limit(10);

    if (error) {
      if (isTableMissingError(error)) {
        unavailableOptionalTables.add('notification_delivery_logs');
      }
      return [];
    }

    if (!data) return [];
    return data.map((row) => ({
      id: String(row.id),
      meetingId: (row.meeting_id as string | null) ?? null,
      status: row.status as NotificationDeliveryLog['status'],
      httpStatus: row.http_status !== null ? Number(row.http_status) : null,
      errorMessage: (row.error_message as string | null) ?? null,
      deliveredAt: String(row.delivered_at),
    }));
  },

  /**
   * Validates and upserts a complete browser PushSubscription into
   * public.push_subscriptions using the live authenticated Supabase user ID,
   * endpoint-based conflict handling, and complete relational + JSONB columns.
   */
  async upsertPushSubscription(
    subscriptionInput: PushSubscriptionLike,
    metadata?: { deviceLabel?: string; platform?: string }
  ): Promise<PushSubscriptionRecord> {
    const serialized = serializePushSubscription(subscriptionInput);
    const validation = validatePushSubscriptionPayload(serialized);

    if (!validation.valid) {
      throw new Error(validation.reason || 'Push subscription is invalid or expired.');
    }

    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase must be configured to persist push subscriptions.');
    }

    const authUserId = await getAuthenticatedSupabaseUserId();
    const detected = typeof navigator !== 'undefined' ? detectDeviceInfo() : null;
    const fullPayload = buildPushSubscriptionDbPayload({
      userId: authUserId,
      subscription: serialized,
      deviceLabel: metadata?.deviceLabel ?? detected?.deviceLabel,
      platform: metadata?.platform ?? detected?.platform,
      isActive: true,
      lastUsedAt: new Date().toISOString(),
    });

    const executeUpsert = async (includePlatform: boolean) => {
      const writePayload: Record<string, unknown> = includePlatform
        ? fullPayload
        : (() => {
            const { platform: _ignored, ...rest } = fullPayload;
            return rest;
          })();
      const selectCols = includePlatform
        ? PUSH_SUBSCRIPTION_SELECT_ALL
        : PUSH_SUBSCRIPTION_SELECT_LEGACY_COMPAT;

      let res = await supabase!
        .from('push_subscriptions')
        .upsert(writePayload, { onConflict: 'endpoint' })
        .select(selectCols)
        .single();

      if (res.error && isOnConflictMismatchError(res.error)) {
        res = await supabase!
          .from('push_subscriptions')
          .upsert(writePayload, { onConflict: 'user_id,endpoint' })
          .select(selectCols)
          .single();
      }

      if (res.error && isOnConflictMismatchError(res.error)) {
        const existing = await supabase!
          .from('push_subscriptions')
          .select('id')
          .eq('user_id', authUserId)
          .eq('endpoint', serialized.endpoint)
          .maybeSingle();

        if (existing.error) return { data: null, error: existing.error };

        if (existing.data?.id) {
          const { user_id: _uid, endpoint: _ep, ...updateFields } = writePayload;
          res = await supabase!
            .from('push_subscriptions')
            .update(updateFields)
            .eq('id', existing.data.id)
            .eq('user_id', authUserId)
            .select(selectCols)
            .single();
        } else {
          res = await supabase!
            .from('push_subscriptions')
            .insert(writePayload)
            .select(selectCols)
            .single();
        }
      }

      return res;
    };

    let result = await executeUpsert(!platformColumnUnavailable);

    if (result.error && isMissingColumnSchemaError(result.error, 'platform')) {
      platformColumnUnavailable = true;
      result = await executeUpsert(false);
    }

    if (result.error || !result.data) {
      throw new Error(
        `Unable to register push subscription: ${result.error?.message || 'Database returned empty record.'}`
      );
    }

    return mapRowToRecord(result.data as unknown as PushSubscriptionDbRow, serialized.endpoint);
  },

  async subscribeCurrentDevice(_userId?: string): Promise<{
    mode: 'web-push';
    endpoint: string;
    deviceLabel: string;
    record: PushSubscriptionRecord;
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

    const authUserId = isSupabaseConfigured && supabase
      ? await getAuthenticatedSupabaseUserId()
      : (_userId || 'local-user');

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

    // Replace existing browser subscription if expired, invalid, or bound to a different VAPID key
    if (subscription) {
      const existingSerialized = serializePushSubscription(subscription);
      const existingValid = validatePushSubscriptionPayload(existingSerialized);
      let keyMismatch = false;

      if (subscription.options?.applicationServerKey) {
        const existingKey = bytesToBase64Url(
          new Uint8Array(subscription.options.applicationServerKey)
        );
        keyMismatch = existingKey !== rawKey;
      }

      if (!existingValid.valid || keyMismatch) {
        await subscription.unsubscribe().catch(() => false);
        if (isSupabaseConfigured && supabase && existingSerialized.endpoint) {
          await supabase
            .from('push_subscriptions')
            .delete()
            .eq('user_id', authUserId)
            .eq('endpoint', existingSerialized.endpoint);
        }
        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(rawKey) as BufferSource,
      });
    }

    let serialized = serializePushSubscription(subscription);
    const check = validatePushSubscriptionPayload(serialized);
    if (!check.valid) {
      await subscription.unsubscribe().catch(() => false);
      throw new Error(check.reason || 'Browser returned an invalid or expired Web Push subscription.');
    }

    saveLocalDeviceLabel(serialized.endpoint, deviceLabel, platform);

    if (isSupabaseConfigured && supabase) {
      let savedRecord: PushSubscriptionRecord;
      try {
        savedRecord = await this.upsertPushSubscription(serialized, { deviceLabel, platform });
      } catch (err) {
        // If another user previously claimed this exact browser endpoint on a shared profile,
        // rotate the PushManager subscription and retry once for the current authenticated user.
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('row-level security') || msg.includes('42501')) {
          await subscription.unsubscribe().catch(() => false);
          subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(rawKey) as BufferSource,
          });
          serialized = serializePushSubscription(subscription);
          saveLocalDeviceLabel(serialized.endpoint, deviceLabel, platform);
          savedRecord = await this.upsertPushSubscription(serialized, { deviceLabel, platform });
        } else {
          throw err;
        }
      }

      return {
        mode: 'web-push',
        endpoint: savedRecord.endpoint,
        deviceLabel,
        record: savedRecord,
      };
    }

    const localRecord: PushSubscriptionRecord = {
      id: `push-${Date.now()}`,
      userId: authUserId,
      endpoint: serialized.endpoint,
      subscription: serialized,
      deviceLabel,
      platform,
      isCurrentDevice: true,
      isActive: true,
      lastUsedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    };
    const existing = readLocalSubs(authUserId).filter((s) => s.endpoint !== serialized.endpoint);
    writeLocalSubs(authUserId, [localRecord, ...existing]);

    return {
      mode: 'web-push',
      endpoint: serialized.endpoint,
      deviceLabel,
      record: localRecord,
    };
  },

  async deactivateDevice(userId: string, subscriptionId?: string, endpointHint?: string): Promise<void> {
    const activeBrowserSub = await getActiveBrowserPushSubscription();
    const browserEndpoint = activeBrowserSub?.endpoint || null;
    const targetEndpoint = endpointHint || (!subscriptionId ? browserEndpoint : null);

    if (
      activeBrowserSub &&
      (!subscriptionId || (targetEndpoint && targetEndpoint === browserEndpoint))
    ) {
      await activeBrowserSub.unsubscribe().catch(() => false);
    }

    if (isSupabaseConfigured && supabase) {
      const authUserId = await getAuthenticatedSupabaseUserId();
      if (subscriptionId) {
        const { error } = await supabase
          .from('push_subscriptions')
          .update({ is_active: false })
          .eq('user_id', authUserId)
          .eq('id', subscriptionId);
        if (error) {
          throw new Error(`Unable to deactivate push subscription: ${error.message}`);
        }
      } else if (targetEndpoint) {
        const { error } = await supabase
          .from('push_subscriptions')
          .update({ is_active: false })
          .eq('user_id', authUserId)
          .eq('endpoint', targetEndpoint);
        if (error) {
          throw new Error(`Unable to deactivate push subscription: ${error.message}`);
        }
      }
    }

    const updated = readLocalSubs(userId).map((s) =>
      (subscriptionId ? s.id === subscriptionId : s.endpoint === targetEndpoint)
        ? { ...s, isActive: false }
        : s
    );
    writeLocalSubs(userId, updated);
  },

  async unsubscribeDevice(userId: string, subscriptionId?: string, endpointHint?: string): Promise<void> {
    const activeBrowserSub = await getActiveBrowserPushSubscription();
    const browserEndpoint = activeBrowserSub?.endpoint || null;
    const targetEndpoint = endpointHint || (!subscriptionId ? browserEndpoint : null);

    // Unsubscribe the browser PushManager whenever removing the current device's subscription
    if (
      activeBrowserSub &&
      (!subscriptionId || (targetEndpoint && targetEndpoint === browserEndpoint))
    ) {
      await activeBrowserSub.unsubscribe().catch(() => false);
    }

    if (isSupabaseConfigured && supabase) {
      const authUserId = await getAuthenticatedSupabaseUserId();
      if (subscriptionId) {
        const { error } = await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', authUserId)
          .eq('id', subscriptionId);
        if (error) {
          throw new Error(`Unable to remove push subscription: ${error.message}`);
        }
      } else if (targetEndpoint) {
        const { error } = await supabase
          .from('push_subscriptions')
          .delete()
          .eq('user_id', authUserId)
          .eq('endpoint', targetEndpoint);
        if (error) {
          throw new Error(`Unable to remove push subscription: ${error.message}`);
        }
      }
    }

    const remaining = readLocalSubs(userId).filter((s) =>
      subscriptionId ? s.id !== subscriptionId : s.endpoint !== targetEndpoint
    );
    writeLocalSubs(userId, remaining);
  },

  /**
   * Unsubscribes the browser and deactivates all stored push subscriptions for
   * the authenticated user when notifications are disabled, preserving history.
   */
  async disablePushNotifications(userId: string): Promise<void> {
    const activeBrowserSub = await getActiveBrowserPushSubscription();
    if (activeBrowserSub) {
      await activeBrowserSub.unsubscribe().catch(() => false);
    }

    if (isSupabaseConfigured && supabase) {
      const authUserId = await getAuthenticatedSupabaseUserId();
      const { error } = await supabase
        .from('push_subscriptions')
        .update({ is_active: false })
        .eq('user_id', authUserId);

      if (error) {
        throw new Error(`Unable to deactivate push subscriptions: ${error.message}`);
      }
    }

    const deactivated = readLocalSubs(userId).map((s) => ({ ...s, isActive: false }));
    writeLocalSubs(userId, deactivated);
  },

  /**
   * Permanently removes deactivated or expired subscriptions for the current user.
   */
  async cleanupInactiveSubscriptions(userId: string): Promise<number> {
    if (isSupabaseConfigured && supabase) {
      const authUserId = await getAuthenticatedSupabaseUserId();
      const { data, error } = await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', authUserId)
        .eq('is_active', false)
        .select('id');

      if (error) {
        throw new Error(`Unable to clean up inactive subscriptions: ${error.message}`);
      }
      return data?.length ?? 0;
    }

    const current = readLocalSubs(userId);
    const activeOnly = current.filter((s) => s.isActive);
    writeLocalSubs(userId, activeOnly);
    return current.length - activeOnly.length;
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
    if (
      !isSupabaseConfigured ||
      !supabase ||
      unavailableOptionalTables.has('scheduled_notifications')
    ) {
      return;
    }

    const desired = buildScheduledNotificationsForMeeting(meeting, defaultIntervals, timeZone);

    const { data: existingData, error: fetchError } = await supabase
      .from('scheduled_notifications')
      .select('id, meeting_id, interval_minutes, scheduled_for, status')
      .eq('user_id', meeting.userId)
      .eq('meeting_id', meeting.id);

    if (fetchError) {
      if (isTableMissingError(fetchError)) {
        unavailableOptionalTables.add('scheduled_notifications');
      }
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
        sent_at: null,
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
    if (
      !isSupabaseConfigured ||
      !supabase ||
      unavailableOptionalTables.has('scheduled_notifications')
    ) {
      return;
    }
    await Promise.all(
      meetings
        .filter((m) => m.status === 'Scheduled')
        .map((m) => this.syncMeetingNotifications(m, defaultIntervals, timeZone))
    );
  },
};

import { base64UrlToBytes } from './vapidValidation';

export interface SerializedPushSubscription {
  endpoint: string;
  expirationTime: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export interface PushSubscriptionValidationResult {
  valid: boolean;
  expired: boolean;
  reason?: string;
}

export interface PushSubscriptionLike {
  endpoint?: string | null;
  expirationTime?: number | null;
  keys?: {
    p256dh?: string | null;
    auth?: string | null;
  } | null;
  toJSON?: () => {
    endpoint?: string;
    expirationTime?: number | null;
    keys?: Record<string, string>;
  };
}

export function serializePushSubscription(
  input: PushSubscriptionLike
): SerializedPushSubscription {
  const json = typeof input.toJSON === 'function' ? input.toJSON() : input;
  const endpoint = String(json?.endpoint ?? input.endpoint ?? '').trim();
  const rawExp = json?.expirationTime ?? input.expirationTime ?? null;
  const expirationTime =
    typeof rawExp === 'number' && Number.isFinite(rawExp) ? rawExp : null;

  const p256dh = String(json?.keys?.p256dh ?? input.keys?.p256dh ?? '').trim();
  const auth = String(json?.keys?.auth ?? input.keys?.auth ?? '').trim();

  return {
    endpoint,
    expirationTime,
    keys: {
      p256dh,
      auth,
    },
  };
}

export function validatePushSubscriptionPayload(
  sub: SerializedPushSubscription | null | undefined,
  nowMs: number = Date.now()
): PushSubscriptionValidationResult {
  if (!sub || typeof sub !== 'object') {
    return { valid: false, expired: false, reason: 'Push subscription payload is missing.' };
  }

  const endpoint = typeof sub.endpoint === 'string' ? sub.endpoint.trim() : '';
  if (!endpoint) {
    return { valid: false, expired: false, reason: 'Push subscription endpoint is missing.' };
  }

  try {
    const parsed = new URL(endpoint);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return {
        valid: false,
        expired: false,
        reason: 'Push subscription endpoint must use a valid HTTPS URL.',
      };
    }
  } catch {
    return {
      valid: false,
      expired: false,
      reason: 'Push subscription endpoint is not a valid URL.',
    };
  }

  if (
    sub.expirationTime !== null &&
    sub.expirationTime !== undefined &&
    (!Number.isFinite(sub.expirationTime) || sub.expirationTime <= nowMs)
  ) {
    return {
      valid: false,
      expired: true,
      reason: 'Push subscription has expired.',
    };
  }

  const p256dh = sub.keys?.p256dh?.trim() || '';
  const auth = sub.keys?.auth?.trim() || '';

  const p256dhBytes = base64UrlToBytes(p256dh);
  if (!p256dhBytes || p256dhBytes.length !== 65 || p256dhBytes[0] !== 0x04) {
    return {
      valid: false,
      expired: false,
      reason: 'Push subscription is missing a valid uncompressed P-256 p256dh key.',
    };
  }

  const authBytes = base64UrlToBytes(auth);
  if (!authBytes || authBytes.length < 16) {
    return {
      valid: false,
      expired: false,
      reason: 'Push subscription is missing a valid 16-byte auth secret.',
    };
  }

  return { valid: true, expired: false };
}

export function inferDeviceLabelFromEndpoint(endpoint: string): {
  deviceLabel: string;
  platform: string;
} {
  try {
    const host = new URL(endpoint).hostname.toLowerCase();
    if (host.includes('fcm.googleapis.com') || host.includes('android.googleapis.com')) {
      return { deviceLabel: 'Chrome / Edge Push Device', platform: 'fcm' };
    }
    if (host.includes('push.apple.com')) {
      return { deviceLabel: 'Apple Safari Push Device', platform: 'apns' };
    }
    if (host.includes('mozilla.com')) {
      return { deviceLabel: 'Firefox Push Device', platform: 'mozilla' };
    }
    if (host.includes('notify.windows.com')) {
      return { deviceLabel: 'Windows Push Device', platform: 'wns' };
    }
    return { deviceLabel: `Push Device (${host})`, platform: 'web' };
  } catch {
    return { deviceLabel: 'Web Push Device', platform: 'web' };
  }
}

export const PUSH_SUBSCRIPTION_SELECT_ALL =
  'id, user_id, endpoint, subscription, p256dh, auth, device_label, platform, is_active, last_used_at, created_at, updated_at';

export const PUSH_SUBSCRIPTION_SELECT_LEGACY_COMPAT =
  'id, user_id, endpoint, subscription, p256dh, auth, device_label, is_active, last_used_at, created_at, updated_at';

export interface PushSubscriptionDbRow {
  id: string;
  user_id: string;
  endpoint: string;
  subscription?: SerializedPushSubscription | null;
  p256dh?: string | null;
  auth?: string | null;
  device_label?: string | null;
  platform?: string | null;
  is_active?: boolean | null;
  last_used_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface PushSubscriptionDbWritePayload {
  user_id: string;
  endpoint: string;
  subscription: SerializedPushSubscription;
  p256dh: string;
  auth: string;
  device_label: string;
  platform: string;
  is_active: boolean;
  last_used_at: string;
}

export function resolvePushSubscriptionFromRow(
  row: Pick<PushSubscriptionDbRow, 'endpoint' | 'subscription' | 'p256dh' | 'auth'>
): SerializedPushSubscription {
  const rawSub = row.subscription;
  const endpoint = String(rawSub?.endpoint || row.endpoint || '').trim();
  const expirationTime =
    typeof rawSub?.expirationTime === 'number' && Number.isFinite(rawSub.expirationTime)
      ? rawSub.expirationTime
      : null;
  const p256dh = String(rawSub?.keys?.p256dh || row.p256dh || '').trim();
  const auth = String(rawSub?.keys?.auth || row.auth || '').trim();

  return serializePushSubscription({
    endpoint,
    expirationTime,
    keys: {
      p256dh,
      auth,
    },
  });
}

export function buildPushSubscriptionDbPayload(params: {
  userId: string;
  subscription: SerializedPushSubscription;
  deviceLabel?: string | null;
  platform?: string | null;
  isActive?: boolean;
  lastUsedAt?: string;
}): PushSubscriptionDbWritePayload {
  const inferred = inferDeviceLabelFromEndpoint(params.subscription.endpoint);
  const deviceLabel = (params.deviceLabel || '').trim() || inferred.deviceLabel;
  const platform = (params.platform || '').trim().toLowerCase() || inferred.platform;

  return {
    user_id: params.userId,
    endpoint: params.subscription.endpoint,
    subscription: params.subscription,
    p256dh: params.subscription.keys.p256dh,
    auth: params.subscription.keys.auth,
    device_label: deviceLabel,
    platform,
    is_active: params.isActive ?? true,
    last_used_at: params.lastUsedAt ?? new Date().toISOString(),
  };
}

export function isMissingColumnSchemaError(
  error: { code?: string; message?: string } | null | undefined,
  columnName?: string
): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  const isMissingCol =
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the');
  if (!isMissingCol) return false;
  if (!columnName) return true;
  return msg.includes(columnName.toLowerCase());
}


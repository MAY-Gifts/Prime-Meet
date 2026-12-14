import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildPushSubscriptionDbPayload,
  inferDeviceLabelFromEndpoint,
  isMissingColumnSchemaError,
  resolvePushSubscriptionFromRow,
  serializePushSubscription,
  validatePushSubscriptionPayload,
} from './pushSubscriptionUtils';

function makeValidSub(overrides?: Partial<{ endpoint: string; expirationTime: number | null; p256dh: string; auth: string }>) {
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const b64 = (v: string) =>
    Buffer.from(v.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (v.length % 4)) % 4), 'base64');
  const p256dh = Buffer.concat([Buffer.from([0x04]), b64(jwk.x), b64(jwk.y)]).toString('base64url');
  const auth = crypto.randomBytes(16).toString('base64url');

  return serializePushSubscription({
    endpoint: overrides?.endpoint ?? 'https://fcm.googleapis.com/fcm/send/abc123',
    expirationTime: overrides?.expirationTime ?? null,
    keys: {
      p256dh: overrides?.p256dh ?? p256dh,
      auth: overrides?.auth ?? auth,
    },
  });
}

test('serializePushSubscription extracts complete PushSubscription JSON via toJSON()', () => {
  const valid = makeValidSub();
  const wrapped = serializePushSubscription({
    toJSON: () => ({
      endpoint: valid.endpoint,
      expirationTime: 1893456000000,
      keys: {
        p256dh: valid.keys.p256dh,
        auth: valid.keys.auth,
      },
    }),
  });

  assert.equal(wrapped.endpoint, valid.endpoint);
  assert.equal(wrapped.expirationTime, 1893456000000);
  assert.equal(wrapped.keys.p256dh, valid.keys.p256dh);
  assert.equal(wrapped.keys.auth, valid.keys.auth);
});

test('validatePushSubscriptionPayload accepts valid live subscription and rejects expired or malformed ones', () => {
  const now = 1_765_000_000_000;
  const valid = makeValidSub({ expirationTime: now + 60_000 });
  assert.deepEqual(validatePushSubscriptionPayload(valid, now), {
    valid: true,
    expired: false,
  });

  const expired = makeValidSub({ expirationTime: now - 1000 });
  const expiredRes = validatePushSubscriptionPayload(expired, now);
  assert.equal(expiredRes.valid, false);
  assert.equal(expiredRes.expired, true);

  const httpEndpoint = makeValidSub({ endpoint: 'http://insecure.example.com/push' });
  assert.equal(validatePushSubscriptionPayload(httpEndpoint, now).valid, false);

  const missingKeys = makeValidSub({ p256dh: 'short', auth: '' });
  assert.equal(validatePushSubscriptionPayload(missingKeys, now).valid, false);
});

test('inferDeviceLabelFromEndpoint classifies major push providers cleanly', () => {
  assert.equal(
    inferDeviceLabelFromEndpoint('https://fcm.googleapis.com/fcm/send/xyz').platform,
    'fcm'
  );
  assert.equal(
    inferDeviceLabelFromEndpoint('https://web.push.apple.com/QABCD').platform,
    'apns'
  );
  assert.equal(
    inferDeviceLabelFromEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc').platform,
    'mozilla'
  );
});

test('buildPushSubscriptionDbPayload and resolvePushSubscriptionFromRow reconcile JSONB and relational columns', () => {
  const valid = makeValidSub();
  const payload = buildPushSubscriptionDbPayload({
    userId: 'user-123',
    subscription: valid,
    deviceLabel: 'Chrome on Windows',
    platform: 'windows',
    lastUsedAt: '2026-12-14T11:00:00.000Z',
  });

  assert.equal(payload.user_id, 'user-123');
  assert.equal(payload.endpoint, valid.endpoint);
  assert.equal(payload.p256dh, valid.keys.p256dh);
  assert.equal(payload.auth, valid.keys.auth);
  assert.equal(payload.device_label, 'Chrome on Windows');
  assert.equal(payload.platform, 'windows');
  assert.equal(payload.is_active, true);
  assert.equal(payload.last_used_at, '2026-12-14T11:00:00.000Z');
  assert.deepEqual(payload.subscription, valid);

  // Resolves keys even when JSONB subscription is missing (relational fallback)
  const resolvedFromCols = resolvePushSubscriptionFromRow({
    endpoint: valid.endpoint,
    subscription: null,
    p256dh: valid.keys.p256dh,
    auth: valid.keys.auth,
  });
  assert.equal(resolvedFromCols.keys.p256dh, valid.keys.p256dh);
  assert.equal(resolvedFromCols.keys.auth, valid.keys.auth);

  // Detects missing column schema errors accurately
  assert.equal(
    isMissingColumnSchemaError(
      { code: '42703', message: 'column push_subscriptions.platform does not exist' },
      'platform'
    ),
    true
  );
  assert.equal(
    isMissingColumnSchemaError(
      { code: 'PGRST204', message: "Could not find the 'platform' column of 'push_subscriptions' in the schema cache" },
      'platform'
    ),
    true
  );
});

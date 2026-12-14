import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { base64UrlToBytes } from '../src/utils/vapidValidation';
import { createVapidAuthHeader, encryptWebPushPayload } from './webpush';

function makeP256Pair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pubJwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const privJwk = privateKey.export({ format: 'jwk' }) as { d: string };
  const b64 = (v: string) =>
    Buffer.from(v.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (v.length % 4)) % 4), 'base64');
  return {
    publicKey: Buffer.concat([Buffer.from([0x04]), b64(pubJwk.x), b64(pubJwk.y)]).toString('base64url'),
    privateKey: b64(privJwk.d).toString('base64url'),
  };
}

test('createVapidAuthHeader generates valid verifiable ES256 VAPID JWT', async () => {
  const vapid = makeP256Pair();
  const endpoint = 'https://fcm.googleapis.com/fcm/send/example-token';
  const result = await createVapidAuthHeader(endpoint, {
    publicKey: vapid.publicKey,
    privateKey: vapid.privateKey,
    subject: 'mailto:support@koastatech.com',
  });

  assert.ok(result.authorization.startsWith('vapid t='));
  assert.ok(result.authorization.endsWith(`, k=${vapid.publicKey}`));

  const [headerB64, payloadB64, sigB64] = result.jwt.split('.');
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  assert.equal(header.alg, 'ES256');
  assert.equal(payload.aud, 'https://fcm.googleapis.com');
  assert.equal(payload.sub, 'mailto:support@koastatech.com');

  const rawPub = base64UrlToBytes(vapid.publicKey)!;
  const verifyKey = await crypto.subtle.importKey(
    'raw',
    rawPub as BufferSource,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  const sigBytes = base64UrlToBytes(sigB64)!;
  const verified = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    verifyKey,
    sigBytes as BufferSource,
    new TextEncoder().encode(`${headerB64}.${payloadB64}`)
  );
  assert.equal(verified, true);
});

test('encryptWebPushPayload builds valid aes128gcm record header and ciphertext', async () => {
  const subscriber = makeP256Pair();
  const auth = crypto.randomBytes(16).toString('base64url');

  const encrypted = await encryptWebPushPayload(
    {
      endpoint: 'https://fcm.googleapis.com/fcm/send/test',
      p256dh: subscriber.publicKey,
      auth,
    },
    new TextEncoder().encode(JSON.stringify({ title: 'PRIMEMEET', body: 'Reminder test' }))
  );

  // Header is 16-byte salt + 4-byte rs (4096) + 1-byte idlen (65) + 65-byte uncompressed key = 86 bytes
  assert.ok(encrypted.length > 86);
  const view = new DataView(encrypted.buffer, encrypted.byteOffset, encrypted.byteLength);
  assert.equal(view.getUint32(16, false), 4096);
  assert.equal(encrypted[20], 65);
  assert.equal(encrypted[21], 0x04);
});

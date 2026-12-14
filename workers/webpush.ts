// RFC 8291 (aes128gcm) + RFC 8292 (VAPID ES256) Web Push Sender for Cloudflare Workers
// Uses standard Web Crypto API (zero native Node dependencies).

import { base64UrlToBytes, bytesToBase64Url } from '../src/utils/vapidValidation';

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  expired: boolean;
  errorText?: string;
}

function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

async function importVapidPrivateKey(publicKeyB64: string, privateKeyB64: string): Promise<CryptoKey> {
  const pub = base64UrlToBytes(publicKeyB64);
  if (!pub || pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error('VAPID public key must be an uncompressed 65-byte P-256 point.');
  }
  const priv = base64UrlToBytes(privateKeyB64);
  if (!priv || priv.length !== 32) {
    throw new Error('VAPID private key must be a 32-byte P-256 scalar.');
  }

  const x = bytesToBase64Url(pub.slice(1, 33));
  const y = bytesToBase64Url(pub.slice(33, 65));

  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: bytesToBase64Url(priv),
      ext: false,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
}

export async function createVapidAuthHeader(
  endpoint: string,
  vapid: VapidConfig
): Promise<{ authorization: string; cryptoKeyHeader: string; jwt: string }> {
  const origin = new URL(endpoint).origin;
  const nowSec = Math.floor(Date.now() / 1000);

  const headerJson = JSON.stringify({ typ: 'JWT', alg: 'ES256' });
  const payloadJson = JSON.stringify({
    aud: origin,
    exp: nowSec + 12 * 3600,
    sub: vapid.subject.trim(),
  });

  const enc = new TextEncoder();
  const unsigned = `${bytesToBase64Url(enc.encode(headerJson))}.${bytesToBase64Url(enc.encode(payloadJson))}`;

  const signingKey = await importVapidPrivateKey(vapid.publicKey, vapid.privateKey);
  const signatureBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    enc.encode(unsigned)
  );

  const sigBytes = new Uint8Array(signatureBuffer);
  const jwt = `${unsigned}.${bytesToBase64Url(sigBytes)}`;

  return {
    jwt,
    authorization: `vapid t=${jwt}, k=${vapid.publicKey.trim()}`,
    cryptoKeyHeader: `p256ecdsa=${vapid.publicKey.trim()}`,
  };
}

async function hkdfExtractAndExpand(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const effectiveSalt = salt.length > 0 ? salt : new Uint8Array(32);
  const hmacSaltKey = await crypto.subtle.importKey(
    'raw',
    effectiveSalt as BufferSource,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const prkBuffer = await crypto.subtle.sign('HMAC', hmacSaltKey, ikm as BufferSource);
  const prkKey = await crypto.subtle.importKey(
    'raw',
    prkBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const t1 = await crypto.subtle.sign(
    'HMAC',
    prkKey,
    concatBytes(info, new Uint8Array([1])) as BufferSource
  );
  return new Uint8Array(t1).slice(0, length);
}

export async function encryptWebPushPayload(
  subscription: PushSubscriptionKeys,
  payloadBytes: Uint8Array
): Promise<Uint8Array> {
  const uaPublic = base64UrlToBytes(subscription.p256dh);
  const authSecret = base64UrlToBytes(subscription.auth);

  if (!uaPublic || uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh key format.');
  }
  if (!authSecret || authSecret.length < 16) {
    throw new Error('Invalid subscriber auth secret format.');
  }

  const subscriberKey = await crypto.subtle.importKey(
    'raw',
    uaPublic as BufferSource,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );

  const asPublicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', asKeyPair.publicKey));
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: subscriberKey },
    asKeyPair.privateKey,
    256
  );
  const sharedSecret = new Uint8Array(sharedBits);

  const enc = new TextEncoder();
  const keyInfo = concatBytes(enc.encode('WebPush: info\0'), uaPublic, asPublicRaw);
  const ikm = await hkdfExtractAndExpand(authSecret, sharedSecret, keyInfo, 32);

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdfExtractAndExpand(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdfExtractAndExpand(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    cek as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );
  const paddedPlaintext = concatBytes(payloadBytes, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce as BufferSource, tagLength: 128 },
      aesKey,
      paddedPlaintext as BufferSource
    )
  );

  const header = new Uint8Array(21 + asPublicRaw.length);
  header.set(salt, 0);
  const view = new DataView(header.buffer);
  view.setUint32(16, 4096, false);
  header[20] = asPublicRaw.length;
  header.set(asPublicRaw, 21);

  return concatBytes(header, ciphertext);
}

export async function sendWebPush(
  subscription: PushSubscriptionKeys,
  payload: unknown,
  vapid: VapidConfig,
  ttlSeconds = 86400
): Promise<WebPushSendResult> {
  const endpointUrl = new URL(subscription.endpoint);
  if (endpointUrl.protocol !== 'https:') {
    return {
      ok: false,
      status: 400,
      expired: true,
      errorText: 'Push endpoint must use HTTPS.',
    };
  }

  const payloadBytes = new TextEncoder().encode(JSON.stringify(payload));
  const encryptedBody = await encryptWebPushPayload(subscription, payloadBytes);
  const { authorization } = await createVapidAuthHeader(subscription.endpoint, vapid);

  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttlSeconds),
      Urgency: 'high',
    },
    body: encryptedBody as unknown as BodyInit,
  });

  if (response.ok) {
    return { ok: true, status: response.status, expired: false };
  }

  const errorText = await response.text().catch(() => '');
  return {
    ok: false,
    status: response.status,
    expired: response.status === 404 || response.status === 410,
    errorText: errorText.slice(0, 300) || `Push service responded with HTTP ${response.status}`,
  };
}

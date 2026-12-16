// RFC 8291 (aes128gcm) + RFC 8292 (VAPID ES256) Web Push Sender for Deno / Edge Runtime
// Uses standard Web Crypto API (zero native Node dependencies).

export interface PushSubscriptionKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string; // e.g. "mailto:support@koastatech.com" or "https://primemeet.app"
}

export interface WebPushSendResult {
  ok: boolean;
  status: number;
  expired: boolean;
  errorText?: string;
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const padding = '='.repeat((4 - (input.length % 4)) % 4);
  const base64 = (input + padding).replaceAll('-', '+').replaceAll('_', '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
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
  const pub = base64UrlToUint8Array(publicKeyB64);
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error('VAPID public key must be an uncompressed 65-byte P-256 point.');
  }
  const x = uint8ArrayToBase64Url(pub.slice(1, 33));
  const y = uint8ArrayToBase64Url(pub.slice(33, 65));

  return crypto.subtle.importKey(
    'jwk',
    {
      kty: 'EC',
      crv: 'P-256',
      x,
      y,
      d: privateKeyB64,
      ext: true,
    },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
}

async function createVapidAuthHeader(
  endpoint: string,
  vapid: VapidConfig
): Promise<{ authorization: string; cryptoKeyHeader: string }> {
  const origin = new URL(endpoint).origin;
  const nowSec = Math.floor(Date.now() / 1000);

  const headerJson = JSON.stringify({ typ: 'JWT', alg: 'ES256' });
  const payloadJson = JSON.stringify({
    aud: origin,
    exp: nowSec + 12 * 3600,
    sub: vapid.subject,
  });

  const enc = new TextEncoder();
  const unsigned = `${uint8ArrayToBase64Url(enc.encode(headerJson))}.${uint8ArrayToBase64Url(enc.encode(payloadJson))}`;

  const signingKey = await importVapidPrivateKey(vapid.publicKey, vapid.privateKey);
  const signatureBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    enc.encode(unsigned)
  );

  // Web Crypto returns raw IEEE P1363 (r || s, 64 bytes) in Deno/browsers
  const sigBytes = new Uint8Array(signatureBuffer);
  const jwt = `${unsigned}.${uint8ArrayToBase64Url(sigBytes)}`;

  return {
    authorization: `vapid t=${jwt}, k=${vapid.publicKey}`,
    cryptoKeyHeader: `p256ecdsa=${vapid.publicKey}`,
  };
}

async function hkdfExtractAndExpand(
  salt: Uint8Array,
  ikm: Uint8Array,
  info: Uint8Array,
  length: number
): Promise<Uint8Array> {
  const hmacSaltKey = await crypto.subtle.importKey(
    'raw',
    salt.length > 0 ? salt : new Uint8Array(32),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const prkBuffer = await crypto.subtle.sign('HMAC', hmacSaltKey, ikm);
  const prkKey = await crypto.subtle.importKey(
    'raw',
    prkBuffer,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const t1 = await crypto.subtle.sign('HMAC', prkKey, concatBytes(info, new Uint8Array([1])));
  return new Uint8Array(t1).slice(0, length);
}

async function encryptWebPushPayload(
  subscription: PushSubscriptionKeys,
  payloadBytes: Uint8Array
): Promise<Uint8Array> {
  const uaPublic = base64UrlToUint8Array(subscription.p256dh);
  const authSecret = base64UrlToUint8Array(subscription.auth);

  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscriber p256dh key format.');
  }

  const subscriberKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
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

  const aesKey = await crypto.subtle.importKey('raw', cek, { name: 'AES-GCM' }, false, ['encrypt']);
  const paddedPlaintext = concatBytes(payloadBytes, new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce, tagLength: 128 }, aesKey, paddedPlaintext)
  );

  // aes128gcm record header: salt (16) + rs (4 bytes big-endian 4096) + idlen (1 byte = 65) + keyid (65)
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
    body: encryptedBody,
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

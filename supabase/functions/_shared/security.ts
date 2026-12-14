// Shared security helpers for Supabase Edge Functions (Deno runtime)
// Uses identical AES-256-GCM envelope encryption and SSRF guards as client/unit tests.

export interface EnvelopeEncryptedSecret {
  keyVersion: number;
  wrappedDek: string;
  dekIv: string;
  encryptedPayload: string;
  payloadIv: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  return buf;
}

async function importAesGcmKey(rawKey: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> {
  if (rawKey.byteLength !== 32) {
    throw new Error('EMAIL_ENCRYPTION_MASTER_KEY must decode to 32 bytes.');
  }
  return crypto.subtle.importKey('raw', toArrayBuffer(rawKey), { name: 'AES-GCM' }, false, usages);
}

function buildAad(userId: string, integrationId: string, keyVersion: number): ArrayBuffer {
  return toArrayBuffer(new TextEncoder().encode(`primemeet:${userId}:${integrationId}:v${keyVersion}`));
}

export async function encryptEnvelopeSecret(
  payload: { smtpPassword: string },
  masterKeyBase64: string,
  aadContext: { userId: string; integrationId: string; keyVersion?: number }
): Promise<EnvelopeEncryptedSecret> {
  const keyVersion = aadContext.keyVersion ?? 1;
  const kek = await importAesGcmKey(base64ToBytes(masterKeyBase64), ['encrypt']);

  const dekBytes = new Uint8Array(32);
  crypto.getRandomValues(dekBytes);
  const dek = await importAesGcmKey(dekBytes, ['encrypt']);

  const aad = buildAad(aadContext.userId, aadContext.integrationId, keyVersion);
  const dekIv = new Uint8Array(12);
  const payloadIv = new Uint8Array(12);
  crypto.getRandomValues(dekIv);
  crypto.getRandomValues(payloadIv);

  const wrappedDekBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(dekIv), additionalData: aad },
    kek,
    toArrayBuffer(dekBytes)
  );

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertextBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(payloadIv), additionalData: aad },
    dek,
    toArrayBuffer(plaintext)
  );

  return {
    keyVersion,
    wrappedDek: bytesToBase64(new Uint8Array(wrappedDekBuf)),
    dekIv: bytesToBase64(dekIv),
    encryptedPayload: bytesToBase64(new Uint8Array(ciphertextBuf)),
    payloadIv: bytesToBase64(payloadIv),
  };
}

export async function decryptEnvelopeSecret(
  record: EnvelopeEncryptedSecret,
  masterKeyBase64: string,
  aadContext: { userId: string; integrationId: string }
): Promise<{ smtpPassword: string }> {
  const kek = await importAesGcmKey(base64ToBytes(masterKeyBase64), ['decrypt']);
  const aad = buildAad(aadContext.userId, aadContext.integrationId, record.keyVersion);

  const dekRawBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(record.dekIv)), additionalData: aad },
    kek,
    toArrayBuffer(base64ToBytes(record.wrappedDek))
  );

  const dek = await importAesGcmKey(new Uint8Array(dekRawBuf), ['decrypt']);
  const plaintextBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(record.payloadIv)), additionalData: aad },
    dek,
    toArrayBuffer(base64ToBytes(record.encryptedPayload))
  );

  const parsed = JSON.parse(new TextDecoder().decode(plaintextBuf)) as { smtpPassword?: string };
  if (typeof parsed.smtpPassword !== 'string' || !parsed.smtpPassword) {
    throw new Error('Decrypted SMTP credential payload is invalid.');
  }
  return { smtpPassword: parsed.smtpPassword };
}

function parseIpv4(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : -1));
  if (nums.some((n) => n < 0 || n > 255)) return null;
  return nums;
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    const rest = ip.slice(7);
    if (rest.includes('.')) return isBlockedIpAddress(rest);
    const hexParts = rest.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        return isBlockedIpAddress(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
      }
    }
  }

  const v4 = parseIpv4(ip);
  if (v4) {
    const [a, b] = v4;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0 && v4[2] === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }

  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true;
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true;
  if (ip.startsWith('ff')) return true;
  return false;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.arpa'];

export function validateHostnameSyntax(rawHost: string): string {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, '');
  if (!host || host.includes('://') || host.includes('/') || host.includes(' ') || host.includes(':')) {
    throw new Error('Invalid SMTP hostname.');
  }
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new Error('Local, internal, or metadata hostnames are blocked (SSRF protection).');
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    if (isBlockedIpAddress(host)) {
      throw new Error('Private, loopback, or link-local IP addresses are blocked.');
    }
    return host;
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
    throw new Error('Invalid SMTP domain name.');
  }
  return host;
}

// Resolves DNS in Deno and validates every returned IP before socket open (mitigates DNS rebinding SSRF).
export async function resolveAndValidateSmtpHost(rawHost: string): Promise<{ hostname: string; resolvedIp: string }> {
  const hostname = validateHostnameSyntax(rawHost);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) {
    return { hostname, resolvedIp: hostname };
  }

  const ips: string[] = [];
  try {
    const aRecords = await Deno.resolveDns(hostname, 'A');
    ips.push(...aRecords);
  } catch {
    // Host may only publish AAAA or resolution may fail
  }
  try {
    const aaaaRecords = await Deno.resolveDns(hostname, 'AAAA');
    ips.push(...aaaaRecords);
  } catch {
    // Optional AAAA
  }

  if (ips.length === 0) {
    throw new Error('ENOTFOUND: SMTP hostname could not be resolved.');
  }
  for (const ip of ips) {
    if (isBlockedIpAddress(ip)) {
      throw new Error('SSRF blocked: SMTP hostname resolved to a private or restricted IP.');
    }
  }
  return { hostname, resolvedIp: ips[0] };
}

export function sanitizeSmtpErrorMessage(rawError: unknown): string {
  const msg = rawError instanceof Error ? rawError.message : String(rawError ?? 'Connection failed');
  const lower = msg.toLowerCase();

  if (lower.includes('535') || lower.includes('eauth') || lower.includes('invalid login') || lower.includes('authentication')) {
    return 'SMTP authentication failed. Verify your username and password or app-specific password.';
  }
  if (lower.includes('enotfound') || lower.includes('getaddrinfo') || lower.includes('dns')) {
    return 'SMTP server hostname could not be resolved.';
  }
  if (lower.includes('etimedout') || lower.includes('timeout')) {
    return 'Connection to the SMTP server timed out.';
  }
  if (lower.includes('econnrefused')) {
    return 'SMTP server refused the connection on the selected port.';
  }
  if (lower.includes('wrong version number') || lower.includes('tls') || lower.includes('ssl') || lower.includes('certificate')) {
    return 'TLS handshake failed. Confirm port 465 uses SSL/TLS and port 587 uses STARTTLS.';
  }
  if (lower.includes('relay')) {
    return 'Port 587 STARTTLS requires the authenticated SMTP relay service to be configured.';
  }
  if (lower.includes('ssrf') || lower.includes('blocked') || lower.includes('private')) {
    return 'Target SMTP host resolved to a restricted network address and was blocked.';
  }
  return 'Unable to establish authenticated SMTP connection.';
}

export function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowedEnv = (Deno.env.get('ALLOWED_ORIGINS') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let allowOrigin = '';
  if (origin) {
    if (allowedEnv.length === 0) {
      // Allow only valid http(s) browser origins rather than wildcard '*'
      try {
        const parsed = new URL(origin);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          allowOrigin = origin;
        }
      } catch {
        allowOrigin = '';
      }
    } else if (allowedEnv.includes(origin)) {
      allowOrigin = origin;
    }
  }

  return {
    ...(allowOrigin ? { 'Access-Control-Allow-Origin': allowOrigin, Vary: 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

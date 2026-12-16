// Pure Web Crypto VAPID (RFC 8292) key format & ECDSA P-256 key-pair validation.
// Compatible with Browser Web Crypto, Cloudflare Workers, Deno, and Node 22+.

export interface VapidKeyCheckResult {
  valid: boolean;
  reason?: string;
}

export interface VapidPairValidationResult {
  valid: boolean;
  publicKeyValid: boolean;
  privateKeyValid: boolean;
  keyPairMatch: boolean;
  subjectValid: boolean;
  publicKeyError?: string;
  privateKeyError?: string;
  keyPairError?: string;
  subjectError?: string;
}

const STRICT_BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

export function base64UrlToBytes(input: string): Uint8Array | null {
  const trimmed = input.trim();
  if (!trimmed || !STRICT_BASE64URL_RE.test(trimmed)) {
    return null;
  }

  // Reject unaligned base64url strings (length mod 4 === 1 is impossible)
  const unpadded = trimmed.replace(/=+$/, '');
  if (unpadded.length % 4 === 1) {
    return null;
  }

  const padding = '='.repeat((4 - (unpadded.length % 4)) % 4);
  const base64 = (unpadded + padding).replaceAll('-', '+').replaceAll('_', '/');

  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function validateVapidPublicKeyFormatSync(publicKey: string): VapidKeyCheckResult {
  const trimmed = publicKey.trim();
  if (!trimmed) {
    return { valid: false, reason: 'VITE_VAPID_PUBLIC_KEY is empty.' };
  }
  if (trimmed.includes('=') && !trimmed.endsWith('=')) {
    return { valid: false, reason: 'Public key contains invalid padding.' };
  }
  const bytes = base64UrlToBytes(trimmed);
  if (!bytes) {
    return { valid: false, reason: 'Public key is not valid base64url.' };
  }
  if (bytes.length !== 65) {
    return {
      valid: false,
      reason: `Public key must decode to 65 bytes (got ${bytes.length} bytes).`,
    };
  }
  if (bytes[0] !== 0x04) {
    return {
      valid: false,
      reason: 'Public key must be an uncompressed P-256 point starting with 0x04.',
    };
  }
  return { valid: true };
}

export async function validateVapidPublicKey(publicKey: string): Promise<VapidKeyCheckResult> {
  const syncCheck = validateVapidPublicKeyFormatSync(publicKey);
  if (!syncCheck.valid) {
    return syncCheck;
  }

  const bytes = base64UrlToBytes(publicKey)!;
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return { valid: false, reason: 'Web Crypto API is unavailable in this environment.' };
  }

  try {
    await subtle.importKey(
      'raw',
      bytes as BufferSource,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    return { valid: true };
  } catch {
    return {
      valid: false,
      reason: 'Public key coordinates do not lie on the NIST P-256 elliptic curve.',
    };
  }
}

export function validateVapidPrivateKeyFormatSync(privateKey: string): VapidKeyCheckResult {
  const trimmed = privateKey.trim();
  if (!trimmed) {
    return { valid: false, reason: 'VAPID_PRIVATE_KEY is empty.' };
  }
  const bytes = base64UrlToBytes(trimmed);
  if (!bytes) {
    return { valid: false, reason: 'Private key is not valid base64url.' };
  }
  if (bytes.length !== 32) {
    return {
      valid: false,
      reason: `Private key must decode to 32 bytes (got ${bytes.length} bytes).`,
    };
  }
  const nonZero = bytes.some((b) => b !== 0);
  if (!nonZero) {
    return { valid: false, reason: 'Private key scalar cannot be all zeros.' };
  }
  return { valid: true };
}

export function validateVapidSubject(subject: string): VapidKeyCheckResult {
  const trimmed = subject.trim();
  if (!trimmed) {
    return {
      valid: false,
      reason: 'VAPID_SUBJECT is required (e.g. mailto:support@koastatech.com).',
    };
  }
  if (/\s/.test(trimmed)) {
    return { valid: false, reason: 'VAPID_SUBJECT must not contain whitespace.' };
  }
  if (trimmed.toLowerCase().startsWith('mailto:')) {
    const emailPart = trimmed.slice('mailto:'.length);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailPart)) {
      return {
        valid: false,
        reason: 'mailto: subject must include a valid contact email address.',
      };
    }
    return { valid: true };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return {
        valid: false,
        reason: 'URL subject must use https:// or mailto: scheme.',
      };
    }
    return { valid: true };
  } catch {
    return {
      valid: false,
      reason: 'VAPID_SUBJECT must start with mailto: or https://.',
    };
  }
}

export async function verifyVapidKeyPair(
  publicKey: string,
  privateKey: string,
  subject?: string
): Promise<VapidPairValidationResult> {
  const pubCheck = await validateVapidPublicKey(publicKey);
  const privCheck = validateVapidPrivateKeyFormatSync(privateKey);
  const subjCheck =
    subject !== undefined ? validateVapidSubject(subject) : { valid: true as const };

  if (!pubCheck.valid || !privCheck.valid) {
    return {
      valid: false,
      publicKeyValid: pubCheck.valid,
      privateKeyValid: privCheck.valid,
      keyPairMatch: false,
      subjectValid: subjCheck.valid,
      publicKeyError: pubCheck.reason,
      privateKeyError: privCheck.reason,
      subjectError: subjCheck.reason,
    };
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    return {
      valid: false,
      publicKeyValid: true,
      privateKeyValid: true,
      keyPairMatch: false,
      subjectValid: subjCheck.valid,
      keyPairError: 'Web Crypto API is unavailable to verify key pair.',
      subjectError: subjCheck.reason,
    };
  }

  const pubBytes = base64UrlToBytes(publicKey)!;
  const x = bytesToBase64Url(pubBytes.slice(1, 33));
  const y = bytesToBase64Url(pubBytes.slice(33, 65));
  const d = bytesToBase64Url(base64UrlToBytes(privateKey)!);

  try {
    const signingKey = await subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x,
        y,
        d,
        ext: false,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );

    const verifyingKey = await subtle.importKey(
      'raw',
      pubBytes as BufferSource,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );

    const challenge = new TextEncoder().encode('PrimeMeet-VAPID-KeyPair-Verification');
    const signature = await subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      signingKey,
      challenge
    );

    const matched = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verifyingKey,
      signature,
      challenge
    );

    if (!matched) {
      return {
        valid: false,
        publicKeyValid: true,
        privateKeyValid: true,
        keyPairMatch: false,
        subjectValid: subjCheck.valid,
        keyPairError: 'Public and private keys do not form a matching P-256 VAPID key pair.',
        subjectError: subjCheck.reason,
      };
    }

    return {
      valid: subjCheck.valid,
      publicKeyValid: true,
      privateKeyValid: true,
      keyPairMatch: true,
      subjectValid: subjCheck.valid,
      subjectError: subjCheck.reason,
    };
  } catch {
    return {
      valid: false,
      publicKeyValid: true,
      privateKeyValid: true,
      keyPairMatch: false,
      subjectValid: subjCheck.valid,
      keyPairError:
        'Public and private keys do not form a matching P-256 VAPID key pair.',
      subjectError: subjCheck.reason,
    };
  }
}

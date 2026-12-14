import type {
  EmailEncryptionProtocol,
  EmailIntegrationFormInput,
  EmailTransportType,
} from '../types/meeting';

export interface EnvelopeEncryptedSecret {
  keyVersion: number;
  wrappedDek: string;
  dekIv: string;
  encryptedPayload: string;
  payloadIv: string;
}

export interface SmtpValidationResult {
  valid: boolean;
  errors: Partial<Record<keyof EmailIntegrationFormInput, string>>;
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

export function generateMasterKeyBase64(): string {
  const raw = new Uint8Array(32);
  globalThis.crypto.getRandomValues(raw);
  return bytesToBase64(raw);
}

async function importAesGcmKey(
  rawKey: Uint8Array,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  if (rawKey.byteLength !== 32) {
    throw new Error('Encryption key must be exactly 32 bytes (256 bits).');
  }
  return globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    { name: 'AES-GCM' },
    false,
    usages
  );
}

function buildAad(userId: string, integrationId: string, keyVersion: number): ArrayBuffer {
  const encoded = new TextEncoder().encode(`primemeet:${userId}:${integrationId}:v${keyVersion}`);
  return toArrayBuffer(encoded);
}

export async function encryptEnvelopeSecret(
  payload: { smtpPassword: string },
  masterKeyBase64: string,
  aadContext: { userId: string; integrationId: string; keyVersion?: number }
): Promise<EnvelopeEncryptedSecret> {
  const keyVersion = aadContext.keyVersion ?? 1;
  const masterKeyBytes = base64ToBytes(masterKeyBase64);
  const kek = await importAesGcmKey(masterKeyBytes, ['encrypt']);

  const dekBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(dekBytes);
  const dek = await importAesGcmKey(dekBytes, ['encrypt']);

  const aad = buildAad(aadContext.userId, aadContext.integrationId, keyVersion);
  const dekIv = new Uint8Array(12);
  const payloadIv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(dekIv);
  globalThis.crypto.getRandomValues(payloadIv);

  const wrappedDekBuf = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(dekIv), additionalData: aad },
    kek,
    toArrayBuffer(dekBytes)
  );

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const ciphertextBuf = await globalThis.crypto.subtle.encrypt(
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
  const masterKeyBytes = base64ToBytes(masterKeyBase64);
  const kek = await importAesGcmKey(masterKeyBytes, ['decrypt']);
  const aad = buildAad(aadContext.userId, aadContext.integrationId, record.keyVersion);

  const dekRawBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(record.dekIv)), additionalData: aad },
    kek,
    toArrayBuffer(base64ToBytes(record.wrappedDek))
  );

  const dek = await importAesGcmKey(new Uint8Array(dekRawBuf), ['decrypt']);
  const plaintextBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(base64ToBytes(record.payloadIv)), additionalData: aad },
    dek,
    toArrayBuffer(base64ToBytes(record.encryptedPayload))
  );

  const parsed = JSON.parse(new TextDecoder().decode(plaintextBuf)) as {
    smtpPassword?: string;
  };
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

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip.startsWith('::ffff:')) {
    const rest = ip.slice(7);
    if (rest.includes('.')) {
      return isBlockedIpAddress(rest);
    }
    const hexParts = rest.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIpAddress(ipv4);
      }
    }
  }

  const v4 = parseIpv4(ip);
  if (v4) {
    const [a, b] = v4;
    if (a === 0) return true; // 0.0.0.0/8 unspecified
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a === 192 && b === 0 && v4[2] === 0) return true; // 192.0.0.0/24
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  // IPv6 checks
  if (ip === '::' || ip === '::1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // Unique local fc00::/7
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (ip.startsWith('ff')) return true; // Multicast
  return false;
}

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.localdomain',
  '.arpa',
];

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

export function validateSmtpHostname(rawHost: string): { valid: boolean; error?: string; host: string } {
  const host = rawHost.trim().toLowerCase().replace(/\.$/, '');
  if (!host) {
    return { valid: false, error: 'SMTP hostname is required.', host };
  }
  if (host.includes('://') || host.includes('/') || host.includes(' ') || host.includes(':')) {
    return {
      valid: false,
      error: 'Enter a clean hostname (e.g., smtp.gmail.com) without protocol or port.',
      host,
    };
  }
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_HOSTNAME_SUFFIXES.some((s) => host.endsWith(s))) {
    return {
      valid: false,
      error: 'Local, internal, or metadata hostnames are not permitted.',
      host,
    };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    if (isBlockedIpAddress(host)) {
      return {
        valid: false,
        error: 'Private, loopback, or link-local IP addresses are blocked.',
        host,
      };
    }
    return { valid: true, host };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(host)) {
    return {
      valid: false,
      error: 'Enter a valid public SMTP domain (e.g., smtp.office365.com).',
      host,
    };
  }
  return { valid: true, host };
}

export function determineTransportType(
  port: number,
  protocol: EmailEncryptionProtocol
): EmailTransportType {
  if (port === 465 && protocol === 'SSL/TLS') {
    return 'direct_ssl';
  }
  return 'starttls_relay';
}

export function validateSmtpPortAndProtocol(
  port: number,
  protocol: EmailEncryptionProtocol,
  options: { allowCustomPorts?: boolean } = {}
): { valid: boolean; error?: string; transportType?: EmailTransportType } {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { valid: false, error: 'SMTP port must be a valid port number (465 or 587).' };
  }
  if (port === 25) {
    return {
      valid: false,
      error: 'Port 25 is blocked. Use port 465 (SSL/TLS) or port 587 (STARTTLS).',
    };
  }
  if (port === 465 && protocol !== 'SSL/TLS') {
    return {
      valid: false,
      error: 'Port 465 requires SSL/TLS encryption. Select SSL/TLS or switch to port 587 for STARTTLS.',
    };
  }
  if (port === 587 && protocol !== 'STARTTLS') {
    return {
      valid: false,
      error: 'Port 587 requires STARTTLS encryption. Select STARTTLS or switch to port 465 for SSL/TLS.',
    };
  }
  if (port !== 465 && port !== 587 && !options.allowCustomPorts) {
    return {
      valid: false,
      error: 'Standard submission ports 465 (SSL/TLS) and 587 (STARTTLS) are supported.',
    };
  }
  return {
    valid: true,
    transportType: determineTransportType(port, protocol),
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmailIntegrationInput(
  input: EmailIntegrationFormInput,
  options: { requirePassword?: boolean; allowCustomPorts?: boolean } = {}
): SmtpValidationResult {
  const errors: Partial<Record<keyof EmailIntegrationFormInput, string>> = {};

  if (!input.senderName.trim()) {
    errors.senderName = 'Sender display name is required.';
  }
  if (!input.senderEmail.trim() || !EMAIL_RE.test(input.senderEmail.trim())) {
    errors.senderEmail = 'Enter a valid sender email address.';
  }

  const hostCheck = validateSmtpHostname(input.smtpHost);
  if (!hostCheck.valid) {
    errors.smtpHost = hostCheck.error;
  }

  const portCheck = validateSmtpPortAndProtocol(Number(input.smtpPort), input.encryptionProtocol, {
    allowCustomPorts: options.allowCustomPorts,
  });
  if (!portCheck.valid) {
    errors.smtpPort = portCheck.error;
  }

  if (!input.smtpUsername.trim()) {
    errors.smtpUsername = 'SMTP authentication username is required.';
  }

  if (options.requirePassword && !input.smtpPassword) {
    errors.smtpPassword = 'SMTP password or application password is required.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function sanitizeSmtpErrorMessage(rawError: unknown): string {
  const msg = rawError instanceof Error ? rawError.message : String(rawError ?? 'Connection failed');
  const lower = msg.toLowerCase();

  if (lower.includes('535') || lower.includes('eauth') || lower.includes('invalid login') || lower.includes('authentication')) {
    return 'SMTP authentication failed. Verify your username and password or app-specific password.';
  }
  if (lower.includes('enotfound') || lower.includes('getaddrinfo') || lower.includes('dns')) {
    return 'SMTP server hostname could not be resolved. Check the hostname spelling.';
  }
  if (lower.includes('etimedout') || lower.includes('timeout')) {
    return 'Connection to the SMTP server timed out. Confirm the host, port, and firewall rules.';
  }
  if (lower.includes('econnrefused')) {
    return 'The SMTP server refused the connection on the selected port.';
  }
  if (lower.includes('wrong version number') || lower.includes('tls') || lower.includes('ssl') || lower.includes('certificate')) {
    return 'TLS handshake failed. Confirm port 465 uses SSL/TLS and port 587 uses STARTTLS.';
  }
  if (lower.includes('relay')) {
    return 'Port 587 STARTTLS requires the dedicated SMTP relay service to be configured and reachable.';
  }
  if (lower.includes('blocked') || lower.includes('ssrf') || lower.includes('private')) {
    return 'The target SMTP host resolved to a restricted network address and was blocked.';
  }
  return 'Unable to verify SMTP connection with the provided settings.';
}

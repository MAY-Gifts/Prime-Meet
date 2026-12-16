import test from 'node:test';
import assert from 'node:assert/strict';
import type { Meeting } from '../types/meeting';
import {
  decryptEnvelopeSecret,
  determineTransportType,
  encryptEnvelopeSecret,
  generateMasterKeyBase64,
  isBlockedIpAddress,
  sanitizeSmtpErrorMessage,
  validateEmailIntegrationInput,
  validateSmtpHostname,
  validateSmtpPortAndProtocol,
} from './emailSecurity';
import {
  buildInvitationEmailBodies,
  buildInvitationIdempotencyKey,
  buildItipCalendarInvite,
  foldIcsLine,
} from './itipCalendar';

const sampleMeeting: Meeting = {
  id: 'mtg-900',
  userId: 'user-a',
  title: 'Security Architecture Sign-off',
  clientCompany: 'Northstar Logistics',
  contactPerson: 'Marcus Chen',
  contactEmail: 'm.chen@northstar.io',
  category: 'Technical Discussion',
  date: '2026-12-15',
  startTime: '14:00',
  endTime: '15:00',
  physicalLocation: 'Suite 400',
  onlineUrl: 'https://meet.koasta.tech/arch-900',
  agenda: '1. Review key boundaries\n2. Confirm SLA',
  notes: 'Internal prep note',
  reminderMinutes: 15,
  status: 'Scheduled',
  eventUid: 'evt-900@primemeet.app',
  eventSequence: 2,
  createdAt: '2026-12-10T10:00:00Z',
  updatedAt: '2026-12-10T10:00:00Z',
};

test('envelope encryption encrypts/decrypts round-trip and isolates by AAD user ownership', async () => {
  const masterKey = generateMasterKeyBase64();
  const encrypted = await encryptEnvelopeSecret(
    { smtpPassword: 'super-secret-smtp-password' },
    masterKey,
    { userId: 'user-a', integrationId: 'int-1', keyVersion: 1 }
  );

  assert.notEqual(encrypted.encryptedPayload, 'super-secret-smtp-password');
  assert.ok(encrypted.wrappedDek.length > 16);

  const decrypted = await decryptEnvelopeSecret(encrypted, masterKey, {
    userId: 'user-a',
    integrationId: 'int-1',
  });
  assert.equal(decrypted.smtpPassword, 'super-secret-smtp-password');

  // Cross-user AAD tampering must fail decryption
  await assert.rejects(() =>
    decryptEnvelopeSecret(encrypted, masterKey, {
      userId: 'user-b',
      integrationId: 'int-1',
    })
  );

  // Wrong KEK must fail decryption
  const wrongKey = generateMasterKeyBase64();
  await assert.rejects(() =>
    decryptEnvelopeSecret(encrypted, wrongKey, {
      userId: 'user-a',
      integrationId: 'int-1',
    })
  );
});

test('SSRF validator blocks loopback, private, link-local, metadata, and IPv4-mapped IPv6 addresses', () => {
  const blockedIps = [
    '127.0.0.1',
    '10.0.0.5',
    '172.16.4.2',
    '192.168.1.25',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    'fe80::1',
    'fc00::123',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
  ];
  for (const ip of blockedIps) {
    assert.equal(isBlockedIpAddress(ip), true, `Expected ${ip} to be blocked`);
  }

  assert.equal(isBlockedIpAddress('142.250.184.109'), false);
  assert.equal(validateSmtpHostname('localhost').valid, false);
  assert.equal(validateSmtpHostname('metadata.google.internal').valid, false);
  assert.equal(validateSmtpHostname('169.254.169.254').valid, false);
  assert.equal(validateSmtpHostname('smtp.gmail.com').valid, true);
  assert.equal(validateSmtpHostname('smtp.office365.com').valid, true);
});

test('SMTP port & encryption protocol pairing prevents silent downgrades and selects transport', () => {
  assert.equal(determineTransportType(465, 'SSL/TLS'), 'direct_ssl');
  assert.equal(determineTransportType(587, 'STARTTLS'), 'starttls_relay');

  assert.equal(validateSmtpPortAndProtocol(465, 'SSL/TLS').valid, true);
  assert.equal(validateSmtpPortAndProtocol(587, 'STARTTLS').valid, true);
  assert.equal(validateSmtpPortAndProtocol(465, 'STARTTLS').valid, false);
  assert.equal(validateSmtpPortAndProtocol(587, 'SSL/TLS').valid, false);
  assert.equal(validateSmtpPortAndProtocol(25, 'STARTTLS').valid, false);

  const missingPasswordCheck = validateEmailIntegrationInput(
    {
      providerType: 'custom_smtp',
      senderName: 'Elena Vance',
      senderEmail: 'elena@koasta.tech',
      smtpHost: 'smtp.gmail.com',
      smtpPort: 465,
      encryptionProtocol: 'SSL/TLS',
      smtpUsername: 'elena@koasta.tech',
      smtpPassword: '',
      isPrimary: true,
    },
    { requirePassword: true }
  );
  assert.equal(missingPasswordCheck.valid, false);
  assert.ok(missingPasswordCheck.errors.smtpPassword);

  const editPreservingPassword = validateEmailIntegrationInput(
    {
      providerType: 'custom_smtp',
      senderName: 'Elena Vance',
      senderEmail: 'elena@koasta.tech',
      smtpHost: 'smtp.gmail.com',
      smtpPort: 465,
      encryptionProtocol: 'SSL/TLS',
      smtpUsername: 'elena@koasta.tech',
      smtpPassword: '',
      isPrimary: true,
    },
    { requirePassword: false }
  );
  assert.equal(editPreservingPassword.valid, true);
});

test('SMTP error sanitizer strips sensitive technical details', () => {
  const err = new Error('535 5.7.8 Authentication failed for password=mysecret');
  const sanitized = sanitizeSmtpErrorMessage(err);
  assert.equal(sanitized.includes('mysecret'), false);
  assert.match(sanitized, /authentication failed/i);
});

test('iTIP calendar generator builds RFC 5545 REQUEST and CANCEL with UID, SEQUENCE, ORGANIZER, and ATTENDEE', () => {
  const requestIcs = buildItipCalendarInvite({
    meeting: sampleMeeting,
    organizer: { name: 'Elena Vance', email: 'elena@koasta.tech' },
    attendees: [
      { name: 'Marcus Chen', email: 'm.chen@northstar.io', responseStatus: 'NEEDS-ACTION' },
      { name: 'Priya Patel', email: 'priya@vanguard.org', responseStatus: 'NEEDS-ACTION' },
    ],
    method: 'REQUEST',
    sequence: 2,
    timezone: 'America/Los_Angeles',
  });

  const unfoldedRequest = requestIcs.replaceAll('\r\n ', '');
  assert.match(unfoldedRequest, /METHOD:REQUEST/);
  assert.match(unfoldedRequest, /UID:evt-900@primemeet\.app/);
  assert.match(unfoldedRequest, /SEQUENCE:2/);
  assert.match(unfoldedRequest, /DTSTART;TZID=America\/Los_Angeles:20261215T140000/);
  assert.match(unfoldedRequest, /ORGANIZER;CN="Elena Vance":mailto:elena@koasta\.tech/);
  assert.match(unfoldedRequest, /ATTENDEE;.*mailto:m\.chen@northstar\.io/);
  assert.match(unfoldedRequest, /ATTENDEE;.*mailto:priya@vanguard\.org/);
  assert.match(unfoldedRequest, /STATUS:CONFIRMED/);

  const cancelIcs = buildItipCalendarInvite({
    meeting: sampleMeeting,
    organizer: { name: 'Elena Vance', email: 'elena@koasta.tech' },
    attendees: [{ name: 'Marcus Chen', email: 'm.chen@northstar.io', responseStatus: 'NEEDS-ACTION' }],
    method: 'CANCEL',
    sequence: 3,
    timezone: 'UTC',
  });

  assert.match(cancelIcs, /METHOD:CANCEL/);
  assert.match(cancelIcs, /SEQUENCE:3/);
  assert.match(cancelIcs, /STATUS:CANCELLED/);
  assert.match(cancelIcs, /DTSTART:20261215T140000Z/);

  const longLine = `SUMMARY:${'A'.repeat(110)}`;
  const folded = foldIcsLine(longLine);
  assert.ok(folded.includes('\r\n '));

  const bodies = buildInvitationEmailBodies({
    meeting: sampleMeeting,
    organizer: { name: 'Elena Vance', email: 'elena@koasta.tech' },
    attendees: [{ name: 'Marcus Chen', email: 'm.chen@northstar.io', responseStatus: 'NEEDS-ACTION' }],
    method: 'REQUEST',
    sequence: 2,
    timezone: 'UTC',
    isUpdate: true,
  });
  assert.match(bodies.subject, /Updated Invitation/);

  const k1 = buildInvitationIdempotencyKey({
    meetingId: 'mtg-900',
    recipientEmail: 'M.Chen@Northstar.io',
    sequence: 2,
    method: 'REQUEST',
  });
  const k2 = buildInvitationIdempotencyKey({
    meetingId: 'mtg-900',
    recipientEmail: 'm.chen@northstar.io',
    sequence: 2,
    method: 'REQUEST',
  });
  assert.equal(k1, k2);
});

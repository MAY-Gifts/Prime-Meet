import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  bytesToBase64Url,
  validateVapidPrivateKeyFormatSync,
  validateVapidPublicKey,
  validateVapidSubject,
  verifyVapidKeyPair,
} from './vapidValidation';

function generateTestVapidPair(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const pubJwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const privJwk = privateKey.export({ format: 'jwk' }) as { d: string };
  const b64ToBuf = (val: string) =>
    Buffer.from(val.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (val.length % 4)) % 4), 'base64');

  const rawPub = Buffer.concat([Buffer.from([0x04]), b64ToBuf(pubJwk.x), b64ToBuf(pubJwk.y)]);
  const rawPriv = b64ToBuf(privJwk.d);
  return {
    publicKey: rawPub.toString('base64url'),
    privateKey: rawPriv.toString('base64url'),
  };
}

test('verifyVapidKeyPair accepts genuine P-256 ECDSA key pairs', async () => {
  const pair = generateTestVapidPair();
  const res = await verifyVapidKeyPair(
    pair.publicKey,
    pair.privateKey,
    'mailto:support@koastatech.com'
  );
  assert.equal(res.valid, true);
  assert.equal(res.publicKeyValid, true);
  assert.equal(res.privateKeyValid, true);
  assert.equal(res.keyPairMatch, true);
  assert.equal(res.subjectValid, true);
});

test('verifyVapidKeyPair rejects mismatched public and private keys', async () => {
  const pairA = generateTestVapidPair();
  const pairB = generateTestVapidPair();

  const res = await verifyVapidKeyPair(
    pairA.publicKey,
    pairB.privateKey,
    'mailto:support@koastatech.com'
  );
  assert.equal(res.valid, false);
  assert.equal(res.publicKeyValid, true);
  assert.equal(res.privateKeyValid, true);
  assert.equal(res.keyPairMatch, false);
  assert.ok(res.keyPairError);
});

test('validateVapidPublicKey rejects wrong lengths, compressed points, and off-curve coordinates', async () => {
  const pair = generateTestVapidPair();

  const emptyRes = await validateVapidPublicKey('');
  assert.equal(emptyRes.valid, false);

  const shortRes = await validateVapidPublicKey('AAAA');
  assert.equal(shortRes.valid, false);

  // Flip first byte from 0x04 (uncompressed) to 0x02
  const badPrefixBytes = new Uint8Array(65);
  badPrefixBytes[0] = 0x02;
  const badPrefixRes = await validateVapidPublicKey(bytesToBase64Url(badPrefixBytes));
  assert.equal(badPrefixRes.valid, false);

  // Off-curve uncompressed bytes (0x04 followed by zeros)
  const offCurveBytes = new Uint8Array(65);
  offCurveBytes[0] = 0x04;
  const offCurveRes = await validateVapidPublicKey(bytesToBase64Url(offCurveBytes));
  assert.equal(offCurveRes.valid, false);

  // Standard base64 characters (+ / =) should be rejected when not base64url
  const standardB64 = pair.publicKey.replaceAll('-', '+').replaceAll('_', '/') + '==';
  if (standardB64.includes('+') || standardB64.includes('/')) {
    const nonUrlRes = await validateVapidPublicKey(standardB64);
    assert.equal(nonUrlRes.valid, false);
  }
});

test('validateVapidPrivateKeyFormatSync enforces 32-byte non-zero scalar', () => {
  assert.equal(validateVapidPrivateKeyFormatSync('').valid, false);
  assert.equal(validateVapidPrivateKeyFormatSync('short').valid, false);

  const zeroKey = bytesToBase64Url(new Uint8Array(32));
  assert.equal(validateVapidPrivateKeyFormatSync(zeroKey).valid, false);

  const pair = generateTestVapidPair();
  assert.equal(validateVapidPrivateKeyFormatSync(pair.privateKey).valid, true);
});

test('validateVapidSubject enforces valid mailto: or https:// subjects', () => {
  assert.equal(validateVapidSubject('mailto:oghenetegaumunadi@gmail.com').valid, true);
  assert.equal(validateVapidSubject('https://primemeet.koastatech.com').valid, true);

  assert.equal(validateVapidSubject('').valid, false);
  assert.equal(validateVapidSubject('http://primemeet.koastatech.com').valid, false);
  assert.equal(validateVapidSubject('mailto:invalid-email').valid, false);
  assert.equal(validateVapidSubject('mailto:has space@example.com').valid, false);
});

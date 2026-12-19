import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPublicKey, generateKeyPairSync, sign, webcrypto } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import verifier from '../backend/services/yhuLegionSignupHandoff.cjs';
import {
  captureYhuLegionSignup,
  yhuLegionSignupPayload,
  clearYhuLegionSignup,
} from '../frontend/src/features/landing/legionYhuSignupHandoff.mjs';

const { verifyYhuLegionSignup } = verifier;
const now = Date.now();
const code = 'bbbbbbbb-0000-4000-8000-000000000001';
const visit = 'bbbbbbbb-0000-4000-8000-000000000002';
const target = 'https://www.younghustlersuniverse.com/';
const externalSigner = process.env.YHU_LEGION_SIGNER_FILE?.trim();

function browserFixture(hash) {
  const stored = new Map();
  const replacements = [];
  return {
    location: { pathname: '/', search: '?ref=NATIVE', hash },
    history: { replaceState(...args) { replacements.push(args[2]); } },
    replacements,
    sessionStorage: {
      setItem: (key, value) => stored.set(key, value),
      getItem: (key) => stored.get(key),
      removeItem: (key) => stored.delete(key),
    },
  };
}

function offlineTokenFixture() {
  // Independent signer for a fixed test payload only. Use ephemeral keys; no Legion code or credentials.
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const iat = Math.floor(now / 1000);
  const body = Buffer.from(JSON.stringify({
    v: 1, entity: 'yhu', influencer: code, visit, iat, exp: iat + 86400,
  })).toString('base64url');
  const signature = sign(null, Buffer.from(body, 'ascii'), privateKey).toString('base64url');
  return { token: body + '.' + signature, verificationKey: publicKey };
}

test('YHU verifier accepts a signed offline fixture; attribution, flag, expiry and wrong key fail closed', () => {
  const request = { ...offlineTokenFixture(), enabled: true, registeredAt: now, existingYhuReferrer: false };
  assert.deepEqual(verifyYhuLegionSignup(request), { influencer: code, visit });
  assert.equal(verifyYhuLegionSignup({ ...request, enabled: false }), null);
  assert.equal(verifyYhuLegionSignup({ ...request, existingYhuReferrer: true }), null);
  assert.equal(verifyYhuLegionSignup({ ...request, existingYhuReferrer: undefined }), null);
  assert.equal(verifyYhuLegionSignup({ ...request, registeredAt: now + 86400000 }), null);
  const { publicKey } = generateKeyPairSync('ed25519');
  assert.equal(verifyYhuLegionSignup({ ...request, verificationKey: publicKey }), null);
});

test('YHU browser strips the offline handoff fragment, while retaining native referral and expiring its separate value', () => {
  const { token } = offlineTokenFixture();
  const hash = '#rr_yhu_signup=' + token;
  const b = browserFixture(hash);
  captureYhuLegionSignup(b, false, now);
  assert.deepEqual(yhuLegionSignupPayload(b, true, now), {});
  captureYhuLegionSignup(b, true, now);
  assert.equal(b.replacements.at(-1), '/?ref=NATIVE');
  assert.deepEqual(yhuLegionSignupPayload(b, true, now), { legionYhuSignupHandoff: token });
  b.location.hash = '#rr_yhu_signup=second.token';
  captureYhuLegionSignup(b, true, now + 1);
  assert.deepEqual(yhuLegionSignupPayload(b, true, now), { legionYhuSignupHandoff: token });
  assert.deepEqual(yhuLegionSignupPayload(b, true, now + 86400000), {});
  b.location.hash = hash;
  captureYhuLegionSignup(b, true, now);
  clearYhuLegionSignup(b);
  assert.deepEqual(yhuLegionSignupPayload(b, true, now), {});
});

test('external Legion signer-to-YHU handoff contract', {
  skip: externalSigner ? false : 'Set YHU_LEGION_SIGNER_FILE to the actual local Legion signer module.',
}, async () => {
  const source = resolve(externalSigner);
  let file;
  try {
    file = await stat(source);
  } catch (error) {
    assert.fail('Configured YHU_LEGION_SIGNER_FILE could not be read: ' + (error.code || 'unknown file error'));
  }
  assert.ok(file.isFile(), 'Configured YHU_LEGION_SIGNER_FILE must be a file.');
  const { signYhuSignupRedirect } = await import(pathToFileURL(source).href);
  assert.equal(typeof signYhuSignupRedirect, 'function', 'The configured module must export signYhuSignupRedirect.');

  const pair = await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const verificationKey = createPublicKey({
    key: Buffer.from(await webcrypto.subtle.exportKey('spki', pair.publicKey)),
    format: 'der',
    type: 'spki',
  });
  const opts = { site: 'yhu', target, code, enabled: true, privateKey: pair.privateKey, now };
  const signed = new URL(await signYhuSignupRedirect(opts));
  assert.equal(signed.origin + signed.pathname, target);
  assert.match(signed.hash, /^#rr_yhu_signup=/);
  assert.equal(await signYhuSignupRedirect({ ...opts, enabled: false }), target);
  assert.equal(await signYhuSignupRedirect({ ...opts, site: 'ae' }), target);
  assert.equal(await signYhuSignupRedirect({ ...opts, target: target + '?ref=NATIVE' }), target + '?ref=NATIVE');

  const b = browserFixture(signed.hash);
  captureYhuLegionSignup(b, true, now);
  const { legionYhuSignupHandoff: token } = yhuLegionSignupPayload(b, true, now);
  assert.equal(verifyYhuLegionSignup({ enabled: true, token, verificationKey, registeredAt: now, existingYhuReferrer: false })?.influencer, code);
});

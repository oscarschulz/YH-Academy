const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

test('Legion staging runs only after a new YHU user is written', () => {
  const source = readFileSync(path.join(__dirname, '../controllers/authControllers.js'), 'utf8');
  const registration = source.slice(source.indexOf('exports.registerUser ='), source.indexOf('function isBlockedYhuIdentityRow'));
  const resend = registration.indexOf('pendingAccountExists: true');
  const saved = registration.indexOf('const conflict = await firestore.runTransaction(');
  const ledger = registration.indexOf('await createPendingUniverseReferralLedger({');
  const stage = registration.indexOf('await stageYhuLegionSignup({');
  const freshEmail = registration.indexOf('subject: \'Your YH Universe verification code\'');
  assert.ok(resend >= 0 && resend < saved && saved < ledger && ledger < stage && stage < freshEmail);
  assert.equal(registration.match(/await stageYhuLegionSignup\(/g)?.length, 1);
});
test('Legion referral tracking only stages through Supabase, not Firebase recovery or login', () => {
  const source = readFileSync(path.join(__dirname, '../controllers/authControllers.js'), 'utf8');
  assert.doesNotMatch(source, /yhuLegionSignupRecovery|persistUserWithRecovery|recoverVerifiedReferral|YHU_LEGION_RECOVERY_KEY/);
  assert.equal(source.match(/await stageYhuLegionSignup\(/g)?.length, 1);
  assert.match(source, /stageYhuLegionSignup\(\{\s*client: yhuSupabaseAdmin,/);
});

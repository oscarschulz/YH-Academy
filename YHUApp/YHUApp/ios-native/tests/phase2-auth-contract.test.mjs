import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const createRecovery = require('../../../../backend/services/yhuPasswordRecovery.js')
const ios = (name) => fs.readFileSync(new URL('../YHUApp.swiftpm/' + name, import.meta.url), 'utf8')
const server = (name) => fs.readFileSync(new URL('../../../../' + name, import.meta.url), 'utf8')

function fixture() {
  const email = 'phase2@example.invalid'
  const account = { id: 'fixture-only', email }
  let now = Date.parse('2026-12-19T00:00:00Z')
  const mail = []
  const writes = []
  const deps = {
    clock: () => now,
    usersCollection: () => ({ doc: (id) => ({ id }) }),
    firestore: {
      runTransaction: async work => work({
        get: async ref => ({ exists: ref.id === account.id, data: () => ({ ...account }) }),
        update: (ref, patch) => { assert.equal(ref.id, account.id); Object.assign(account, patch) }
      })
    },
    findUserByEmail: async address => address === email ? { ...account } : null,
    findDeletedUsersByEmail: async () => [],
    isDeletedAccountRecord: () => false,
    deletedAccountResponsePayload: () => ({ success: false, accountDeleted: true }),
    sendOtpMail: async payload => { mail.push(payload) },
    forgotPasswordMailHtml: () => '',
    forgotPasswordMailText: (code) => code,
    bcrypt: { genSalt: async () => 'fixture', hash: async () => 'fixture-password-hash' },
    writeYhuPasswordAfterRevocation: async input => { writes.push({ id: input.user.id, caller: input.source }) },
    clearAuthCookie: () => {},
    sendYhuPasswordSecurityError: () => null,
  }
  const recovery = createRecovery(deps)
  async function request(method, body) {
    let status = 200, payload
    const res = {
      setHeader(name, value) { assert.equal(name, "Cache-Control"); assert.equal(value, "no-store") }, cookie() {}, clearCookie() {},
      status(code) { status = code; return this },
      json(body) { payload = body; return this }
    }
    await recovery[method]({ body }, res)
    return { status, payload }
  }
  return { email, mail, writes, request, advance: millis => { now += millis } }
}

test('shared native recovery flow accepts the issued OTP and returns a confirmed reset', async () => {
 const f = fixture()
 assert.equal((await f.request('forgotPassword', { email: f.email })).payload.success, true)
 assert.equal(f.mail.length, 1)
 const proof = await f.request('verifyForgotOTP', { email: f.email, otpCode: f.mail[0].text })
 assert.equal(proof.status, 200)
 assert.match(proof.payload.resetToken, /^[a-f0-9]{64}$/)
 const result = await f.request('resetPassword', {
   email: f.email, newPassword: 'Fixture-Only-Password', resetToken: proof.payload.resetToken
 })
 assert.equal(result.payload.success, true)
 assert.deepEqual(f.writes, [{ id: 'fixture-only', caller: 'auth_reset_password' }])
})

test('an expired recovery code is handled as a retryable flow, without any password write', async () => {
 const f = fixture()
 await f.request('forgotPassword', { email: f.email })
 f.advance(12 * 60_000)
 const result = await f.request('verifyForgotOTP', { email: f.email, otpCode: f.mail[0].text })
 assert.equal(result.status, 400)
 assert.equal(result.payload.code, 'reset_code_invalid')
 assert.equal(f.writes.length, 0)
})

test('iOS signup and login share the server contracts and handle expired verification', () => {
 const login = ios('Features/Authentication/YHUAccessTerminalView.swift')
 const signup = ios('Features/Authentication/YHURegistrationView.swift')
 const backend = server('controllers/authControllers.js')
 assert.match(backend, /exports\.loginUser =[\s\S]*req\.body\?\.identifier/)
 assert.match(backend, /otpExpired:\s*true,\s*verificationRequired:\s*true/)
 assert.match(login, /"\/api\/login"[\s\S]*"identifier": normalized[\s\S]*try session.accept\(reply\)/)
 assert.match(login, /"\/api\/verify-otp"[\s\S]*"otpCode": verificationCode[\s\S]*otpExpired == true[\s\S]*otpExpiresAt = Date\(\)/)
 assert.match(login, /"\/api\/resend-otp"/)
 assert.match(signup, /"\/api\/register"[\s\S]*"profilePhotoDataUrl": photoDataURL[\s\S]*guard reply.verificationRequired == true/)
})

test('iOS recovery uses the returned proof; account change honors a server-directed sign out', () => {
 const recovery = ios('Features/Authentication/YHUPasswordRecoveryView.swift')
 const session = ios('Core/Authentication/YHUSession.swift')
 const native = ios('Core/API/YHUNativeAPI.swift')
 const settings = ios('Features/Settings/YHUSettingsView.swift')
 const backend = server('academyControllers.js')
 assert.match(recovery, /"\/api\/verify-forgot-otp"[\s\S]*reply.resetToken[\s\S]*"\/api\/reset-password"[\s\S]*"resetToken": resetToken/)
 assert.match(recovery, /"reset_proof_invalid"[\s\S]*resetToken = ""[\s\S]*step = \.verify/)
 assert.match(backend, /logoutRequired: true,\s*passwordUpdateUnconfirmed: true/)
 assert.match(native, /for key in \["logoutRequired", "sessionInvalidated", "accountDeleted"\]/)
 assert.match(settings, /"\/api\/academy\/account\/password"[\s\S]*expectedToken: sessionToken[\s\S]*YHUAPI.requiresFreshLogin\(error\)[\s\S]*session.logout\(\)/)
 assert.match(session, /\[401, 410\]\.contains\(apiError.status\) \|\| YHUAPI.requiresFreshLogin\(apiError\)/)
})


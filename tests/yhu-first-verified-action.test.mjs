import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { consumeFirstAction, hasFirstAction, rememberFirstAction } from '../frontend/src/features/dashboard/firstAction.mjs'

const verified = { success: true, token: 'session-a', user: { id: 'member-a' } }

test('verified signup hands off once, within the same session', () => {
  rememberFirstAction(verified, 1000)
  assert.equal(hasFirstAction('session-a', 1001), true)
  assert.equal(consumeFirstAction('session-a', 1001), true)
  assert.equal(hasFirstAction('session-a', 1002), false)
})

test('another session or an expired marker cannot activate the card', () => {
  rememberFirstAction(verified, 1000)
  assert.equal(hasFirstAction('session-b', 1001), false)
  assert.equal(hasFirstAction('', 1001), false)
  assert.equal(consumeFirstAction('session-a', 121000), false)
})

test('failed OTP, missing identity and missing token do not hand off', () => {
  for (const result of [{ ...verified, success: false }, { ...verified, user: {} }, { ...verified, token: '' }]) {
    rememberFirstAction(result, 1000)
    assert.equal(hasFirstAction('session-a', 1001), false)
  }
})

test('only the successful verification route arms Dashboard onboarding', async () => {
  const source = await readFile(new URL('../frontend/src/features/landing/LandingAuthPage.jsx', import.meta.url), 'utf8')
  const login = source.slice(source.indexOf('  const submitLogin'), source.indexOf('  const submitOtp'))
  const otp = source.slice(source.indexOf('  const submitOtp'))
  assert.match(login, /finishAuth[(]/)
  assert.doesNotMatch(login, /rememberFirstAction[(]/)
  assert.match(otp, /response[.]ok && data[?][.]success[\s\S]*?finishAuth[(]\s*data,\s*email,\s*true,/)
  assert.match(source, /afterSignupVerification && destination === '\/dashboard'[)] rememberFirstAction[(]result[)]/)
})

test('first-step buttons reuse the guarded division dispatcher', async () => {
  const source = await readFile(new URL('../frontend/src/features/dashboard/DashboardOverview.jsx', import.meta.url), 'utf8')
  assert.ok(source.includes('onClick={() => openDivision({ access: division })}'))
  assert.ok(source.includes('await verifyDivisionAccess(config.access)'))
  assert.ok(source.includes('onDivisionOpen?.(config.access, state)'))
})

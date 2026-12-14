import { test } from 'node:test'
import assert from 'node:assert/strict'
import { navigateToBadgeCheckout } from '../frontend/src/features/settings/badgeCheckoutNavigation.mjs'
test('uses the current location for verified payment-provider URLs', () => {
  const calls = []
  const location = { assign: url => calls.push(url) }
  navigateToBadgeCheckout('https://checkout.stripe.com/fixture', location)
  navigateToBadgeCheckout('https://pay.oxapay.com/fixture', location)
  assert.deepEqual(calls, ['https://checkout.stripe.com/fixture', 'https://pay.oxapay.com/fixture'])
})
test('rejects missing, relative or insecure destinations without navigating', () => {
  const location = { assign: () => assert.fail('Navigation must not occur') }
  for (const value of ['', '/settings', '//checkout.stripe.com/pay', 'http://checkout.stripe.com/fixture', 'javascript:alert(1)', 'https://u:p@checkout.stripe.com/']) {
    assert.throws(() => navigateToBadgeCheckout(value, location), /checkout link/)
  }
})

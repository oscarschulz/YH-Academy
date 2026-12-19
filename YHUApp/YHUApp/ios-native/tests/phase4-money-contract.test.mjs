import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const app = file => fs.readFileSync(new URL('../YHUApp.swiftpm/' + file, import.meta.url), 'utf8')
const web = file => fs.readFileSync(new URL('../../../../' + file, import.meta.url), 'utf8')
const USD = { currency: 'USD', availableMinor: 791, earnedMinor: 791, reservedMinor: 0,
  paidMinor: 0, heldMinor: 0, payingReferrals: 1, commissionedPayments: 1 }
const id = '12345678-1234-4000-8000-123456789abc'
const form = { requestId: id, amount: '5.10', bankCountry: 'QA Country', bankName: 'QA Test Bank',
  accountName: 'QA Placeholder', accountNumber: 'ABCD0000' }
const controllerCode = web('controllers/referralMoneyControllers.js')

function fixture({loseFirstReply = false} = {}) {
  const saved = new Map(), calls = [], filters = []
  let remaining = USD.availableMinor
  const db = {
    async rpc(name, params) {
      calls.push([name, params])
      if (name === 'yhu_referral_wallet_balance') {
        return { data: { ...USD, availableMinor: remaining, reservedMinor: USD.availableMinor - remaining } }
      }
      assert.equal(name, 'yhu_submit_referral_withdrawal')
      if (saved.has(params.p_request)) return { data: saved.get(params.p_request) }
      if (params.p_amount_minor > remaining) return { data: { error: 'insufficient_balance' } }
      remaining -= params.p_amount_minor
      const record = { id: 'referral_withdrawal_' + params.p_request, currency: 'USD',
        status: 'pending_review', amount: params.p_amount_minor / 100 }
      saved.set(params.p_request, record)
      if (loseFirstReply) { loseFirstReply = false; return { error: new Error('Uncertain response fixture') } }
      return { data: record }
    },
    from(table) {
      assert.equal(table, 'yhu_payment_ledger_records')
      const q = {
        select() { return q },
        eq(k, v) { filters.push([k, v]); return q },
        order() { return q },
        async limit(n) {
          assert.equal(n, 25)
          return { data: [...saved.values()].map(row => ({
            source_document_id: row.id, amount: row.amount, currency: row.currency, status: row.status,
            created_at_source: '2026-12-19T00:00:00Z', accountNumber: 'MUST NOT RETURN'
          })) }
        }
      }
      return q
    }
  }
  const module = { exports: {} }
  vm.runInNewContext(controllerCode, {
    module, exports: module.exports,
    require(name) {
      if (name === '../config/supabaseAdmin') return { yhuSupabaseAdmin: db }
      if (name === '../backend/services/yhuReferralPolicy') return { UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT: 28.12 }
      throw new Error('Unexpected dependency: ' + name)
    }
  })
  async function call(name, body, user = {id:'qa-owner'}) {
    const result = { status: 200, cache: null, body: null }
    const res = {
      set(key, val) { assert.equal(key, 'Cache-Control'); result.cache = val; return res },
      sendStatus(code) { result.status = code; return res },
      status(code) { result.status = code; return res },
      json(value) { result.body = JSON.parse(JSON.stringify(value)); return res }
    }
    await module.exports[name]({ user, body }, res)
    return result
  }
  return { call, calls, filters, count: () => saved.size }
}

test('shared referral route uses owner session, cents and the same request ID on ambiguous retries', async () => {
  const f = fixture({loseFirstReply: true})
  assert.equal((await f.call('requestReferralWithdrawal', form, {})).status, 401)
  assert.equal((await f.call('requestReferralWithdrawal', {...form, amount: 5.10})).status, 400)
  assert.equal((await f.call('requestReferralWithdrawal', {...form, amount: '5.101'})).status, 400)
  assert.equal(f.calls.length, 0)
  assert.equal((await f.call('requestReferralWithdrawal', form)).status, 503)
  const replay = await f.call('requestReferralWithdrawal', form)
  assert.equal(replay.status, 201)
  assert.deepEqual(replay.body.withdrawal, {id:'referral_withdrawal_'+id, currency:'USD', status:'pending_review', amount:5.10})
  assert.equal(f.count(), 1)
  for (const [,p] of f.calls) {
    assert.equal(p.p_uid, 'qa-owner')
    assert.equal(p.p_request, id)
    assert.equal(p.p_amount_minor, 510)
  }
  const history = await f.call('getReferralMoney')
  assert.equal(history.cache, 'private, no-store')
  assert.equal(history.body.balance.availableMinor, 281)
  assert.equal(history.body.balance.reservedMinor, 510)
  assert.equal(history.body.commissionRatePercent, 28.12)
  assert.ok(!Object.hasOwn(history.body.withdrawals[0], 'accountNumber'))
  assert.ok(f.filters.some(([key,value]) => key === 'receiver_uid' && value === 'qa-owner'))
  assert.ok(f.filters.some(([key,value]) => key === 'source_feature' && value === 'universe_referral_withdrawal'))
})

test('native referral money does not use the universal withdrawal route and saves no bank fields', () => {
  const wallet = app('Features/Wallet/YHUWalletView.swift')
  const model = app('Features/Wallet/YHUReferralMoneyStore.swift')
  assert.match(wallet, /\("referral-money", "Referral Money"\)/)
  assert.match(wallet, /else if store.loaded/)
  assert.match(model, /let endpoint = "\/api\/payouts\/referral-money"/)
  assert.match(model, /YHUAPI.requestObject\(Self.endpoint \+ "\/withdrawals", method: "POST",\s+json: body, expectedToken: current\)/)
  assert.doesNotMatch(model, /payouts\/withdrawal-requests/)
  assert.match(model, /fresh.withdrawals.contains\(where: \{ \$0.id == id \}\)/)
  assert.match(model, /"\/api\/payouts\/my-ledger\/" \+ id, expectedToken: current/)
  assert.match(model, /let requestID = savedID \?\? UUID\(\).uuidString.lowercased\(\)/)
  assert.match(model, /UserDefaults.standard.set\(requestID, forKey: key\)/)
  assert.doesNotMatch(model, /UserDefaults\.standard\.set\((?:body|fields|draft)/)
  assert.match(model, /receipt.amount == Decimal\(minor\) \/ Decimal\(100\)/)
})

test('current badge contract requires canonical active paid Apple badge and keeps unverified purchases pending', () => {
  const code = app('Features/Settings/YHUAppleBadgePurchases.swift')
  const network = app('Core/API/YHUNativeAPI.swift')
  const backend = web('controllers/paymentControllers.js')
  assert.match(network, /failure\["serverCode"\] = code/)
  assert.match(backend, /code: 'revenuecat_entitlement_inactive'/)
  assert.match(code, /issue.userInfo\["serverCode"\] as\? String\) == "revenuecat_entitlement_inactive"/)
  assert.match(code, /badge\["division"\] as\? String\) == division,[\s\S]*badge\["provider"\] as\? String\) == "apple",[\s\S]*badge\["paymentStatus"\] as\? String\) == "paid"/)
  assert.match(code, /UserDefaults.standard.set\(true, forKey: key\)[\s\S]*sync\(division, userID: userID, token: token, expectedPlan: option.id\)[\s\S]*UserDefaults.standard.removeObject\(forKey: key\)/)
  assert.match(code, /"monthly", "lifetime"/)
  assert.match(app('Features/Federation/YHUFederationApplePurchase.swift'), /releaseEnabled = false/)
})

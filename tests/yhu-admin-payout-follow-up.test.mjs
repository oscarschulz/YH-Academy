import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const source = readFileSync(new URL('routes/admin-auth-routes.js', root), 'utf8')
const ui = readFileSync(new URL('frontend/src/features/admin/AdminEconomyReportsView.jsx', root), 'utf8')
const plain = value => JSON.parse(JSON.stringify(value))

function section(source, start, end) {
  const a = source.indexOf(start)
  const b = source.indexOf(end, a)
  assert.ok(a >= 0 && b > a)
  return source.slice(a, b)
}

function fixture({ patron = false, ledgerFail = false, patronFail = false, notificationMirrorFail = false } = {}) {
  const calls = []
  const ledger = {
    id: 'qa-payout', status: 'processing', receiverUid: 'qa-recipient',
    sourceDivision: patron ? 'plaza' : 'universe',
    sourceFeature: patron ? 'plaza_patron_commission' : 'universe_referral_withdrawal',
    sourceRecordId: 'qa-outcome', amount: 10, currency: 'USD',
    metadata: patron ? {
      patronId: 'qa-recipient', patronPayoutRecordId: 'qa-patron-payout',
      outcomeId: 'qa-outcome', recommendationId: 'qa-recommendation',
      amountVerificationStatus: 'verified_by_admin',
    } : {},
  }
  let notices = []
  const userRef = {
    get: async () => ({ exists: true, data: () => ({ inProductReviewNotifications: notices }) }),
    set: async patch => { notices = patch.inProductReviewNotifications; calls.push('notice') },
  }
  let handler
  runInNewContext(section(source, 'function buildAdminEconomyNotification(', "apiRouter.post('/api/admin/economy/payments/") +
    section(source, "apiRouter.post('/api/admin/economy/payouts/:payoutId/status'", 'const USER_REVIEW_NOTIFICATION_LIMIT'), {
    apiRouter: { post: (_route, _gate, callback) => { handler = callback } },
    requireAdminSession() {}, cleanText: x => String(x ?? '').trim(), toNumber: (x, d) => Number(x ?? d), roundAdminMoney: Number,
    firestore: { collection: () => ({ doc: () => userRef }) }, ADMIN_ECONOMY_NOTIFICATION_LIMIT: 50,
    syncAdminYhuUserToSupabase: async () => notificationMirrorFail ? null : { id: 'qa-recipient' },
    paymentLedgerRepo: {
      getPayoutRecordById: async () => ledger,
      updatePayoutRecordStatus: async (_id, input) => {
        calls.push('ledger')
        if (ledgerFail) throw Object.assign(new Error('Transition refused'), { statusCode: 409 })
        return { ...ledger, status: input.status, providerPaymentId: input.providerPaymentId }
      },
    },
    plazaPatronSupabaseRepo: {
      updatePayoutRecord: async () => { calls.push('patron'); if (patronFail) throw new Error('Not found'); return { id: 'qa-patron' } },
      updateIntroOutcomeRecord: async () => { calls.push('outcome'); return { id: 'qa-outcome' } },
    },
    console: { warn() {}, error() {} },
  })

  const call = async (body = { status: 'paid', providerPaymentId: 'fixture-reference' }) => {
    let status = 200, result
    const response = { status(code) { status = code; return this }, json(value) { result = plain(value); return this } }
    await handler({ params: { payoutId: ledger.id }, body, adminSession: { username: 'qa-admin' } }, response)
    return { status, result }
  }
  return { call, calls, notices: () => notices }
}

test('payout ledger rejection stays 409 and creates no follow-up effects', async () => {
  const f = fixture({ patron: true, ledgerFail: true })
  const response = await f.call()
  assert.equal(response.status, 409)
  assert.equal(response.result.success, false)
  assert.deepEqual(f.calls, ['ledger'])
})

test('after canonical save, failed Patron sync and notice mirror remain separate from successful outcome', async () => {
  const f = fixture({ patron: true, patronFail: true, notificationMirrorFail: true })
  const { status, result } = await f.call()
  assert.equal(status, 200)
  assert.equal(result.success, true)
  assert.equal(result.payout.status, 'paid')
  assert.equal(result.payout.providerPaymentId, 'fixture-reference')
  assert.deepEqual(result.followUp, {
    patronPayout: 'not_confirmed', patronOutcome: 'confirmed', memberNotification: 'not_confirmed',
  })
  assert.deepEqual(f.calls, ['ledger', 'patron', 'outcome', 'notice'])
  assert.equal(f.notices()[0].id, 'payout_paid_qa-payout')
})

test('successful ordinary ledger update leaves Patron not applicable and notice ID stays stable', async () => {
  const f = fixture()
  const first = await f.call()
  assert.deepEqual(first.result.followUp, {
    patronPayout: 'not_applicable', patronOutcome: 'not_applicable', memberNotification: 'confirmed',
  })
  await f.call()
  assert.deepEqual(Array.from(f.notices(), n => n.id), ['payout_paid_qa-payout'])
})

function uiFixture({ result, snapshot, postError } = {}) {
  let posted = 0, refreshed = 0
  const api = runInNewContext(section(ui, 'async function postAndVerify(', 'function Economy(') + '\n;({postAndVerify,payoutSavedMessage})', {
    adminFetchJson: async () => { posted++; if (postError) throw postError; return result },
    getAdminBootstrap: async () => { if (snapshot instanceof Error) throw snapshot; return snapshot },
  })
  const execute = (verify, receipt) => api.postAndVerify(
    '/fixture', {}, verify, () => { refreshed++ }, receipt,
  )
  return { ...api, execute, counts: () => [posted, refreshed] }
}

test('confirmed payout with an unconfirmed follow-up is reported saved, without automatic retry', async () => {
  const f = uiFixture({
    snapshot: { state: {} },
    result: { success: true, payout: { status: 'paid' }, followUp: { memberNotification: 'not_confirmed' } },
  })
  const outcome = await f.execute(() => true, () => true)
  const msg = f.payoutSavedMessage('Payout ledger saved as paid.', outcome)
  assert.match(msg, /Not confirmed: member notification/)
  assert.match(msg, /were not automatically retried/)
  assert.match(msg, /Do not resend funds/)
  assert.deepEqual(f.counts(), [1, 1])
})

test('fresh read failure or mismatch is not an unsaved error given a matching canonical receipt', async () => {
  for (const snapshot of [new Error('read unavailable'), { state: {} }]) {
    const f = uiFixture({ snapshot, result: { success: true, payout: { id: 'qa-payout', status: 'paid', providerPaymentId: 'ref' } } })
    const outcome = await f.execute(() => false, data =>
      data.success === true && data.payout.providerPaymentId === 'ref',
    )
    assert.equal(outcome.verified, false)
    assert.match(f.payoutSavedMessage('Payout ledger saved as paid.', outcome), /could not independently confirm/)
    assert.deepEqual(f.counts(), [1, 1])
  }
})

test('failed POST preserves actionable errors, never fabricates a receipt or repeats the request', async () => {
  const f = uiFixture({ postError: Object.assign(new Error('Transition refused'), { status: 409 }) })
  await assert.rejects(f.execute(() => true, () => true), { status: 409, message: /Check the live record before retrying/ })
  assert.deepEqual(f.counts(), [1, 0])
  const g = uiFixture({ result: { success: true, payout: { providerPaymentId: 'different-ref' } }, snapshot: { state: {} } })
  await assert.rejects(g.execute(() => false, data => data.payout.providerPaymentId === 'ref'), /Inspect the original Admin Panel/)
  assert.deepEqual(g.counts(), [1, 1])
})

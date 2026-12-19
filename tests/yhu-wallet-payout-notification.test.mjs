import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import {
  normalizeWalletPayoutId, payoutIdFromNotification, walletPayoutPath, walletPath,
} from '../frontend/src/app/memberNavigation.js'

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const plain = value => JSON.parse(JSON.stringify(value))

test('new and exact historical payout statuses link to Payout History without reclassifying payment or referral-credit alerts', () => {
  const payout = 'payout_member_record';
  assert.equal(payoutIdFromNotification('payout', payout), payout)
  for (const status of ['approved', 'processing', 'paid', 'rejected', 'failed']) {
    assert.equal(payoutIdFromNotification('wallet', payout, 'payout_' + status + '_' + payout), payout)
  }
  assert.equal(payoutIdFromNotification('wallet', payout, 'payout_paid_other-record'), '')
  assert.equal(payoutIdFromNotification('wallet', 'pay_plaza_1', 'wallet_plaza_paid_pay_plaza_1'), '')
  assert.equal(payoutIdFromNotification('wallet', payout, 'universe_referral_reward_' + payout), '')
  assert.equal(payoutIdFromNotification('wallet', payout, 'payout_notice'), '')
  assert.equal(payoutIdFromNotification('wallet', payout), '')
  assert.equal(normalizeWalletPayoutId('..'), '')
  assert.equal(normalizeWalletPayoutId('x'.repeat(241)), '')
  assert.equal(normalizeWalletPayoutId('a/b'), '')
  const path = walletPayoutPath('payout:example')
  const params = new URL(path, 'https://example.com').searchParams
  assert.equal(params.get('workspace'), 'wallet')
  assert.equal(params.get('payoutId'), 'payout:example')
  assert.equal(walletPath('?payoutId=' + payout), '/dashboard?payoutId=' + payout + '&workspace=wallet')

  const dashboard = read('frontend/src/features/dashboard/DashboardPage.jsx')
  assert.match(dashboard, /navigate\(walletPayoutPath\(payoutId\)\)/)
  assert.match(dashboard, /payoutFocusId=\{activeWorkspace\.payoutId/)
  assert.match(dashboard, /payoutFocusKey=\{location\.key\}/)
  const wallet = read('frontend/src/features/wallet/WalletWorkspace.jsx')
  assert.match(wallet, /activeTab = payoutFocusId \? 'payout-history'/)
  assert.match(wallet, /record\.id === highlightedId \? highlightedRef/)
  assert.match(wallet, /\[focusedPayout, \.\.\.\(snapshot\.payouts \|\| \[\]\)\.filter\(record => record\.id !== focusedPayout\.id\)/)

  const admin = read('routes/admin-auth-routes.js')
  assert.match(admin, /payout_\$\{updatedPayout\.status\}_\$\{updatedPayout\.id\}[\s\S]*?target:\s*'wallet',\s*targetId:\s*updatedPayout\.id/)
  assert.match(admin, /wallet_plaza_paid_\$\{updatedPayment\.id\}[\s\S]*?target: 'wallet',\s*targetId: updatedPayment\.id/)
})

test('owner-scoped read finds exact payout outside history and returns only display fields, including referral withdrawals', async () => {
  const repo = read('backend/repositories/paymentLedgerSupabaseRepo.js')
  const section = repo.slice(repo.indexOf('async function findPayoutSummaryForUser('), repo.indexOf('async function listAdminPayoutRecords('))
  const rows = [{
    record_type: 'payout', receiver_uid: 'owner-qa', source_document_id: 'historic-121',
    source_division: 'universe', source_feature: 'universe_referral_withdrawal',
    method: 'local_bank', provider: 'manual', amount: 52.5, currency: 'USD', status: 'processing',
    data: { accountNumber: 'SYNTHETIC-NOT-AN-ACCOUNT', adminNote: 'fixture-only' },
  }, {
    record_type: 'payment', receiver_uid: 'owner-qa', source_document_id: 'payment-qa',
  }]
  const observed = []
  let fail = false
  const yhuSupabaseAdmin = { from(table) {
    observed.push(table)
    const filters = {}
    let columns = []
    return {
      select(names) { columns = names.split(','); observed.push(columns); return this },
      eq(key, value) { filters[key] = value; return this },
      async maybeSingle() {
        observed.push(filters)
        const row = rows.find(candidate => Object.entries(filters).every(([key, value]) => candidate[key] === value))
        return fail ? { error: { message: 'fixture-error' } } :
          { data: row ? Object.fromEntries(columns.map(key => [key, row[key]])) : null }
      }
    }
  }}
  const cleanText = value => String(value ?? '').trim()
  const findPayoutSummaryForUser = runInNewContext(section + '\nfindPayoutSummaryForUser', {
    TABLE: 'fixture', yhuSupabaseAdmin, cleanText, normalizePayoutMethod: cleanText,
    normalizePaymentProvider: cleanText, normalizeCurrency: cleanText, normalizePayoutStatus: cleanText,
    toNumber: Number,
  })
  const controller = read('controllers/paymentControllers.js')
  const handler = runInNewContext(controller.slice(controller.indexOf('async function getMyPayoutSummary('), controller.indexOf('async function listMyPayouts(')) + '\ngetMyPayoutSummary', {
    getViewer: req => ({ id: req.user?.id || '' }), cleanText,
    paymentLedgerRepo: { findPayoutSummaryForUser },
  })
  const call = async (id, payoutId) => {
    const result = { status: 200, headers: {} }
    await handler({ user: { id }, params: { payoutId } }, {
      set(key, value) { result.headers[key] = value; return this },
      status(code) { result.status = code; return this },
      json(body) { result.body = plain(body); return this },
    })
    return result
  }

  const matched = await call('owner-qa', 'historic-121')
  assert.equal(matched.status, 200)
  assert.equal(matched.headers['Cache-Control'], 'private, no-store')
  assert.deepEqual(matched.body, { success: true, payout: {
    id: 'historic-121', sourceDivision: 'universe', sourceFeature: 'universe_referral_withdrawal',
    method: 'local_bank', provider: 'manual', amount: 52.5, currency: 'USD', status: 'processing',
  }})
  assert.deepEqual(plain(observed[2]), { record_type: 'payout', receiver_uid: 'owner-qa', source_document_id: 'historic-121' })
  assert.equal(observed[1].includes('data'), false)
  assert.deepEqual(await call('other-qa', 'historic-121'), await call('owner-qa', 'does-not-exist'))
  assert.equal((await call('owner-qa', 'payment-qa')).status, 404)
  assert.equal((await call('owner-qa', '..')).status, 404)
  assert.equal((await call('', 'historic-121')).status, 401)
  fail = true
  assert.equal((await call('owner-qa', 'historic-121')).status, 503)
  assert.match(read('routes/apiRoutes.js'), /router\.get\('\/payouts\/my-ledger\/:payoutId', auth, paymentControllers\.getMyPayoutSummary\)/)
})

test('Wallet ignores an old lookup even if its response arrives after the next one; exact ID, unavailable and retry are distinct', async () => {
  const source = read('frontend/src/features/wallet/walletApi.js')
  const code = source.slice(source.indexOf('export async function fetchWalletPayoutSummary('), source.indexOf('export function requestWalletWithdrawal(')).replaceAll('export ', '')
  const pending = []
  const { watchWalletPayoutSummary } = runInNewContext(code + '\n({ watchWalletPayoutSummary })', {
    AbortController, encodeURIComponent, apiFetch: (url, options) => new Promise((resolve, reject) => {
      pending.push({ url, options, resolve, reject })
    }),
  })
  const seen = []
  const use = id => watchWalletPayoutSummary(id, data => seen.push(plain(data)))
  const settle = () => new Promise(resolve => setImmediate(resolve))
  const cancel = use('historic-121')
  cancel()
  assert.equal(pending[0].options.signal.aborted, true)
  use('current-123')
  assert.equal(pending[1].url, '/api/payouts/my-ledger/current-123')
  pending[1].resolve({ payout: { id: 'current-123' } })
  pending[0].resolve({ payout: { id: 'historic-121' } })
  await settle()
  assert.deepEqual(seen, [{ id: 'current-123', status: 'found', record: { id: 'current-123' } }])

  use('unavailable')
  pending[2].reject({ status: 404 })
  use('retryable')
  pending[3].reject({ status: 503 })
  use('expected')
  pending[4].resolve({ payout: { id: 'a-different-record' } })
  await settle()
  assert.deepEqual(seen.slice(1), [
    { id: 'unavailable', status: 'missing' },
    { id: 'retryable', status: 'error' },
    { id: 'expected', status: 'error' },
  ])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const frontendRequire = createRequire(new URL('../frontend/package.json', import.meta.url))
const React = frontendRequire('react')
const { renderToStaticMarkup } = frontendRequire('react-dom/server')
const { transformWithOxc } = await import(pathToFileURL(frontendRequire.resolve('vite')))
const moduleUrl = new URL('../frontend/src/features/admin/AdminEconomyReportsView.jsx', import.meta.url)
const source = readFileSync(moduleUrl, 'utf8')
  .replace(/^import .+\r?\n/gm, '')
  .replace('export default function AdminEconomyReportsView', 'function AdminEconomyReportsView')
const { code } = await transformWithOxc(source, 'AdminEconomyReportsView.jsx', { jsx: { runtime: 'classic' } })

const prepare = new Function('React', 'useMemo', 'useState',
  'AdminFilterMenu', 'AdminRowActionMenu', 'adminFetchJson', 'getAdminBootstrap',
  code + '\nreturn AdminEconomyReportsView')

test('Admin Economy renders a masked processing referral payout without opening its bank details', () => {
  let adminRequests = 0
  const View = prepare(React, React.useMemo, React.useState,
    ({ children }) => children, () => null,
    () => { adminRequests++; throw new Error('Unexpected admin request') },
    () => { throw new Error('Unexpected bootstrap request') })

  const render = status => renderToStaticMarkup(React.createElement(View, {
    view: 'economy',
    refresh: () => {},
    state: {
      paymentLedger: [],
      payoutLedger: [{
        id: 'fixture-local', sourceFeature: 'universe_referral_withdrawal',
        status, method: 'local_bank', bankName: 'Fixture Bank',
        accountNumberMasked: 'MASKED', amount: 1, currency: 'USD'
      }],
    },
  }))

  const processing = render('processing')
  assert.match(processing, /View bank details/)
  assert.match(processing, /Fixture Bank MASKED/)
  assert.doesNotMatch(processing, /Hide bank details/)
  assert.doesNotMatch(render('pending_review'), /View bank details/)
  assert.equal(adminRequests, 0)
})

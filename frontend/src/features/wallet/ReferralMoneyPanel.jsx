import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from '../../services/api/apiClient'
import { formatMoney, statusLabel } from './walletUtils'

const emptyForm = { amount: '', bankCountry: '', bankName: '', accountName: '', accountNumber: '' }
const endpoint = '/api/payouts/referral-money'
const usd = minor => formatMoney((Number(minor) || 0) / 100, 'USD')

export default function ReferralMoneyPanel() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [locked, setLocked] = useState(false)
  const [busy, setBusy] = useState(false)
  const request = useRef(null)
  const inFlight = useRef(false)
  const load = useCallback(async signal => {
    try {
      const result = await apiFetch(endpoint, { method: 'GET', signal })
      setData(result)
      if (!request.current) setError('')
    } catch (problem) {
      if (problem.name !== 'AbortError') setError(problem.message || 'Could not load Referral Money.')
    }
  }, [])
  useEffect(() => {
    const request = new AbortController()
    load(request.signal)
    return () => request.abort()
  }, [load])
  const update = field => event => setForm(previous => ({ ...previous, [field]: event.target.value }))
  const submit = async event => {
    event.preventDefault()
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    setConfirmation('')
    try {
      if (!request.current) request.current = { ...form, requestId: crypto.randomUUID() }
      await apiFetch(endpoint + '/withdrawals', { method: 'POST', body: JSON.stringify(request.current) })
      request.current = null
      setLocked(false)
      setForm(emptyForm)
      setConfirmation('Withdrawal request submitted for review. No funds have been sent yet.')
      await load()
    } catch (problem) {
      if ([400, 401, 403, 409].includes(problem.status)) {
        request.current = null
        setLocked(false)
      } else {
        setLocked(Boolean(request.current))
      }
      setError(problem.message || 'Could not submit the request.')
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }
  const balance = data?.balance
  const usdAvailable = Number(balance?.availableMinor || 0) / 100
  return (
    <section className="yhu-wallet-panel" aria-labelledby="yhu-referral-money-title">
      <header className="yhu-referral-money-intro">
        <div className="yhu-referral-money-intro-copy">
          <h2 id="yhu-referral-money-title">Referral Money</h2>
          <p>Earn <strong>{data?.commissionRatePercent ?? 28.12}%</strong> on eligible referral purchases. Referral earnings are separate from your regular wallet.</p>
        </div>
        <a className="yhu-referral-money-link" href="/dashboard?workspace=referral">
          <span>View Paying Referrals and activity</span><span aria-hidden="true">→</span>
        </a>
      </header>
      {error && <p role="alert">{error}</p>}
      {confirmation && <p role="status">{confirmation}</p>}
      {!balance && !error && <p role="status">Loading referral balance…</p>}
      {balance && <>
        <div className="yhu-wallet-stats">
          <article className="yhu-wallet-stat-card"><span>Paying Referrals (USD)</span><strong>{balance.payingReferrals ?? 0}</strong></article>
          <article className="yhu-wallet-stat-card"><span>Total Earned (USD)</span><strong>{usd(balance.earnedMinor)}</strong></article>
          <article className="yhu-wallet-stat-card is-primary"><span>Available to Withdraw</span><strong>{usd(balance.availableMinor)}</strong></article>
          <article className="yhu-wallet-stat-card"><span>Pending Withdrawals</span><strong>{usd(balance.reservedMinor)}</strong></article>
          {Number(balance.heldMinor || 0) > 0 && <article className="yhu-wallet-stat-card"><span>Held for Payment Review</span><strong>{usd(balance.heldMinor)}</strong></article>}
          <article className="yhu-wallet-stat-card"><span>Paid Out</span><strong>{usd(balance.paidMinor)}</strong></article>
        </div>
        <h3>Request a referral withdrawal</h3>
        <p>USD bank transfer requests are reviewed before any money is sent.</p>
        {usdAvailable <= 0 && !locked ? <p>No referral balance available to withdraw.</p> :
          <form className="yhu-referral-withdrawal-form" onSubmit={submit}>
            <fieldset disabled={busy || locked}>
              <label>Amount (USD)<input type="number" inputMode="decimal" min="0.01" step="0.01" max={usdAvailable} required value={form.amount} onChange={update('amount')} /></label>
              <label>Bank Country<input required minLength={2} maxLength={80} autoComplete="off" value={form.bankCountry} onChange={update('bankCountry')} /></label>
              <label>Bank Name<input required minLength={2} maxLength={120} autoComplete="off" value={form.bankName} onChange={update('bankName')} /></label>
              <label>Account Holder<input required minLength={2} maxLength={120} autoComplete="off" value={form.accountName} onChange={update('accountName')} /></label>
              <label>Account Number or IBAN<input required minLength={4} maxLength={40} autoComplete="off" value={form.accountNumber} onChange={update('accountNumber')} /></label>
            </fieldset>
            <button className="btn-secondary" disabled={busy} type="submit">{busy ? 'Submitting…' : locked ? 'Retry same request' : 'Submit Withdrawal Request'}</button>
          </form>}
        <h3>Referral Withdrawal History</h3>
        {data.withdrawals?.length ? <ul>{data.withdrawals.map(row => <li key={row.id}>{formatMoney(row.amount, row.currency)} · {statusLabel(row.status)} · {new Date(row.createdAt).toLocaleDateString()}</li>)}</ul> :
          <p>No referral withdrawals yet.</p>}
      </>}
    </section>
  )
}

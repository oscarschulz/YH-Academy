import { useState } from 'react'
import { apiFetch } from '../../services/api/apiClient'

export default function StripeBadgeReturnStatus({ onSynced }) {
  const [canSync, setCanSync] = useState(false)
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')
  const params = new URLSearchParams(window.location.search)
  const division = params.get('division')
  const payment = params.get('payment') || ''
  if (params.get('badge_checkout') !== 'stripe-success' || !['academy', 'federation'].includes(division) || !/^[a-zA-Z0-9_-]{1,180}$/.test(payment)) return null

  async function check() {
    setChecking(true)
    setMessage('')
    setCanSync(false)
    try {
      const result = await apiFetch('/api/payments/badges/' + division + '/stripe-checkout-status?payment=' + encodeURIComponent(payment))
      if (result?.paid === true) {
        setCanSync(true)
        setMessage('Stripe confirms this checkout was paid. You can sync the existing badge without paying again.')
      } else {
        setMessage('Stripe has not confirmed this checkout as paid. If your card was charged, contact YHU support before trying again.')
      }
    } catch {
      setMessage('This Stripe checkout could not be verified. If you already submitted payment, do not pay again. Contact YHU support.')
    } finally {
      setChecking(false)
    }
  }

  async function sync() {
    setChecking(true)
    try {
      const result = await apiFetch('/api/payments/badges/' + division + '/sync-paid-stripe-checkout', {
        method: 'POST',
        body: JSON.stringify({ payment })
      })
      if (result?.active !== true) throw Error('The badge is not active yet.')
      setCanSync(false)
      const until = result.expiresAt ? new Date(result.expiresAt).toLocaleDateString() : ''
      setMessage(until ? 'Your badge is active until ' + until + '. No new payment was made.' : 'Your badge is active. No new payment was made.')
      if (onSynced) await onSynced().catch(() => {})
    } catch (error) {
      setMessage(error?.message || 'The badge could not be synced. Do not pay again.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <section aria-label="Stripe badge payment status">
      <button className="btn-secondary" type="button" onClick={check} disabled={checking}>
        {checking ? 'Checking Stripe…' : 'Check Stripe payment'}
      </button>
      {canSync && <button className="btn-secondary" type="button" disabled={checking} onClick={sync}>Sync paid badge</button>}
      {message && <p role="status">{message}</p>}
    </section>
  )
}

import { useState } from 'react'
import { apiFetch } from '../../services/api/apiClient'

export default function StripeBadgeReturnStatus() {
  const [checking, setChecking] = useState(false)
  const [message, setMessage] = useState('')
  const params = new URLSearchParams(window.location.search)
  const division = params.get('division')
  const payment = params.get('payment') || ''
  if (params.get('badge_checkout') !== 'stripe-success' || !['academy', 'federation'].includes(division) || !/^[a-zA-Z0-9_-]{1,180}$/.test(payment)) return null

  async function check() {
    setChecking(true)
    setMessage('')
    try {
      const result = await apiFetch('/api/payments/badges/' + division + '/stripe-checkout-status?payment=' + encodeURIComponent(payment))
      if (result?.paid === true) {
        setMessage('Stripe confirms this checkout was paid. Do not pay again. If your badge is still pending, contact YHU support.')
      } else {
        setMessage('Stripe has not confirmed this checkout as paid. If your card was charged, contact YHU support before trying again.')
      }
    } catch {
      setMessage('This Stripe checkout could not be verified. If you already submitted payment, do not pay again. Contact YHU support.')
    } finally {
      setChecking(false)
    }
  }

  return (
    <section aria-label="Stripe badge payment status">
      <button className="btn-secondary" type="button" onClick={check} disabled={checking}>
        {checking ? 'Checking Stripe…' : 'Check Stripe payment'}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  )
}

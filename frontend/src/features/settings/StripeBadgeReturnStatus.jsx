import { useEffect, useRef, useState } from 'react'
import { apiFetch } from '../../services/api/apiClient'

const pendingRequests = new Map()
const retryDelays = [0, 1500, 3500]

async function confirmStripeBadge(division, payment, sessionId) {
  for (const delay of retryDelays) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
    try {
      const result = await apiFetch('/api/payments/badges/' + division + '/sync-paid-stripe-checkout', {
        method: 'POST',
        body: JSON.stringify({ payment, ...(sessionId ? { sessionId } : {}) }),
      })
      if (result?.active === true) return result
      throw Error('Badge not active yet')
    } catch (error) {
      if (delay === retryDelays.at(-1) || ![409, 503].includes(error?.status)) throw error
    }
  }
}

function requestBadgeConfirmation(division, payment, sessionId) {
  const key = JSON.stringify([division, payment, sessionId])
  if (pendingRequests.has(key)) return pendingRequests.get(key)
  const task = confirmStripeBadge(division, payment, sessionId).finally(() => pendingRequests.delete(key))
  pendingRequests.set(key, task)
  return task
}

export function readStripeBadgeReturn(search) {
  const params = new URLSearchParams(search)
  const division = params.get('division')
  const payment = params.get('payment') || ''
  const sessionId = params.get('session_id') || ''
  const billingPlan = params.get('billingPlan')
  if (params.get('badge_checkout') !== 'stripe-success' ||
    !['academy', 'federation'].includes(division) ||
    !/^[a-zA-Z0-9_-]{1,180}$/.test(payment) ||
    (sessionId && !/^cs_(test|live)_[A-Za-z0-9_]{1,200}$/.test(sessionId))) return null
  return { division, payment, sessionId, billingPlan }
}

export default function StripeBadgeReturnStatus({ onSynced }) {
  const params = readStripeBadgeReturn(window.location.search)
  const { division, payment, sessionId, billingPlan } = params || {}
  const automatic = Boolean(division && (!billingPlan || billingPlan === 'monthly'))
  const [outcome, setOutcome] = useState(null)
  const onSyncedRef = useRef(onSynced)
  useEffect(() => { onSyncedRef.current = onSynced }, [onSynced])

  useEffect(() => {
    if (!automatic) return
    let current = true
    requestBadgeConfirmation(division, payment, sessionId).then(async (result) => {
      if (!current) return
      setOutcome({ result })
      await onSyncedRef.current?.({ silent: true })
    }).catch(() => {
      if (current) setOutcome((value) => value?.result ? value : { result: null })
    })
    return () => { current = false }
  }, [automatic, division, payment, sessionId])

  if (!params) return null

  const checking = automatic && !outcome
  const result = automatic && !checking ? outcome?.result : null
  const until = result?.expiresAt ? new Date(result.expiresAt).toLocaleDateString() : ''
  let message = 'Stripe checkout returned. This badge activates after payment confirmation. If you already paid, do not purchase again.'
  if (automatic) {
    message = checking
      ? 'Confirming your Stripe payment and activating your badge…'
      : result
        ? `Your badge is active${until ? ' until ' + until : ''}. No new payment was made.`
        : 'Your badge has not been confirmed yet. If you already paid, refresh this page or contact YHU support. Do not purchase again.'
  }
  return (
    <section aria-label="Stripe badge payment status" aria-busy={checking}>
      <p role="status">{message}</p>
    </section>
  )
}

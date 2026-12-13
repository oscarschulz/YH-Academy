import { useEffect, useRef, useState } from 'react'
import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import { planDivision, planKey } from './settingsUtils.js'

const pendingRequests = new Map()
const retryDelays = [0, 1000, 2500, 5000]
const wait = (delay) => new Promise((resolve) => setTimeout(resolve, delay))
const currentSession = (token) => token === getStoredAuthToken()

export function readBadgeCheckoutReturn(search) {
  const params = new URLSearchParams(search)
  const marker = params.get('badge_checkout')
  const provider = marker === 'stripe-success' ? 'stripe' : marker === 'oxapay-success' ? 'oxapay' : ''
  const division = params.get('division')
  const payment = params.get('payment') || ''
  const sessionId = params.get('session_id') || ''
  const billingPlan = params.get('billingPlan')
  if (!provider || !['academy', 'federation'].includes(division) ||
    !/^[a-zA-Z0-9_-]{1,180}$/.test(payment) ||
    (billingPlan && !['monthly', 'one_time', 'lifetime'].includes(billingPlan)) ||
    (sessionId && !/^cs_(test|live)_[A-Za-z0-9_]{1,200}$/.test(sessionId))) return null
  return { provider, division, payment, sessionId }
}

function isCurrentBadgePlan(item, checkout) {
  return planKey(item) === 'verified_badge' && planDivision(item) === checkout.division &&
    item?.paymentLedgerId === checkout.payment && item?.provider === checkout.provider
}

function findActiveBadgePlan(snapshot, checkout) {
  return snapshot?.paymentPlans?.find(item => isCurrentBadgePlan(item, checkout) && item.active === true)
}

export function showConfirmedBadgeReturn(item, confirmation, checkout) {
  if (!confirmation || checkout?.provider !== 'stripe' ||
    confirmation.token !== getStoredAuthToken() ||
    checkout.payment !== confirmation.payment || checkout.division !== confirmation.division ||
    !isCurrentBadgePlan(item, checkout) || item.active === true ||
    !['checkout_started', 'pending_payment', 'verification_required', 'not_active', ''].includes(item.status || '') ||
    ['cancelled', 'canceled', 'expired', 'failed', 'refunded', 'disputed', 'revoked'].includes(item.paymentStatus) ||
    (confirmation.expiresAt && Date.parse(confirmation.expiresAt) <= Date.now())) return item
  // This is the authenticated reconciliation result for the exact current payment.
  // Hold renewal controls until the canonical Settings row has caught up.
  return { ...item, active: true, status: 'active', expiresAt: confirmation.expiresAt, canStopRenewal: false }
}

function requestBadgeConfirmation({ division, payment, sessionId }, token) {
  const key = JSON.stringify([token, division, payment, sessionId])
  if (pendingRequests.has(key)) return pendingRequests.get(key)
  const task = (async () => {
    for (let i = 0; i < retryDelays.length; i++) {
      if (retryDelays[i]) await wait(retryDelays[i])
      if (!currentSession(token)) return null
      try {
        const result = await apiFetch('/api/payments/badges/' + division + '/sync-paid-stripe-checkout', {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          body: JSON.stringify({ payment, ...(sessionId ? { sessionId } : {}) }),
        })
        if (result?.active === true && typeof result.expiresAt === 'string' &&
          (!result.expiresAt || Date.parse(result.expiresAt) > Date.now())) return result
      } catch (error) {
        if (![409, 503].includes(error?.status) && error?.name !== 'TimeoutError') throw error
      }
    }
    return null
  })().finally(() => pendingRequests.delete(key))
  pendingRequests.set(key, task)
  return task
}

export default function StripeBadgeReturnStatus({ onSynced, onConfirmed }) {
  const { provider, division, payment, sessionId } = readBadgeCheckoutReturn(window.location.search) || {}
  const [attempt, setAttempt] = useState(0)
  const [outcome, setOutcome] = useState(null)
  const onSyncedRef = useRef(onSynced)
  const onConfirmedRef = useRef(onConfirmed)
  useEffect(() => { onSyncedRef.current = onSynced; onConfirmedRef.current = onConfirmed }, [onSynced, onConfirmed])

  useEffect(() => {
    if (!provider) return
    let current = true
    const token = getStoredAuthToken()
    const checkout = { provider, division, payment, sessionId }
    const stillCurrent = () => current && currentSession(token)
    async function sync() {
      const result = provider === 'stripe'
        ? await requestBadgeConfirmation(checkout, token).catch(() => null)
        : null
      if (!stillCurrent()) return
      if (result) {
        onConfirmedRef.current?.({ token, division, payment, expiresAt: result.expiresAt })
      }

      for (const delay of retryDelays) {
        if (delay) await wait(delay)
        if (!stillCurrent()) return
        const snapshot = await onSyncedRef.current?.({ silent: true }).catch(() => null)
        if (!stillCurrent()) return
        if (findActiveBadgePlan(snapshot, checkout)) {
          onConfirmedRef.current?.(null)
          setOutcome({ provider, division, payment, attempt, active: true })
          return
        }
      }

      if (stillCurrent()) setOutcome({ provider, division, payment, attempt, active: false, verified: Boolean(result) })
    }
    void sync()
    return () => { current = false }
  }, [provider, division, payment, sessionId, attempt])

  if (!provider) return null
  const settled = outcome?.provider === provider && outcome.division === division &&
    outcome.payment === payment && outcome.attempt === attempt
  if (settled && outcome.active) return null
  const badge = division === 'academy' ? 'YHA' : 'YHF'

  return (
    <section aria-label="Badge payment status">
      <p role="status">
        {!settled
          ? 'Checking your ' + badge + ' payment…'
          : outcome.verified
            ? 'Your payment is confirmed. Some badge details are still updating. Do not pay again.'
            : 'Your ' + badge + ' payment has not been confirmed yet. If you paid, do not pay again.'}
      </p>
      {settled && <button type="button" className="btn-secondary" onClick={() => setAttempt(n => n + 1)}>Check payment again</button>}
    </section>
  )
}

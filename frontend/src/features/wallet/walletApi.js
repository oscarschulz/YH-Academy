
import { apiFetch } from '../../services/api/apiClient'

export function fetchWalletEndpoint(url) {
  return apiFetch(url, { method: 'GET' })
}

export async function fetchWalletPayoutSummary(payoutId, { signal } = {}) {
  const result = await apiFetch('/api/payouts/my-ledger/' + encodeURIComponent(payoutId), {
    method: 'GET', cache: 'no-store', signal,
  })
  if (result?.payout?.id !== payoutId) {
    throw new Error('Could not load this payout. Please retry.')
  }
  return result.payout
}

export function watchWalletPayoutSummary(payoutId, notify) {
  const controller = new AbortController()
  fetchWalletPayoutSummary(payoutId, { signal: controller.signal })
    .then(record => {
      if (!controller.signal.aborted) notify({ id: payoutId, status: 'found', record })
    })
    .catch(problem => {
      if (!controller.signal.aborted) {
        notify({ id: payoutId, status: problem.status === 404 ? 'missing' : 'error' })
      }
    })
  return () => controller.abort()
}

export function requestWalletWithdrawal(payload) {
  return apiFetch('/api/payouts/withdrawal-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

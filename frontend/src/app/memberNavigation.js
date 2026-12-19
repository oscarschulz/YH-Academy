export function walletPath(search = '', hash = '') {
  const params = new URLSearchParams(search)
  params.set('workspace', 'wallet')
  // A stale Academy room must not take precedence over the Wallet redirect.
  params.delete('messagesRoomId')
  return '/dashboard?' + params.toString() + hash
}

export function normalizeWalletPayoutId(value) {
  const id = typeof value === 'string' ? value.trim() : ''
  return /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,239}$/.test(id) ? id : ''
}

export function payoutIdFromNotification(target, targetId, notificationId = '') {
  const id = normalizeWalletPayoutId(targetId)
  if (!id) return ''
  if (target === 'payout') return id
  if (target !== 'wallet' && target !== 'economy') return ''
  const legacy = /^(?:payout_(?:approved|processing|paid|rejected|failed)_)(.+)$/.exec(String(notificationId))
  return legacy?.[1] === id ? id : ''
}

export function walletPayoutPath(value) {
  const id = normalizeWalletPayoutId(value)
  return walletPath(id ? new URLSearchParams({ payoutId: id }).toString() : '')
}

export function universalInboxPath(roomId = '') {
  const room = String(roomId || '').trim()
  return '/dashboard?workspace=universal-inbox' + (room ? '&inboxRoomId=' + encodeURIComponent(room) : '')
}

export function memberProfilePath(memberId) {
  const id = String(memberId || '').trim()
  return /^[A-Za-z0-9_.:-]{1,160}$/.test(id) ? '/dashboard?workspace=profile&memberId=' + encodeURIComponent(id) : ''
}

// Only same-app return locations; never honor an external redirect.
export function memberProfileReturn(locationState) {
  const from = locationState?.memberProfileFrom
  if (typeof from !== 'string') return ''
  if (/^\/(?:dashboard|academy|plaza|federation|business-chats|profile)(?=[/?#]|$)/.test(from) && !from.includes('\\')) return from
  return ''
}

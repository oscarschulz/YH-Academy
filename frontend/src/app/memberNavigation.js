export function walletPath(search = '', hash = '') {
  const params = new URLSearchParams(search)
  params.set('workspace', 'wallet')
  // A stale Academy room must not take precedence over the Wallet redirect.
  params.delete('messagesRoomId')
  return '/dashboard?' + params.toString() + hash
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

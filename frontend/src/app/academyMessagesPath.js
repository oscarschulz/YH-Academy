export const ACADEMY_MESSAGES_PATH = '/academy/messages'

export function academyMessagesPath(roomId = '') {
  const id = typeof roomId === 'string' ? roomId.trim() : ''
  return id ? ACADEMY_MESSAGES_PATH + '?messagesRoomId=' + encodeURIComponent(id) : ACADEMY_MESSAGES_PATH
}

export function legacyDashboardMessagesTarget(pathname, search) {
  const params = new URLSearchParams(search)
  const roomId = params.get('messagesRoomId') || ''
  const path = pathname.toLowerCase().replace(/\/$/, '')
  if (path === '/messages' ||
      (path === '/dashboard' && (params.get('workspace') === 'messages' || roomId.trim()))) {
    return academyMessagesPath(roomId)
  }
  return null
}

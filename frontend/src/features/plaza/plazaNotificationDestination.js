const DESTINATIONS = {
  'plaza-directory-chat': ['conversations', 'conversationId'],
  'plaza-conversations': ['conversations', 'conversationId'],
  'plaza-directory-request': ['requests', 'requestId'],
  'plaza-requests': ['requests', 'requestId'],
  'plaza-meetups': ['meetups', 'meetupId'],
  'plaza-patron-desk': ['patron-desk', 'patronRequestId'],
}

export function plazaNotificationDestination(target, targetId) {
  const key = String(target ?? '').trim().toLowerCase().replace(/^plazas-/, 'plaza-')
  if (!Object.hasOwn(DESTINATIONS, key)) return ''
  const [section, param] = DESTINATIONS[key]
  const id = String(targetId ?? '').trim()
  return '/plaza/' + section + (id ? '?' + new URLSearchParams({ [param]: id }) : '')
}

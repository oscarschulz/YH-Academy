const clean = value => typeof value === 'string' ? value.trim() : ''

// The server's capability is required. Reading the signed-in session's ID here
// is only a UI consistency check; the server still authorizes every end request.
export function canEndAcademyLiveRoom(room, sessionToken) {
  if (room?.viewerCanEnd !== true) return false
  const host = clean(room.host_user_id) || clean(room.hostUserId)
  if (!host) return false
  try {
    const [header, payload, signature, extra] = clean(sessionToken).split('.')
    if (!header || !payload || !signature || extra !== undefined) return false
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const current = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')))
    return clean(current?.id) === host
  } catch {
    return false
  }
}

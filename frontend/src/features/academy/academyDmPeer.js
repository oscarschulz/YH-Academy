export function resolveAcademyDmPeer(room = {}, memberIds = [], viewerId = '') {
  const clean = value => String(value ?? '').trim()
  const members = [...new Set(memberIds.map(clean).filter(Boolean))]
  const viewer = clean(viewerId)
  const peer = clean(room.recipient_id) || clean(room.recipientId)

  // The room list is enriched for the authenticated viewer. Browser keys may be missing or use an old ID.
  if (peer) {
    return peer !== viewer && (!members.length || (members.length === 2 && members.includes(peer))) ? peer : ''
  }

  // Partial socket payloads may not include the recipient. Never guess from array order.
  return viewer && members.length === 2 && members.includes(viewer) ? members.find(id => id !== viewer) : ''
}

export const universalMessageEvents = Object.freeze({ edit: 'editMessage', 'delete-for-me': 'hideMessageForMe', 'delete-for-everyone': 'deleteMessage' })

export function applyUniversalMessageMutation(message, mutation) {
  if (!mutation) return message
  if (mutation.removed) return null
  if ((Date.parse(message.editedAt || message.edited_at || '') || 0) > Date.parse(mutation.editedAt)) return message
  return { ...message, text: mutation.text, editedAt: mutation.editedAt, edited_at: mutation.editedAt }
}

export function storeUniversalMessageMutation(roomMutations, payload, type) {
  const id = String(payload?.id || '').trim()
  if (!id) return false
  const previous = roomMutations.get(id)
  if (previous?.removed) return false
  if (type !== 'edit') {
    roomMutations.set(id, { removed: true })
    return true
  }
  const text = typeof payload.text === 'string' ? payload.text : ''
  const editedAt = String(payload.editedAt || '')
  const editedTime = Date.parse(editedAt)
  if (!text || !Number.isFinite(editedTime) || editedTime <= (Date.parse(previous?.editedAt || '') || 0)) return false
  roomMutations.set(id, { text, editedAt })
  return true
}

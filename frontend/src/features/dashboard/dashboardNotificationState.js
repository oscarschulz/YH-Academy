
export function notificationVersionKey(item) {
  const authority = item.notificationAuthority || 'realtime'
  // Business chat reuses a conversation ID for each new message.
  return JSON.stringify([authority, item.id, authority === 'business-chat' ? item.createdAt : ''])
}

export function recordNotificationReceipts(receipts, items, readAt, limit = 600) {
  for (const item of items) {
    const key = notificationVersionKey(item)
    receipts.delete(key)
    receipts.set(key, item.readAt || readAt)
  }
  while (receipts.size > limit) receipts.delete(receipts.keys().next().value)
}

export function mergeNotificationSnapshots(items, receipts) {
  const latest = new Map()
  for (const item of items) {
    if (!item.id) continue
    const key = JSON.stringify([item.notificationAuthority, item.id])
    const previous = latest.get(key)
    if (previous?.notificationAuthority === 'business-chat' &&
        String(previous.createdAt) > String(item.createdAt)) continue
    const readAt = receipts.get(notificationVersionKey(item))
    latest.set(key, readAt && !item.isRead ? { ...item, isRead: true, readAt } : item)
  }
  return [...latest.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

export function reconcileNotificationPoll({ current, fetched, unavailable, pushes, revision, receipts }) {
  const saved = current.filter(item => unavailable.has(item.notificationAuthority))
  const newer = [...pushes.values()].filter(entry => entry.revision > revision).map(entry => entry.item)
  return mergeNotificationSnapshots([...saved, ...fetched, ...newer], receipts)
}

export async function persistNotificationBatch(items, request) {
  const endpoints = {
    realtime: '/api/realtime/notifications/read-all',
    'member-system': '/api/member/system-notifications/read-all',
  }
  return Promise.all(Object.entries(endpoints).map(async ([authority, endpoint]) => {
    const selected = items.filter(item => item.notificationAuthority === authority)
    if (!selected.length) return { items: [] }
    try {
      const response = await request(endpoint, {
        method: 'POST',
        body: JSON.stringify({ notificationIds: [...new Set(selected.map(item => item.id))] }),
      })
      const ids = new Set(Array.isArray(response?.readNotificationIds) ? response.readNotificationIds : [])
      const items = selected.filter(item => ids.has(item.id))
      return { items, error: items.length < selected.length
        ? new Error('Some notification receipts were not confirmed.')
        : undefined }
    } catch (error) {
      return { items: [], error }
    }
  }))
}

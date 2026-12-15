
export function notificationVersionKey(item) {
  const authority = item.notificationAuthority || 'realtime'
  // Business chat reuses a conversation ID for each new message.
  return JSON.stringify([authority, item.id, authority === 'business-chat' ? (item.businessEventVersion || item.createdAt) : ''])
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

const BUSINESS_RECEIPT_PREFIX = 'yh_dashboard_business_receipts_v1:'
const DASHBOARD_RECEIPT_PREFIX = 'yh_dashboard_read_receipts_v1:'

export function businessNotificationEvent(conversation = {}) {
  const time = value => {
    const at = typeof value === 'number' ? value : Date.parse(value || '')
    return Number.isFinite(at) ? at : 0
  }
  let latest = null
  for (const message of Array.isArray(conversation.messages) ? conversation.messages : []) {
    const at = time(message.createdAt)
    if (!at) continue
    const id = String(message.id || '')
    if (!latest || at > latest.at || (at === latest.at && id > latest.id)) latest = { at, id, message }
  }
  // Sending email and syncing moderation both touch updatedAt, but neither is a new message.
  const at = latest?.at || time(conversation.createdAt)
  if (!at) return null
  return { createdAt: new Date(at).toISOString(), version: JSON.stringify([at, latest?.id || '']), message: latest?.message || null }
}

function loadStoredReceipts(storage, ownerId, prefix) {
  if (!ownerId) return new Map()
  try {
    const value = JSON.parse(storage.getItem(prefix + ownerId) || '[]')
    if (!Array.isArray(value)) return new Map()
    return new Map(value.slice(-600).filter(entry => Array.isArray(entry) && entry.length === 2
      && typeof entry[0] === 'string' && typeof entry[1] === 'string' && Number.isFinite(Date.parse(entry[1]))))
  } catch { return new Map() }
}

export function loadBusinessNotificationReceipts(storage, ownerId) {
  return loadStoredReceipts(storage, ownerId, BUSINESS_RECEIPT_PREFIX)
}

export function loadDashboardNotificationReceipts(storage, ownerId) {
  // Preserve existing Business Chat read history after the storage upgrade.
  return new Map([
    ...loadBusinessNotificationReceipts(storage, ownerId),
    ...loadStoredReceipts(storage, ownerId, DASHBOARD_RECEIPT_PREFIX),
  ])
}

export function saveDashboardNotificationReceipts(storage, ownerId, items, readAt) {
  const receipts = loadStoredReceipts(storage, ownerId, DASHBOARD_RECEIPT_PREFIX)
  recordNotificationReceipts(receipts, items, readAt)
  if (ownerId && items.length) {
    try { storage.setItem(DASHBOARD_RECEIPT_PREFIX + ownerId, JSON.stringify([...receipts])) }
    catch { /* The current page still retains its exact receipts. */ }
  }
}

export function saveBusinessNotificationReceipts(storage, ownerId, items, readAt) {
  const receipts = loadBusinessNotificationReceipts(storage, ownerId)
  recordNotificationReceipts(receipts, items.filter(item => item.notificationAuthority === 'business-chat'), readAt)
  if (ownerId) {
    try { storage.setItem(BUSINESS_RECEIPT_PREFIX + ownerId, JSON.stringify([...receipts])) }
    catch { /* The current page still retains its exact receipts. */ }
  }
  return receipts
}


import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
import {
  businessNotificationEvent,
  loadDashboardNotificationReceipts,
  saveDashboardNotificationReceipts,
  loadBusinessNotificationReceipts,
  saveBusinessNotificationReceipts,
  mergeNotificationSnapshots,
  notificationVersionKey,
  persistNotificationBatch,
  reconcileNotificationPoll,
  recordNotificationReceipts,
} from '../frontend/src/features/dashboard/dashboardNotificationState.js'

const old = { id: 'old', notificationAuthority: 'realtime', createdAt: '2026-12-11T00:00:00Z', isRead: false }
const notice = { ...old, id: 'system', notificationAuthority: 'member-system' }
const fresh = { ...old, id: 'fresh', createdAt: '2026-12-11T00:00:02Z' }
const readAt = '2026-12-11T00:00:01Z'

test('acknowledged receipt wins over a stale GET and a new socket event is not lost', () => {
  const receipts = new Map()
  recordNotificationReceipts(receipts, [old], readAt)
  const state = reconcileNotificationPoll({
    current: [old, fresh], fetched: [old], unavailable: new Set(), revision: 1,
    pushes: new Map([[notificationVersionKey(fresh), { item: fresh, revision: 2 }]]), receipts,
  })
  assert.deepEqual(state.map(item => [item.id, item.isRead]), [['fresh', false], ['old', true]])
  assert.equal(mergeNotificationSnapshots([old], receipts)[0].isRead, true)
})

test('partial authority failure keeps notices and mark-all only acknowledges captured successful IDs', async () => {
  const requests = []
  const results = await persistNotificationBatch([old, notice], async (endpoint, options) => {
    requests.push([endpoint, JSON.parse(options.body).notificationIds])
    if (endpoint.includes('/member/')) throw Error('Unavailable')
    return { readNotificationIds: ['old'] }
  })
  assert.deepEqual(requests, [
    ['/api/realtime/notifications/read-all', ['old']],
    ['/api/member/system-notifications/read-all', ['system']],
  ])
  assert.deepEqual(results[0].items, [old])
  assert.match(results[1].error.message, /Unavailable/)
  const receipts = new Map()
  recordNotificationReceipts(receipts, results.flatMap(result => result.items), readAt)
  const state = reconcileNotificationPoll({
    current: [notice], fetched: [old, fresh], unavailable: new Set(['member-system']),
    revision: 1, pushes: new Map(), receipts,
  })
  assert.equal(state.find(item => item.id === 'system').isRead, false)
  assert.equal(state.find(item => item.id === 'old').isRead, true)
  assert.equal(state.find(item => item.id === 'fresh').isRead, false)
})

test('same Business Chat conversation with a new event stays unread', () => {
  const businessOld = { ...old, notificationAuthority: 'business-chat', id: 'chat' }
  const businessFresh = { ...fresh, notificationAuthority: 'business-chat', id: 'chat' }
  const receipts = new Map()
  recordNotificationReceipts(receipts, [businessOld], readAt)
  assert.equal(mergeNotificationSnapshots([businessOld], receipts)[0].isRead, true)
  assert.equal(mergeNotificationSnapshots([businessFresh, businessOld], receipts)[0].isRead, false)
})

const repoSource = readFileSync(new URL('../backend/repositories/userNotificationsSupabaseRepo.js', import.meta.url), 'utf8')
const row = (owner, id, time = old.createdAt) => ({
  id: owner + ':' + id, user_id: owner,
  source_field: 'inProductReviewNotifications', source_notification_key: id,
  created_at: time, created_at_source: time, is_read: false,
  data: { id, isRead: false, createdAt: time },
})

function repository(rows, concurrentRead) {
  const fakeClient = {
    from(table) {
      assert.equal(table, 'yhu_user_notification_records')
      let filters = [], patch, limit = 1000
      const query = {
        select() { return this },
        eq(k, v) { filters.push(r => r[k] === v); return this },
        in(k, vs) { filters.push(r => vs.includes(r[k])); return this },
        lte(k, v) { filters.push(r => r[k] <= v); return this },
        order() { return this },
        limit(v) { limit = v; return this },
        update(payload) { patch = payload; return this },
        maybeSingle() {
          const result = rows.find(r => filters.every(f => f(r)))
          const data = result ? { ...result } : null
          if (data && concurrentRead) concurrentRead(result)
          return Promise.resolve({ data, error: null })
        },
        single() {
          const result = rows.find(r => filters.every(f => f(r)))
          if (result && patch) Object.assign(result, patch)
          return Promise.resolve({ data: result, error: null })
        },
        then(resolve) {
          const data = rows.filter(r => filters.every(f => f(r))).slice(0, limit)
          if (patch) data.forEach(r => Object.assign(r, patch))
          return Promise.resolve({ data, error: null }).then(resolve)
        },
      }
      return query
    },
  }
  const context = { module: { exports: {} }, require: () => ({ yhuSupabaseAdmin: fakeClient }) }
  vm.runInNewContext(repoSource, context)
  return context.module.exports
}

test('canonical writes are user scoped and survive reload; new/out-of-snapshot rows stay unread', async () => {
  const rows = [row('a', 'old'), row('a', 'fresh', fresh.createdAt), row('b', 'old')]
  const repo = repository(rows)
  const receipts = await repo.markAllNotificationsRead('a', readAt, ['old', 'wrong-source'])
  assert.equal(JSON.stringify(receipts), JSON.stringify(['old']))
  const reloaded = repository(rows)
  const a = await reloaded.listUserNotifications('a')
  assert.equal(a.find(item => item.id === 'old').isRead, true)
  assert.equal(a.find(item => item.id === 'old').readAt, new Date(readAt).toISOString())
  assert.equal(a.find(item => item.id === 'fresh').isRead, false)
  assert.equal((await reloaded.listUserNotifications('b'))[0].isRead, false)
  await reloaded.markAllNotificationsRead('a', readAt)
  assert.equal((await reloaded.listUserNotifications('a')).find(item => item.id === 'fresh').isRead, false)
})

test('a legacy unread sync racing with the read receipt cannot reopen the notification', async () => {
  const existing = row('a', 'old')
  const repo = repository([existing], r => { r.is_read = true; r.read_at_source = readAt })
  await repo.upsertNotification('a', { id: 'old', isRead: false })
  const [reloaded] = await repository([existing]).listUserNotifications('a')
  assert.equal(reloaded.isRead, true)
  assert.equal(reloaded.readAt, new Date(readAt).toISOString())
})

test('actual member route scopes writes to authenticated user and fails when a legacy receipt cannot be persisted', async () => {
  const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8')
  const from = server.indexOf('async function mirrorLegacyNotificationsForRead')
  const to = server.indexOf("app.get('/api/plaza/application-status'", from)
  const routes = new Map(), seen = []
  let fail = false
  vm.runInNewContext(server.slice(from, to), {
    app: { post: (url, auth, handler) => routes.set(url, handler) },
    requireApiUser: () => {},
    sanitizeText: String,
    yhuUsersSupabaseRepo: { getByUid: async uid => ({ uid }) },
    getServerSupabaseAuthUser: r => r,
    getUserInProductNotifications: () => [{ id: 'old' }, { id: 'other' }],
    listServerUserInProductNotifications: async () => [],
    userNotificationsSupabaseRepo: {
      listUserNotifications: async () => [],
      upsertNotification: async (uid, item) => {
        if (fail) throw Error('DB unavailable')
        seen.push(['mirror', uid, item.id])
      },
      markAllNotificationsRead: async (uid, _time, ids) => {
        seen.push(['mark', uid, ...(ids || [])])
        return ids
      },
    },
    console: { error() {} },
  })
  const route = routes.get('/api/member/system-notifications/read-all')
  const call = async req => {
    const res = { statusCode: 200, status(code) { this.statusCode = code; return this }, json(value) { this.value = value } }
    await route(req, res)
    return res
  }
  const req = { user: { id: 'authenticated' }, body: { userId: 'different', notificationIds: ['old'] } }
  const response = await call(req)
  assert.equal(response.statusCode, 200)
  assert.equal(JSON.stringify(response.value.readNotificationIds), JSON.stringify(['old']))
  assert.deepEqual(seen, [['mirror', 'authenticated', 'old'], ['mark', 'authenticated', 'old']])
  fail = true
  assert.equal((await call(req)).statusCode, 500)
  assert.equal(seen.length, 2)
})



test('a success response without canonical receipts cannot turn the matching ID read', async () => {
  const results = await persistNotificationBatch([notice], async () => ({ success: true, readNotificationIds: ['different'] }))
  assert.equal(results[1].items.length, 0)
  assert.match(results[1].error.message, /not confirmed/)
})

test('actual realtime read-all route limits writes and acknowledgements to active account', async () => {
  const controller = readFileSync(new URL('../controllers/realtimeControllers.js', import.meta.url), 'utf8')
  const repo = readFileSync(new URL('../backend/repositories/realtimeSupabaseRepo.js', import.meta.url), 'utf8')
  const extract = (source, from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)))
  const calls = []
  const ctx = {
    exports: {},
    normalizeUserId: String,
    getViewerFromRequest: req => req.user,
    sendError: (_res, e) => { throw e },
    console,
    listNotificationRowsForUserV2: async owner => {
      calls.push(['legacy-list', owner])
      return [{ source_document_id: 'known' }, { source_document_id: 'read' }]
    },
    mapNotificationRow: row => ({ isRead: row.source_document_id === 'read' }),
    markNotificationReadV2: async ({ userId, notificationId }) => {
      calls.push(['mark', userId, notificationId])
      if (notificationId === 'private-foreign') throw Object.assign(Error('Not found'), { statusCode: 404 })
      return { isRead: true }
    },
  }
  vm.runInNewContext(
    extract(repo, 'async function readAllNotifications(', 'async function readNotification(') +
    '\nconst realtimeRepo = { readAllNotifications };\n' +
    extract(controller, 'exports.readAllNotifications =', 'exports.readNotification ='), ctx,
  )
  const response = () => ({ statusCode: 200, status(n) { this.statusCode = n; return this }, json(body) { this.body = body; return this } })
  const scoped = response()
  await ctx.exports.readAllNotifications({
    user: { id: 'current' },
    body: { userId: 'different', notificationIds: ['private-foreign', 'known', 'known'] },
  }, scoped)
  assert.equal(JSON.stringify(scoped.body.readNotificationIds), JSON.stringify(['known']))
  assert.deepEqual(calls, [['mark', 'current', 'private-foreign'], ['mark', 'current', 'known']])

  const legacy = response()
  await ctx.exports.readAllNotifications({ user: { id: 'current' } }, legacy)
  assert.equal(legacy.statusCode, 200)
  assert.equal(JSON.stringify(legacy.body.readNotificationIds), JSON.stringify(['known']))
  assert.deepEqual(calls.slice(2), [['legacy-list', 'current'], ['mark', 'current', 'known']])
})

test('metadata-only updates do not change the Business Chat bell event', () => {
  const message = { id: 'reply-123', createdAt: old.createdAt }
  const chat = { createdAt: old.createdAt, updatedAt: old.createdAt, messages: [message] }
  const first = businessNotificationEvent(chat)
  assert.deepEqual(businessNotificationEvent({ ...chat, updatedAt: fresh.createdAt }), first)
  assert.notEqual(businessNotificationEvent({ ...chat, messages: [message, { id: 'reply-456', createdAt: fresh.createdAt }] }).version, first.version)
  assert.equal(businessNotificationEvent({ createdAt: old.createdAt, updatedAt: fresh.createdAt }).createdAt, new Date(old.createdAt).toISOString())
})

test('exact Business Chat receipt survives reload without hiding later replies or other accounts', () => {
  const data = new Map()
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) }
  const prev = { ...old, notificationAuthority: 'business-chat', id: 'thread', businessEventVersion: 'msg-1' }
  saveBusinessNotificationReceipts(storage, 'member-a', [prev, old], readAt)
  const restored = loadBusinessNotificationReceipts(storage, 'member-a')
  assert.equal(mergeNotificationSnapshots([prev], restored)[0].isRead, true)
  assert.equal(mergeNotificationSnapshots([{ ...prev, businessEventVersion: 'msg-2' }], restored)[0].isRead, false)
  assert.equal(mergeNotificationSnapshots([{ ...prev, id: 'another' }], restored)[0].isRead, false)
  assert.equal(mergeNotificationSnapshots([old], restored)[0].isRead, false)
  assert.equal(mergeNotificationSnapshots([prev], loadBusinessNotificationReceipts(storage, 'member-b'))[0].isRead, false)
})

test('confirmed Mark all receipts survive a hard reload without hiding new alerts or another account', async () => {
  const values = new Map()
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) }
  const previousChat = { ...old, id: 'conversation', notificationAuthority: 'business-chat', businessEventVersion: '1' }
  const newChat = { ...fresh, id: 'conversation', notificationAuthority: 'business-chat', businessEventVersion: '2' }
  saveBusinessNotificationReceipts(storage, 'account-a', [previousChat], readAt)
  const confirmed = await persistNotificationBatch([old, notice], async (_, request) => ({
    readNotificationIds: JSON.parse(request.body).notificationIds,
  }))
  saveDashboardNotificationReceipts(storage, 'account-a', confirmed.flatMap(result => result.items), readAt)
  const reload = () => loadDashboardNotificationReceipts(storage, 'account-a')
  const afterReload = mergeNotificationSnapshots([old, notice, previousChat], reload())
  assert.equal(afterReload.filter(item => !item.isRead).length, 0)
  const newer = mergeNotificationSnapshots([old, notice, fresh, previousChat, newChat], reload())
  assert.deepEqual(newer.filter(item => !item.isRead).map(item => item.id).sort(), ['conversation', 'fresh'])
  assert.equal(mergeNotificationSnapshots([old, notice], loadDashboardNotificationReceipts(storage, 'account-b')).filter(item => !item.isRead).length, 2)
  assert.equal(loadDashboardNotificationReceipts(storage, '').size, 0)
})

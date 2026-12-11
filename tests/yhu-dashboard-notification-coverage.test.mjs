import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import crypto from 'node:crypto'
import { academyMessagesPath } from '../frontend/src/app/academyMessagesPath.js'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const between = (source, start, stop) => {
  const from = source.indexOf(start), to = source.indexOf(stop, from)
  assert.ok(from >= 0 && to > from)
  return source.slice(from, to)
}
const clean = value => String(value || '').trim()

test('Academy reshares notify only the authoritative owner who can see both posts; same reshare uses same ID', async () => {
  const source = between(read('controllers/academyCommunityControllers.js'), 'async function notifyAcademyReshareV1', '/* END PATCH: Academy community canonical notification producers v1 */')
  const notices = new Map()
  let exposedIds = ['source', 'reshare']
  const check = []
  const repo = { getFeedEngagementWatchIds: async (uid, ids) => { check.push([uid, ids]); return exposedIds } }
  const write = async notice => notices.set(notice.notificationId, notice)
  const notify = new Function('academyCommunityRepo', 'sanitizeText', 'getCommunityNotificationActorNameV1', 'getCommunityNotificationActorInitialV1', 'createCommunityNotificationV1', source + '\nreturn notifyAcademyReshareV1')(repo, clean, () => 'Sharer', () => 'S', write)
  const post = { id: 'reshare', share: { sourcePostId: 'source', sourceAuthorId: 'owner' }, userId: 'untrusted' }
  await notify({ id: 'actor' }, post)
  await notify({ id: 'actor' }, post)
  assert.equal(notices.size, 1)
  const [notice] = notices.values()
  assert.equal(notice.userId, 'owner')
  assert.equal(notice.targetId, 'source')
  assert.deepEqual(check[0], ['owner', ['source', 'reshare']])
  await notify({ id: 'owner' }, { ...post, id: 'self' })
  exposedIds = ['source']
  await notify({ id: 'actor' }, { ...post, id: 'not-visible' })
  assert.equal(notices.size, 1)
})

test('Federation admin updates save for the exact requester without requiring a legacy document; existing receipt survives', async () => {
  const source = between(read('routes/admin-auth-routes.js'), 'async function appendFederationConnectionRequestNotificationToRequester', '/* PATCH: Supabase Patron application admin review override v1 */')
  const rows = new Map()
  const pushes = []
  const repo = { async upsertNotification(uid, data, options) {
    assert.equal(options.sourceField, 'inProductReviewNotifications')
    const key = uid + ':' + data.id
    if (rows.has(key)) return rows.get(key)
    const row = { data, is_read: false }
    rows.set(key, row)
    return row
  } }
  const notify = new Function('crypto', 'cleanText', 'getFederationConnectionRequestNotificationMeta', 'userNotificationsSupabaseRepo', 'global', source + '\nreturn appendFederationConnectionRequestNotificationToRequester')(crypto, clean, () => ({ title: 'Status update', text: 'Changed' }), repo, { yhEmitRealtimeNotification: (...args) => pushes.push(args) })
  const record = { id: 'req-1', requesterUid: 'requester', status: 'matched', updatedAt: '2026-12-11T13:25:00Z' }
  assert.equal(await notify(record), true)
  const [row] = rows.values()
  row.is_read = true
  row.read_at_source = '2026-12-11T13:26:00Z'
  assert.equal(await notify(record), true)
  assert.equal(rows.size, 1)
  assert.deepEqual(pushes.map(([uid, it, authority]) => [uid, it.target, authority, it.isRead]), [
    ['requester', 'federation-requests', 'member-system', false],
    ['requester', 'federation-requests', 'member-system', true],
  ])
  assert.equal(await notify({ id: 'req-2' }), false)
})

test('dashboard click routes actual producer targets and retains exact DM/Plaza conversation IDs', async () => {
  const source = between(read('frontend/src/features/dashboard/DashboardPage.jsx'), 'const handleNotificationTarget =', '/* YHU_ACADEMY_NATIVE_PROFILE_ROUTE_PARITY */')
  const result = []
  const view = new Function('academyMessagesPath', 'navigate', 'closeApplications', 'verifyDivisionAccess', 'openVerifiedNotificationWorkspace', source + '\nreturn handleNotificationTarget')(
    academyMessagesPath, path => result.push(path), () => {},
    async division => ({ approved: division === 'plazas' }),
    (division, key) => result.push([division, key])
  )
  await view('dm', 'room/one')
  await view('plazas-conversations', 'plaza&two')
  await view('academy-post', 'source')
  await view('plaza-requests', 'req-3')
  await view('plaza-meetups', 'req-4')
  await view('plaza-patron-desk', 'req-5')
  await view('federation-requests', 'req-6')
  assert.deepEqual(result, [
    '/academy/messages?messagesRoomId=room%2Fone',
    '/dashboard?workspace=business-chats&conversationId=plaza%26two',
    ['academy', 'academy-community'],
    ['plazas', 'plazas-requests'],
    ['plazas', 'plazas-meetups'],
    ['plazas', 'plazas-patron-desk'],
    ['federation', 'federation-requests'],
  ])
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import { readFederationCommand, readFederationDealRooms } from '../frontend/src/features/federation/federationWorkspaceReads.js'

const root = new URL('../', import.meta.url)
const server = readFileSync(new URL('server.js', root), 'utf8')
const workspace = readFileSync(new URL('frontend/src/features/federation/FederationDealRoomsWorkspace.jsx', root), 'utf8')
const start = server.indexOf('async function boundedFederationDealRoomRead(')
const end = server.indexOf("app.get('/api/federation/command'", start)
const routeStart = server.indexOf("app.get('/api/federation/deal-rooms'")
const routeEnd = server.indexOf("app.get('/api/federation/requests'", routeStart)
const never = () => new Promise(() => {})
const plain = value => JSON.parse(JSON.stringify(value))

function loadBackend({ primary, legacy, timeout = 20 }) {
  const context = {
    functions: {}, setTimeout, clearTimeout, AbortController,
    listFederationSupabaseDealRoomsForUser: primary,
    listFederationFirebaseDealRoomsForUser: legacy,
    mergeFederationRowsById: (a, b) => [...new Map([...b, ...a].map(v => [v.id, v])).values()],
    console: { error() {} },
    app: { get(_path, ...handlers) { context.handler = handlers.at(-1) } },
    requireApiUser() {}, requireFederationApiAccess() {},
  }
  runInNewContext(server.slice(start, end) + '\n' +
    server.slice(routeStart, routeEnd) +
    '\nfunctions.merge = listFederationMergedDealRoomsForUser;', context)
  const original = context.functions.merge
  context.listFederationMergedDealRoomsForUser = (uid, limit) => original(uid, limit, timeout)
  return { merge: () => original('qa', 100, timeout), handler: context.handler }
}

test('backend limits a hung legacy store and returns canonical rows as partial', async () => {
  let uid, legacyCalls = 0
  const backend = loadBackend({
    primary: (value, _limit, signal) => { uid = value; assert.equal(signal.aborted, false); return [{ id: 'one' }] },
    legacy: () => { legacyCalls++; return never() },
  })
  const result = await backend.merge()
  assert.equal(uid, 'qa')
  assert.equal(legacyCalls, 1)
  assert.deepEqual(plain(result), { rooms: [{ id: 'one' }], partial: true })
})

test('backend aborts hung Supabase, distinguishes partial empty from confirmed empty and returns 503 if both fail', async () => {
  let signal
  const a = loadBackend({ primary: (_u, _l, s) => { signal = s; return never() }, legacy: () => [] })
  assert.deepEqual(plain(await a.merge()), { rooms: [], partial: true })
  assert.equal(signal.aborted, true)
  const b = loadBackend({ primary: () => [], legacy: () => [] })
  assert.deepEqual(plain(await b.merge()), { rooms: [], partial: false })
  const c = loadBackend({ primary: never, legacy: () => Promise.reject(new Error('offline')) })
  await assert.rejects(c.merge(), error => error.statusCode === 503)
  let code, body
  const response = { status(value) { code = value; return this }, json(value) { body = value } }
  await c.handler({ federationState: { approved: true, userId: 'qa' } }, response)
  assert.equal(code, 503)
  assert.equal(body.success, false)
})

test('GET only trusts middleware state, refuses an unapproved user, and preserves canonical precedence', async () => {
  let calls = 0, code = 200, body
  const backend = loadBackend({ primary: () => { calls++; return [{ id: 'same', source: 'canonical' }] }, legacy: () => [{ id: 'same', source: 'legacy' }] })
  const response = { status(value) { code = value; return this }, json(value) { body = value } }
  await backend.handler({ user: { id: 'qa' } }, response)
  assert.equal(code, 403)
  assert.equal(calls, 0)
  await backend.handler({ federationState: { approved: true, userId: 'qa' } }, response)
  assert.equal(calls, 1)
  assert.equal(body.rooms[0].source, 'canonical')
  assert.equal(body.partial, false)
})

test('frontend does not start protected read for unapproved or indeterminate membership', async () => {
  const calls = []
  const result = await readFederationDealRooms(async url => {
    calls.push(url)
    return { canEnterFederation: false }
  })
  assert.deepEqual(result, { approved: false, rooms: [], partial: false })
  assert.deepEqual(calls, ['/api/federation/me?includeReferrals=0'])
  await assert.rejects(readFederationDealRooms(async () => ({})), /access could not be verified/)
})

test('frontend shares one deadline across reads and honors route cancellation before protected fetch', async () => {
  const calls = []
  const controller = new AbortController()
  await assert.rejects(readFederationDealRooms(async (url) => {
    calls.push(url)
    controller.abort()
    return { canEnterFederation: true }
  }, { signal: controller.signal }), { name: 'AbortError' })
  assert.equal(calls.length, 1)
  const deadline = []
  const keepProcessAlive = setTimeout(() => {}, 100)
  try {
    await assert.rejects(readFederationDealRooms((url, options) => {
      deadline.push(options.signal)
      if (url.includes('/me?')) return Promise.resolve({ canEnterFederation: true })
      return new Promise((_, reject) => {
        options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true })
      })
    }, { timeout: 18 }), { name: 'TimeoutError' })
  } finally { clearTimeout(keepProcessAlive) }
  assert.equal(deadline.length, 2)
  assert.equal(deadline[0], deadline[1])
})

test('frontend forwards incomplete vs confirmed empty and suppresses empty-state copy when partial', async () => {
  for (const partial of [true, false]) {
    const result = await readFederationDealRooms(async url => url.includes('/me?')
      ? { canEnterFederation: true }
      : { rooms: [], partial })
    assert.deepEqual(result, { approved: true, rooms: [], partial })
  }
  await assert.rejects(readFederationDealRooms(async url => url.includes('/me?')
    ? { canEnterFederation: true }
    : {}), /Deal Rooms could not be verified/)
  assert.match(workspace, /!error && !partial &&\s*!rooms.length/)
  assert.match(workspace, /activeRead\.current\?\.abort\(\)/)
  assert.match(workspace, /if \(!isCurrent\(\)\) return/)
  assert.match(workspace, /Deal Rooms took too long to load\. Please retry\./)
})


test('Command flags partial Deal Rooms in its existing failed-section path', async () => {
  const partial = await readFederationCommand(async url => {
    if (url.includes('/me?')) return { canEnterFederation: true }
    if (url.includes('/command?')) return { command: {} }
    if (url.endsWith('/deal-rooms')) return { rooms: [], partial: true }
    return {}
  })
  assert.equal(partial.settled[3].status, 'rejected')
  const complete = await readFederationCommand(async url => {
    if (url.includes('/me?')) return { canEnterFederation: true }
    if (url.includes('/command?')) return { command: {} }
    if (url.endsWith('/deal-rooms')) return { rooms: [], partial: false }
    return {}
  })
  assert.equal(complete.settled[3].status, 'fulfilled')
})

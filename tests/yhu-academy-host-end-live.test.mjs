import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { canEndAcademyLiveRoom } from '../frontend/src/features/academy/academyLiveRoomHost.js'

const serverSource = readFileSync(new URL('../server.js', import.meta.url), 'utf8')
const repoSource = readFileSync(new URL('../backend/repositories/realtimeSupabaseRepo.js', import.meta.url), 'utf8')
function between(source, begin, end) {
  const start = source.indexOf(begin)
  const stop = source.indexOf(end, start)
  assert.ok(start >= 0 && stop > start, 'expected room handlers in production source')
  return source.slice(start, stop)
}

test('voice and video room REST join exposes End Live to the creator only and enforces it on the endpoint', async t => {
  const records = new Map()
  const events = []
  const endpoints = new Map()
  const sanitizeText = value => String(value ?? '').trim()
  const normalizeUserId = sanitizeText
  // Execute the real map, join and end logic against an isolated in-memory record store.
  const realtimeSupabaseRepo = runInNewContext(between(repoSource, 'function mapLiveRoomRow(', 'const YH_LIVE_ROOM_MAX_AGE_MS') +
    between(repoSource, 'async function joinLiveRoom(', 'async function leaveLiveRoom(') +
    between(repoSource, 'async function endLiveRoom(', '/* PATCH: Phase 3C.4B') +
    '\n;({ joinLiveRoom, endLiveRoom });',
  {
    sanitizeText, normalizeUserId, rowData: row => row.data,
    safeArray: value => Array.isArray(value) ? value : [],
    mapTimestamp: value => value || null, toInt: (value, fallback) => Number(value ?? fallback),
    normalizeStringArray: value => value ?? [], nowIso: () => '2026-12-11T13:24:00Z',
    getRecordByTypeAndId: async (type, id) => records.get(id),
    isLiveRoomJoinable: room => room.status === 'live',
    isLiveRoomExpired: () => false,
    upsertRecord: async ({ docId, ownerUserId, roomId, data }) => {
      const row = { source_document_id: docId, owner_user_id: ownerUserId, room_id: roomId, data }
      records.set(docId, row)
      return row
    },
    enrichLiveRoomHostIdentityV3: room => room,
  })
  runInNewContext(between(serverSource, "app.post('/api/realtime/live-rooms/:roomId/join'", 'startAiNurtureWorker();'),
    {
      app: { post: (path, auth, handler) => endpoints.set(path.split('/').at(-1), handler) },
      requireApiUser: () => {}, realtimeSupabaseRepo, sanitizeText,
      getAcademyVoiceSignalingRoom: id => 'academy-voice:' + id,
      io: { to: room => ({ emit: (event, payload) => events.push([room, event, payload.roomId]) }),
        in: () => ({ socketsLeave: () => {} }) },
      console: { error: () => {} },
    })
  const http = createServer((req, res) => {
    const [, , roomId, action] = req.url.match(/^\/(live-rooms)\/([^/]+)\/(join|end)$/) ?? []
    if (req.method !== 'POST' || !endpoints.has(action)) { res.writeHead(404).end(); return }
    if (!req.headers['x-fixture-user']) { res.writeHead(401).end(); return }
    const reply = {
      status(status) { res.statusCode = status; return this },
      json(body) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); return this },
    }
    void endpoints.get(action)({ params: { roomId }, user: { id: req.headers['x-fixture-user'] } }, reply)
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  t.after(() => { http.closeAllConnections(); http.close() })

  async function post(roomId, action, uid) {
    const response = await fetch('http://127.0.0.1:' + http.address().port + '/live-rooms/' + roomId + '/' + action,
      { method: 'POST', headers: uid ? { 'x-fixture-user': uid } : {} })
    return { status: response.status, body: response.status === 401 ? null : await response.json() }
  }

  for (const type of ['voice', 'video']) {
    const id = type + '-room'
    records.set(id, { source_document_id: id, owner_user_id: 'creator', room_id: id,
      data: { room_type: type, status: 'live', host_user_id: 'creator', participant_ids: [] } })
    assert.equal((await post(id, 'join', 'creator')).body.viewerCanEnd, true)
    assert.equal((await post(id, 'join', 'guest')).body.viewerCanEnd, false)
    assert.equal((await post(id, 'end', '')).status, 401)
    assert.equal((await post(id, 'end', 'guest')).status, 400)
    assert.equal(records.get(id).data.status, 'live')
    const ended = await post(id, 'end', 'creator')
    assert.equal(ended.status, 200)
    assert.equal(ended.body.room.status, 'ended')
    assert.equal(ended.body.room.participant_count, 0)
    assert.equal((await post(id, 'join', 'guest')).status, 400)
    assert.deepEqual(events.at(-1), ['academy-voice:' + id, 'academyVoice:roomEnded', id])
  }

  const malformed = 'missing-host'
  records.set(malformed, { source_document_id: malformed, room_id: malformed, data: { status: 'live' } })
  assert.equal((await post(malformed, 'join', 'guest')).body.viewerCanEnd, false)
  assert.equal((await post(malformed, 'end', 'guest')).status, 400)
  assert.equal(events.length, 2)
})

test('both Academy lounge entry points consume the server capability and Voice does not show the connection diagnostic in the header', () => {
  for (const kind of ['Voice', 'Video']) {
    const jsx = readFileSync(new URL('../frontend/src/features/academy/Academy' + kind + 'Workspace.jsx', import.meta.url), 'utf8')
    assert.match(jsx, /viewerCanEnd: result\?\.viewerCanEnd === true/)
    assert.match(jsx, /\{isHost && \([\s\S]*?onClick=\{\(\) => setConfirmEndId\(activeId\)\}[\s\S]*?['"]End Live['"]/)
    if (kind === 'Voice') {
      const hero = between(jsx, '<section className="academy-lead-missions-hero">', '</section>')
      assert.doesNotMatch(hero, /Realtime connected|Connecting realtime/)
    }
  }
})


test('the built-in End Live dialog cancels safely and only submits an enabled confirmation', async () => {
  const jsx = readFileSync(new URL('../frontend/src/features/academy/AcademyEndLiveDialog.jsx', import.meta.url), 'utf8')
  const { transformWithOxc } = await import('../frontend/node_modules/vite/dist/node/index.js')
  const { code } = await transformWithOxc(
    jsx.replace(/^import.*$/gm, '').replace('export default ', ''), 'AcademyEndLiveDialog.jsx',
    { jsx: { runtime: 'classic' } })
  const render = runInNewContext(code + '\nAcademyEndLiveDialog', {
    React: { createElement: (tag, props, ...children) => ({ tag, props, children }) },
    useId: () => 'unique-label', AcademyLoungeDialog: 'AcademyLoungeDialog', YHUText: 'YHUText',
  })
  for (const kind of ['voice', 'video']) {
    let confirmed = 0, cancelled = 0, intercepted = 0
    const args = { kind, busy: false, onConfirm: () => { confirmed++ }, onCancel: () => { cancelled++ } }
    const tree = render(args)
    const [form] = tree.children
    const [header, actions] = form.children
    const [cancel, confirm] = actions.children
    assert.equal(header.children[1].children[0].props.value, 'End this ' + kind + ' room for everyone?')
    assert.equal(cancel.props.type, 'button')
    assert.equal(confirm.props.type, 'submit')
    cancel.props.onClick()
    tree.props.onClose()
    assert.equal(cancelled, 2)
    assert.equal(confirmed, 0)
    const event = { preventDefault: () => { intercepted++ } }
    form.props.onSubmit(event)
    assert.equal(confirmed, 1)
    const busy = render({ ...args, busy: true })
    busy.children[0].props.onSubmit(event)
    assert.equal(busy.children[0].children[1].children[0].props.disabled, true)
    assert.equal(confirmed, 1)
    assert.equal(intercepted, 2)
  }
})

test('each workspace end callback posts only for the confirmed current room and prevents double submission', async () => {
  for (const kind of ['Voice', 'Video']) {
    const jsx = readFileSync(new URL('../frontend/src/features/academy/Academy' + kind + 'Workspace.jsx', import.meta.url), 'utf8')
    assert.doesNotMatch(jsx, /window\.confirm/)
    assert.match(jsx, /confirmEndId === activeId &&/)
    assert.match(jsx, /onCancel=\{\(\) => setConfirmEndId\(null\)\} onConfirm=\{endRoom\}/)
    const handler = between(jsx, '  const endRoom =', '  const createRoom =')
    const activeRoom = { id: 'test-room', viewerCanEnd: true, host_user_id: 'creator' }
    let viewerId = 'guest'
    const calls = []
    const ctx = {
      roomId: room => room.id, activeRoom, activeRoomRef: { current: activeRoom },
      canEndAcademyLiveRoom,
      getStoredAuthToken: () => 'fixture.' + Buffer.from(JSON.stringify({ id: viewerId })).toString('base64url') + '.fixture',
      confirmEndId: activeRoom.id, endRequestRef: { current: false },
      setEnding: () => {}, apiFetch: async (...args) => { calls.push(args) },
      cleanupRtc: () => {}, stopMedia: () => {}, setActiveRoom: () => {}, loadRooms: async () => {}, onToast: () => {},
    }
    const onConfirm = runInNewContext(handler + '\nendRoom', ctx)
    await onConfirm()
    assert.equal(calls.length, 0)
    viewerId = 'creator'
    ctx.confirmEndId = 'other-room'
    await onConfirm()
    assert.equal(calls.length, 0)
    ctx.confirmEndId = activeRoom.id
    await Promise.all([onConfirm(), onConfirm()])
    assert.equal(calls.length, 1)
    assert.equal(calls[0][0], '/api/realtime/live-rooms/test-room/end')
    assert.equal(calls[0][1].method, 'POST')
  }
})

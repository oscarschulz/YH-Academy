import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { academyInboxAvatarSources } from '../frontend/src/features/academy/academyInboxAvatar.js'
const root = '../frontend/src/features/academy/'
const jsx = readFileSync(new URL(root + 'AcademyMessagesWorkspace.jsx', import.meta.url), 'utf8')
const css = readFileSync(new URL(root + 'AcademyShell.css', import.meta.url), 'utf8')

test('only the New Conversation dialog uses a transparent, blurred native backdrop', () => {
  assert.match(jsx, /dialog\.showModal\(\)/)
  assert.match(jsx, /<dialog\s+ref=\{newRoomDialog\}\s+className="academy-messages-new-room-modal"/)
  assert.match(css, /\.academy-messages-new-room-modal::backdrop\s*\{[^}]*background: transparent;[^}]*backdrop-filter: blur\(6px\)/)
})

test('selection stays in the second column, with the original start actions', () => {
  assert.match(css, /\.academy-messages-member-result\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) auto/)
  assert.match(jsx, /<li key=\{id\} className="academy-messages-member-result">\s*<MemberProfileLink[^>]+name=\{recipientLabel\}[^>]+>[\s\S]*?<\/MemberProfileLink>\s*<button/)
  assert.match(jsx, /<small dir="auto">\{handle\}<\/small>/)
  assert.match(jsx, /aria-label=\{memberUiCopy\("Select"\) \+ ' ' \+ recipientLabel\}/)
  assert.match(jsx, /aria-pressed=\{selected\}/)
  assert.match(jsx, /void createRoom\(\s*'dm'/)
  assert.match(jsx, /void createRoom\(\s*'group'/)
})

test('closing New Conversation resets the full recipient draft', () => {
  const start = jsx.indexOf('  const closeNewConversation =')
  const end = jsx.indexOf('  const filteredRooms =', start)
  assert.ok(start >= 0 && end > start)
  const state = { open: true, ids: ['old'], query: 'same display name', results: [{ id: 'old' }], busy: true, group: 'Draft' }
  const context = { setNewMessageOpen: x => { state.open = x }, setSelectedMembers: x => { state.ids = Array.from(x) }, setMemberQuery: x => { state.query = x }, setMemberResults: x => { state.results = Array.from(x) }, setMemberSearchBusy: x => { state.busy = x }, setGroupName: x => { state.group = x } }
  vm.runInNewContext(jsx.slice(start, end) + 'closeNewConversation()', context)
  assert.deepEqual(state, { open: false, ids: [], query: '', results: [], busy: false, group: '' })
  assert.match(jsx, /onClick=\{closeNewConversation\}/)
  assert.match(jsx, /if \(!createRoomBusy\) closeNewConversation\(\)/)
  assert.match(jsx, /event\.clientY > rect\.bottom\) closeNewConversation\(\)/)
  assert.match(jsx, /\}, \[memberQuery, newMessageOpen\]\)/)
  assert.match(jsx, /controller\.abort\(\)/)
})

test('room creation sends selected IDs across separate searches', async () => {
  const start = jsx.indexOf('  const createRoom =')
  const end = jsx.indexOf('\n        const createdRoom =', start)
  assert.ok(start >= 0 && end > start)
  const sent = []
  const notices = []
  const context = {
    selectedMembers: [{ id: 'first', label: 'First' }, { id: 'second', label: 'Second' }],
    memberResults: [{ id: 'second' }],
    groupName: ' QA group ',
    clean: x => x.trim(),
    setCreateRoomBusy() {},
    onToast: message => notices.push(message),
    apiFetch: async (url, options) => { sent.push({ url, method: options.method, payload: JSON.parse(options.body) }); return {} },
  }
  const createRoom = vm.runInNewContext(jsx.slice(start, end) + '\n} finally {}\n}\ncreateRoom', context)
  await createRoom('group')
  assert.deepEqual(sent, [{ url: '/api/realtime/rooms', method: 'POST', payload: { roomType: 'group', name: 'QA group', memberUserIds: ['first', 'second'] } }])
  context.selectedMembers.pop()
  await createRoom('group')
  assert.equal(sent.length, 1)
  assert.equal(notices.length, 1)
  await createRoom('dm')
  assert.deepEqual(sent[1].payload, { roomType: 'dm', targetUserId: 'first' })
  assert.match(jsx, /className="academy-messages-selected-members"/)
  assert.match(jsx, /memberUiCopy\("Remove"\) \+ ' ' \+ label/)
})

test('member search uses the existing upload when available and falls back for no photo or a YH default', () => {
  const upload = '/uploads/academy-profile/fixture.jpg'
  assert.deepEqual(academyInboxAvatarSources({ avatar: upload }), [upload])
  assert.deepEqual(academyInboxAvatarSources({ avatar: '/images/newlogojpg.jpg' }), [])
  assert.deepEqual(academyInboxAvatarSources({ cover_photo: '/uploads/cover.jpg' }), [])
  const avatar = readFileSync(new URL(root + 'AcademyInboxAvatar.jsx', import.meta.url), 'utf8')
  assert.match(avatar, /<svg[\s\S]*<circle/)
  assert.match(avatar, /onError=\{onError\}/)
})

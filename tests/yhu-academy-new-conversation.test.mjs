import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
  assert.match(jsx, /<li key=\{id\} className="academy-messages-member-result">\s*<span className="academy-messages-member-identity">\s*<AcademyInboxAvatar sources=\{academyInboxAvatarSources\(member\)\} \/>\s*<strong dir="auto">\{name\}<\/strong>\s*<\/span>\s*<button/)
  assert.match(jsx, /aria-pressed=\{selected\}/)
  assert.match(jsx, /void createRoom\(\s*'dm'/)
  assert.match(jsx, /void createRoom\(\s*'group'/)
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

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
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
  assert.match(jsx, /<li key=\{id\} className="academy-messages-member-result">\s*<strong dir="auto">\{name\}<\/strong>\s*<button/)
  assert.match(jsx, /aria-pressed=\{selected\}/)
  assert.match(jsx, /void createRoom\(\s*'dm'/)
  assert.match(jsx, /void createRoom\(\s*'group'/)
})

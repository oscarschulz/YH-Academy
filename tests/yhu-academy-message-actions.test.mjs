import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { academyMessageActions, positionAcademyMessageActions } from '../frontend/src/features/academy/academyMessageActions.js'

test('action labels map to the original commands and in-progress keys', () => {
  assert.deepEqual(academyMessageActions.map(({ action, busyPrefix, label }) => [action, busyPrefix, label]), [
    ['edit', 'edit', 'Edit'], ['unsend-me', 'hide', 'Unsend for Me'],
    ['unsend-everyone', 'delete', 'Unsend for Everyone'],
  ])
})

test('dropdown opens below and right-aligns to the trigger when there is room', () => {
  assert.deepEqual(positionAcademyMessageActions({top: 90,bottom: 126,right: 355}, {width: 175,height: 126}, {width: 390,height: 800}),
    {left:180,top:132,maxHeight:660})
})

test('bottom row flips up and narrow viewport clamps horizontally', () => {
  assert.deepEqual(positionAcademyMessageActions({top: 312,bottom: 348,right: 336}, {width: 174,height: 126}, {width: 320,height: 360}),
    {left:138,top:180,maxHeight:298})
  assert.equal(positionAcademyMessageActions({top:30,bottom:60,right:110}, {width:174,height:126}, {width:320,height:360}).left, 8)
})

test('existing author check still gates menu and existing handler owns all mutations', () => {
  const w = readFileSync(new URL('../frontend/src/features/academy/AcademyMessagesWorkspace.jsx', import.meta.url), 'utf8')
  const m = readFileSync(new URL('../frontend/src/features/academy/AcademyMessageActions.jsx', import.meta.url), 'utf8')
  assert.match(w, /const actionMessageId = own \? getMessageId\(message\) : ''/)
  assert.match(w, /onAction=\{action => void runMessageAction\(action, message\)\}/)
  assert.match(m, /aria-expanded=\{open\}/)
  assert.match(m, /createPortal\([\s\S]+document.body/)
  assert.match(m, /event.key !== 'Escape'/)
  assert.doesNotMatch(m, /socket\.emit|apiFetch/)
})

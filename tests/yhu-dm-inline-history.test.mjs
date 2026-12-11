import assert from 'node:assert/strict'
import test from 'node:test'
import { conversationHistoryState } from '../frontend/src/features/messages/conversationHistoryState.js'

test('cached messages remain visible during refresh and after a refresh error', () => {
  assert.equal(conversationHistoryState(2, true, false), 'messages')
  assert.equal(conversationHistoryState(2, false, true), 'messages')
})

test('a new thread does not look empty before its messages arrive', () => {
  assert.equal(conversationHistoryState(0, true, false), 'pending')
  assert.equal(conversationHistoryState(0, false, false), 'empty')
})

test('a failed empty history is an error, not a new conversation', () => {
  assert.equal(conversationHistoryState(0, false, true), 'error')
})

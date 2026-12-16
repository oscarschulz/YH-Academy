import test from 'node:test'
import assert from 'node:assert/strict'
import { plazaNotificationDestination } from '../frontend/src/features/plaza/plazaNotificationDestination.js'

test('Plaza alerts open the correct record without relying on session storage', () => {
  for (const [target, pathname, key] of [
    ['plaza-directory-chat', '/plaza/conversations', 'conversationId'],
    ['plazas-conversations', '/plaza/conversations', 'conversationId'],
    ['plaza-directory-request', '/plaza/requests', 'requestId'],
    ['plaza-requests', '/plaza/requests', 'requestId'],
    ['plaza-meetups', '/plaza/meetups', 'meetupId'],
    ['plaza-patron-desk', '/plaza/patron-desk', 'patronRequestId'],
  ]) {
    const result = new URL(plazaNotificationDestination(target, 'test&ref=1'), 'https://example.invalid')
    assert.equal(result.pathname, pathname, target)
    assert.deepEqual([...result.searchParams], [[key, 'test&ref=1']], target)
    assert.equal(plazaNotificationDestination(target, ''), pathname, target)
  }
  for (const target of ['__proto__', 'constructor', '/admin', 'universal-inbox', '']) {
    assert.equal(plazaNotificationDestination(target, 'fixture'), '')
  }
})

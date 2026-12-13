import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveAcademyDmPeer } from '../frontend/src/features/academy/academyDmPeer.js'

test('an authenticated recipient wins over member order and stale browser IDs', () => {
  assert.equal(resolveAcademyDmPeer({ recipient_id: 'peer' }, ['self', 'peer']), 'peer')
  assert.equal(resolveAcademyDmPeer({ recipientId: 'peer' }, ['peer', 'self'], 'old-alias'), 'peer')
  assert.equal(resolveAcademyDmPeer({ recipient_id: 'self' }, ['self', 'peer'], 'peer'), 'self')
})

test('partial room events do not guess or link to the viewer', () => {
  assert.equal(resolveAcademyDmPeer({}, ['self', 'peer'], 'self'), 'peer')
  assert.equal(resolveAcademyDmPeer({}, ['self', 'peer']), '')
  assert.equal(resolveAcademyDmPeer({}, ['self', 'peer'], 'old-alias'), '')
  assert.equal(resolveAcademyDmPeer({ recipient_id: 'self' }, ['self', 'peer'], 'self'), '')
  assert.equal(resolveAcademyDmPeer({ recipient_id: 'unrelated' }, ['self', 'peer'], 'self'), '')
  assert.equal(resolveAcademyDmPeer({}, ['self', 'peer', 'another'], 'self'), '')
})


import test from 'node:test'
import assert from 'node:assert/strict'
import {
  roadmapCheckpointKeys, readRoadmapCheckpoint, writeRoadmapCheckpoint, clearRoadmapCheckpoint,
} from '../frontend/src/features/academy/academyRoadmapCheckpoint.mjs'

const fixture = () => {
  const values = new Map()
  return () => ({ getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) })
}

test('saves the last visited step and the current answers, including after Back', () => {
  const storage = fixture()
  const keys = roadmapCheckpointKeys('build', { id: 'uid-1' })
  writeRoadmapCheckpoint(keys, 'build', { blockerText: 'unfinished' }, 5, storage)
  writeRoadmapCheckpoint(keys, 'build', { blockerText: 'latest' }, 3, storage)
  assert.deepEqual(readRoadmapCheckpoint(keys, 'build', storage), { phase: 3, form: { blockerText: 'latest' } })
})

test('isolates accounts and modes, and only clears the submitted mode', () => {
  const storage = fixture()
  const build = roadmapCheckpointKeys('build', { id: 'uid-1' })
  const rebuild = roadmapCheckpointKeys('rebuild', { id: 'uid-1' })
  const other = roadmapCheckpointKeys('build', { id: 'uid-2' })
  const unknown = roadmapCheckpointKeys('build')
  writeRoadmapCheckpoint(build, 'build', { answer: 'build' }, 4, storage)
  writeRoadmapCheckpoint(rebuild, 'rebuild', { answer: 'rebuild' }, 2, storage)
  writeRoadmapCheckpoint(unknown, 'build', { answer: 'private' }, 5, storage)
  assert.equal(readRoadmapCheckpoint(unknown, 'build', storage), null)
  assert.equal(readRoadmapCheckpoint(other, 'build', storage), null)
  clearRoadmapCheckpoint(build, 'build', storage)
  assert.equal(readRoadmapCheckpoint(build, 'build', storage), null)
  assert.equal(readRoadmapCheckpoint(rebuild, 'rebuild', storage).phase, 2)
})

test('preserves legacy answers, validates the phase, and does not revive a submitted legacy draft', () => {
  const storage = fixture()
  const keys = roadmapCheckpointKeys('build', { id: 'uid-1', email: 'TEST@example.invalid' })
  storage().setItem(keys.legacy, JSON.stringify({ version: 1, mode: 'build', form: { note: 'saved before patch' } }))
  assert.deepEqual(readRoadmapCheckpoint(keys, 'build', storage), { phase: 1, form: { note: 'saved before patch' } })
  assert.equal(readRoadmapCheckpoint(keys, 'rebuild', storage), null)
  writeRoadmapCheckpoint(keys, 'build', { note: 'newest' }, 17, storage)
  assert.deepEqual(readRoadmapCheckpoint(keys, 'build', storage), { phase: 1, form: { note: 'newest' } })
  clearRoadmapCheckpoint(keys, 'build', storage)
  assert.equal(readRoadmapCheckpoint(keys, 'build', storage), null)
})


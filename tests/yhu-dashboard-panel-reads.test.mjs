import test from 'node:test'
import assert from 'node:assert/strict'
import { loadDashboardPanels } from '../frontend/src/features/dashboard/dashboardPanelReads.mjs'

const tick = () => new Promise(resolve => setImmediate(resolve))

test('core progression is visible while the Academy ranking and Squad wait', async () => {
  const seen = new Map()
  let unlock
  const delayed = new Promise(resolve => { unlock = resolve })
  const load = loadDashboardPanels({
    verify: async () => ({ approved: true }),
    fetchPanel: async url => /leaderboard|squad/.test(url) ? delayed : { verified: true },
    isCurrent: () => true,
    onAccess() {},
    onPanel: (key, value) => seen.set(key, value),
  })
  await tick()
  assert.deepEqual([...seen.keys()].sort(), ['academy', 'federation', 'plaza'])
  assert.ok([...seen.values()].every(panel => panel.verified))
  unlock([])
  await load
  assert.deepEqual(seen.get('leaderboard'), [])
  assert.deepEqual(seen.get('squad'), [])
})

test('unapproved divisions do not fetch progression and failures do not hide other panels', async () => {
  const seen = new Map()
  const requested = []
  await loadDashboardPanels({
    verify: async division => {
      if (division === 'plazas') throw new Error('Unavailable')
      return { approved: division === 'academy' }
    },
    fallback: () => ({ approved: false }),
    fetchPanel: async url => {
      requested.push(url)
      if (url.includes('leaderboard')) throw new Error('Unavailable')
      return { verified: true }
    },
    isCurrent: () => true,
    onAccess() {},
    onPanel: (key, value) => seen.set(key, value),
  })
  assert.ok(requested.every(url => url.startsWith('/api/academy/')))
  assert.equal(seen.get('plaza'), null)
  assert.equal(seen.get('federation'), null)
  assert.equal(seen.get('leaderboard'), null)
  assert.deepEqual(seen.get('academy'), { verified: true })
})

test('stale results cannot update the active dashboard session', async () => {
  const seen = new Map()
  let current = true
  let unlock
  const delayed = new Promise(resolve => { unlock = resolve })
  const load = loadDashboardPanels({
    verify: async () => ({ approved: true }),
    fetchPanel: () => delayed,
    isCurrent: () => current,
    onAccess() {},
    onPanel: (key, value) => seen.set(key, value),
  })
  await tick()
  current = false
  unlock({ verified: true })
  await load
  assert.equal(seen.size, 0)
})

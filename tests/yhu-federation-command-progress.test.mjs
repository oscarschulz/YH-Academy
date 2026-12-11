import assert from 'node:assert/strict'
import test from 'node:test'
import { readFederationCommand, readFederationMyRequests } from '../frontend/src/features/federation/federationWorkspaceReads.js'

const allowed = { canEnterFederation: true, referrals: { total: 3 } }
const isApproved = me => me?.canEnterFederation === true
const apiError = status => Object.assign(new Error('API error'), { status })
const core = { command: { stats: { approvedMembers: 7 } } }

test('shows Command before a slow optional read and uses the single referral snapshot from /me', async () => {
  const calls = []
  let release
  const delayed = new Promise(resolve => { release = resolve })
  let initial
  const published = new Promise(resolve => { initial = resolve })
  const finished = readFederationCommand(async (url, options) => {
    calls.push(url)
    assert.equal(options.method, 'GET')
    assert.ok(options.signal instanceof AbortSignal)
    if (url.endsWith('/me')) return allowed
    if (url.endsWith('/command')) return core
    if (url.endsWith('/directory')) return delayed
    return {}
  }, initial)
  const early = await published
  assert.equal(early.me.referrals.total, 3)
  assert.deepEqual(early.settled[1].value, core)
  assert.equal(early.settled[0], undefined)
  assert.deepEqual(calls, ['/api/federation/me', '/api/federation/command'])
  release({ members: [] })
  assert.deepEqual((await finished).settled[0].value, { members: [] })
  assert.equal(calls.length, 7)
  assert.ok(!calls.includes('/api/federation/referrals'))
})

test('Command never publishes or fans out without access', async () => {
  const calls = []
  const data = await readFederationCommand(async url => {
    calls.push(url)
    if (url.endsWith('/command')) throw apiError(403)
    return { canEnterFederation: false }
  }, () => assert.fail())
  assert.deepEqual(data.settled, [])
  assert.deepEqual(calls, ['/api/federation/me', '/api/federation/command'])
})

test('optional Command errors are reported without preventing the core render', async () => {
  let published = false
  const data = await readFederationCommand(async url => {
    if (url.endsWith('/me')) return allowed
    if (url.endsWith('/command')) return core
    if (url.endsWith('/directory')) throw apiError(500)
    return {}
  }, () => { published = true })
  assert.equal(published, true)
  assert.equal(data.settled[0].status, 'rejected')
  assert.equal(data.settled[0].reason.status, 500)
})

test('invalid or denied core Command response is never shown as success', async () => {
  for (const result of [{}, apiError(403)]) {
    await assert.rejects(readFederationCommand(async url => {
      if (url.endsWith('/me')) return allowed
      if (url.endsWith('/command') && result instanceof Error) throw result
      return result
    }, () => assert.fail()), result instanceof Error ? { status: 403 } : /could not be verified/)
  }
})

test('My Requests preserves access checking and distinguishes legitimate empty from failed', async () => {
  const calls = []
  const noAccess = await readFederationMyRequests(async url => { calls.push(url); return { canEnterFederation: false } }, isApproved)
  assert.deepEqual(noAccess.requests, [])
  assert.deepEqual(calls, ['/api/federation/me'])
  await assert.rejects(readFederationMyRequests(async url => url.endsWith('/me') ? allowed : {}, isApproved), /could not be verified/)
  await assert.rejects(readFederationMyRequests(async url => { if (url.endsWith('/me')) return allowed; throw apiError(500) }, isApproved), { status: 500 })
  assert.deepEqual((await readFederationMyRequests(async url => url.endsWith('/me') ? allowed : { requests: [] }, isApproved)).requests, [])
})

test('starts the independently protected Command read while /me is still pending', async () => {
  let finishMe, started, published = false
  const waiting = new Promise(resolve => { finishMe = resolve })
  const coreStarted = new Promise(resolve => { started = resolve })
  const pending = readFederationCommand(async url => {
    if (url.endsWith('/me')) return waiting
    if (url.endsWith('/command')) { started(); return core }
    return {}
  }, () => { published = true })
  await coreStarted
  assert.equal(published, false)
  finishMe(allowed)
  await pending
  assert.equal(published, true)
})

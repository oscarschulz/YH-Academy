import assert from 'node:assert/strict'
import test from 'node:test'
import { readFederationCommand, readFederationMyRequests } from '../frontend/src/features/federation/federationWorkspaceReads.js'

const commandUrl = '/api/federation/command?includeOverview=1'
const isCommand = url => url === commandUrl

const allowed = { canEnterFederation: true }
const isApproved = me => me?.canEnterFederation === true
const apiError = status => Object.assign(new Error('API error'), { status })
const core = { command: { stats: { approvedMembers: 7 } } }

test('shows Command before optional reads and requests referrals separately', async () => {
  const calls = []
  let release
  const delayed = new Promise(resolve => { release = resolve })
  let initial
  const published = new Promise(resolve => { initial = resolve })
  const finished = readFederationCommand(async (url, options) => {
    calls.push(url)
    assert.equal(options.method, 'GET')
    assert.ok(options.signal instanceof AbortSignal)
    if (url.includes('/me?')) return allowed
    if (isCommand(url)) return core
    if (url.endsWith('/directory')) return delayed
    if (url.endsWith('/referrals')) return { referrals: { total: 3 } }
    return {}
  }, initial)
  const early = await published
  assert.equal(early.me.referrals, undefined)
  assert.deepEqual(early.settled[1].value, core)
  assert.equal(early.settled[0], undefined)
  assert.deepEqual(calls, ['/api/federation/me?includeReferrals=0', commandUrl])
  release({ members: [] })
  assert.deepEqual((await finished).settled[0].value, { members: [] })
  assert.equal(calls.length, 8)
  assert.equal((await finished).settled[2].value.referrals.total, 3)
})

test('Command never publishes or fans out without access', async () => {
  const calls = []
  const data = await readFederationCommand(async url => {
    calls.push(url)
    if (isCommand(url)) throw apiError(403)
    return { canEnterFederation: false }
  }, () => assert.fail())
  assert.deepEqual(data.settled, [])
  assert.deepEqual(calls, ['/api/federation/me?includeReferrals=0', commandUrl])
})

test('optional Command errors are reported without preventing the core render', async () => {
  let published = false
  const data = await readFederationCommand(async url => {
    if (url.includes('/me?')) return allowed
    if (isCommand(url)) return core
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
      if (url.includes('/me?')) return allowed
      if (isCommand(url) && result instanceof Error) throw result
      return result
    }, () => assert.fail()), result instanceof Error ? { status: 403 } : /could not be verified/)
  }
})

test('My Requests preserves access checking and distinguishes legitimate empty from failed', async () => {
  const calls = []
  const noAccess = await readFederationMyRequests(async url => {
    calls.push(url)
    if (url.includes('my-requests')) throw apiError(403)
    return { canEnterFederation: false }
  }, isApproved)
  assert.deepEqual(noAccess.requests, [])
  assert.deepEqual(calls, ['/api/federation/me?includeReferrals=0', '/api/federation/connect/my-requests'])
  await assert.rejects(readFederationMyRequests(async url => url.includes('/me?') ? allowed : {}, isApproved), /could not be verified/)
  await assert.rejects(readFederationMyRequests(async url => { if (url.includes('/me?')) return allowed; throw apiError(500) }, isApproved), { status: 500 })
  assert.deepEqual((await readFederationMyRequests(async url => url.includes('/me?') ? allowed : { requests: [] }, isApproved)).requests, [])
})

test('starts the independently protected Command read while /me is still pending', async () => {
  let finishMe, started, published = false
  const waiting = new Promise(resolve => { finishMe = resolve })
  const coreStarted = new Promise(resolve => { started = resolve })
  const pending = readFederationCommand(async url => {
    if (url.includes('/me?')) return waiting
    if (isCommand(url)) { started(); return core }
    return {}
  }, () => { published = true })
  await coreStarted
  assert.equal(published, false)
  finishMe(allowed)
  await pending
  assert.equal(published, true)
})
test('Command retries a temporary Referrals GET once without rereading the core', async () => {
  const calls = []
  const result = await readFederationCommand(async (url, options) => {
    calls.push(url)
    if (url.includes('/me?')) return allowed
    if (isCommand(url)) return core
    if (!url.endsWith('/referrals')) return {}
    assert.equal(options.method, 'GET')
    if (calls.filter(call => call === url).length === 1) throw apiError(503)
    return { referrals: { total: 4, recent: [] } }
  })
  assert.equal(result.settled[2].value.referrals.total, 4)
  assert.equal(calls.filter(url => url.endsWith('/referrals')).length, 2)
  assert.equal(calls.filter(url => isCommand(url)).length, 1)
})

test('Command preserves Referrals failures after a retry and never retries denied or rate-limited responses', async () => {
  for (const [status, attempts] of [[503, 2], [403, 1], [429, 1]]) {
    let reads = 0
    const result = await readFederationCommand(async url => {
      if (url.includes('/me?')) return allowed
      if (isCommand(url)) return core
      if (!url.endsWith('/referrals')) return {}
      reads += 1
      throw apiError(status)
    })
    assert.equal(reads, attempts)
    assert.equal(result.settled[2].status, 'rejected')
    assert.equal(result.settled[2].reason.status, status)
  }
})


test('uses bundled data on first render and omits three redundant reads', async () => {
  const calls = []
  const overview = { members: [{ id: 'member-1' }], referrals: { total: 3, recent: [] }, requests: [] }
  let first
  const result = await readFederationCommand(async url => {
    calls.push(url)
    if (url.includes('/me?')) return allowed
    if (isCommand(url)) return { ...core, overview }
    return {}
  }, value => { first = value })
  assert.deepEqual(calls, [
    '/api/federation/me?includeReferrals=0', commandUrl,
    '/api/federation/deal-rooms', '/api/federation/influence?limit=50', '/api/federation/connect/opportunities',
  ])
  assert.deepEqual(first.settled[0].value, { members: overview.members })
  assert.deepEqual(first.settled[2].value, { referrals: overview.referrals })
  assert.deepEqual(result.settled[6].value, { requests: [] })
})

test('invalid or missing optional bundle fields use the original endpoints', async () => {
  const calls = []
  const result = await readFederationCommand(async url => {
    calls.push(url)
    if (url.includes('/me?')) return allowed
    if (isCommand(url)) return { ...core, overview: { members: [], referrals: { total: 99 }, requests: null } }
    return url.endsWith('/referrals') ? { referrals: { total: 2, recent: [] } } : {}
  })
  assert.ok(!calls.includes('/api/federation/directory'))
  assert.ok(calls.includes('/api/federation/connect/my-requests'))
  assert.ok(calls.includes('/api/federation/referrals'))
  assert.equal(result.settled[2].value.referrals.total, 2)
})

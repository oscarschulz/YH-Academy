import assert from 'node:assert/strict'
import test from 'node:test'
import { readFederationDirectory, readFederationReferralOverview } from '../frontend/src/features/federation/federationWorkspaceReads.js'

const allowed = { canEnterFederation: true }
const mini = { member: { id: 'qa' }, ...allowed, referrals: { total: 2 } }
const directory = { members: [{ id: 'qa-member' }] }
const failure = status => Object.assign(new Error('API error'), { status })
const readers = ({ access = allowed, result = directory } = {}) => {
  const seen = []
  return { seen, request: async (url, options) => {
    seen.push(url)
    assert.equal(options.method, 'GET')
    assert.equal(options.cache, 'no-store')
    assert.ok(options.signal instanceof AbortSignal)
    const data = url.endsWith('/application-status') ? access : result
    if (data instanceof Error) throw data
    return data
  } }
}

test('uses the official referral snapshot from exactly one request', async () => {
  const seen = []
  const data = await readFederationReferralOverview(async url => { seen.push(url); return mini })
  assert.equal(data.referrals.total, 2)
  assert.deepEqual(seen, ['/api/federation/me'])
})

test('unapproved referrals can render locked without another request', async () => {
  const data = await readFederationReferralOverview(async () => ({ canEnterFederation: false }))
  assert.equal(data.canEnterFederation, false)
})

test('rejects a missing snapshot rather than claiming there are no referrals', async () => {
  await assert.rejects(readFederationReferralOverview(async () => allowed), /snapshot was not returned/)
})

test('approved Directory uses lightweight application status and the authoritative list', async () => {
  const api = readers()
  assert.deepEqual(await readFederationDirectory(api.request), { me: allowed, members: directory.members })
  assert.deepEqual(api.seen, ['/api/federation/application-status', '/api/federation/directory'])
})

test('denied and unapproved Directory disclose no members', async () => {
  const access = { canEnterFederation: false }
  for (const result of [directory, failure(403)]) {
    assert.deepEqual(await readFederationDirectory(readers({ access, result }).request), { me: access, members: [] })
  }
})

test('a server failure still fails explicitly and a clean retry recovers', async () => {
  await assert.rejects(readFederationDirectory(readers({ result: failure(500) }).request), { status: 500 })
  assert.equal((await readFederationDirectory(readers().request)).members.length, 1)
})

test('approved state cannot override a protected endpoint denial or malformed response', async () => {
  await assert.rejects(readFederationDirectory(readers({ result: failure(403) }).request), { status: 403 })
  await assert.rejects(readFederationDirectory(readers({ result: {} }).request), /did not return/)
})


import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import test from 'node:test'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../backend/repositories/yhuUsersSupabaseRepo.js', import.meta.url), 'utf8')
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8')

function fixture({ rows, gatewayLimit = 2, failOnce = false, dropOne = false } = {}) {
  const calls = []
  let dropped = false
  const admin = {
    from(name) {
      assert.equal(name, 'yhu_users')
      return {
        select(fields, opts) {
          if (opts?.head) return Promise.resolve({ count: rows.length, error: null })
          assert.equal(fields, '*')
          let after = ''
          return {
            order(col, opts) {
              assert.equal(col, 'id')
              assert.equal(opts.ascending, true)
              return this
            },
            gt(col, id) {
              assert.equal(col, 'id')
              after = id
              return this
            },
            range(start, end) {
              return Promise.resolve({ data: rows.slice(start, Math.min(end + 1, start + gatewayLimit)), error: null })
            },
            limit(want) {
              calls.push(after)
              if (failOnce && !dropped) {
                dropped = true
                return Promise.resolve({ data: null, error: { code: 'TEMP' } })
              }
              return Promise.resolve({
                data: rows.filter(r => r.id > after && !(dropOne && r.id === 'd')).slice(0, Math.min(want, gatewayLimit)),
                error: null,
              })
            },
          }
        },
      }
    },
  }
  const context = {
    module: { exports: {} },
    require: name => name.endsWith('supabaseAdmin') ? { yhuSupabaseAdmin: admin } : require(name),
    console: { error() {} },
  }
  vm.runInNewContext(source, context)
  return { repo: context.module.exports, calls }
}

const rows = [
  { id: 'a', firebase_uid: 'member-x' },
  { id: 'b', user_id: 'member-x' },
  { id: 'c', user_id: 'member-y' },
  { id: 'd', user_id: 'member-z' },
]

test('short successful pages formerly threw; Federation scans every row and preserves canonical UID priority', async () => {
  const { repo, calls } = fixture({ rows })
  const result = await repo.listCanonicalUsers({ federationRead: true })
  assert.equal(JSON.stringify(result.map(it => [it.uid, it.row.id])), JSON.stringify([
    ['member-x', 'b'], ['member-y', 'c'], ['member-z', 'd'],
  ]))
  assert.deepEqual(calls, ['', 'b'])
  await assert.rejects(repo.listCanonicalUsers(), /Incomplete canonical user page/)
})

test('transient backend failures retry, genuinely incomplete scans and ambiguity still reject', async () => {
  const { repo, calls } = fixture({ rows, failOnce: true })
  assert.equal((await repo.listCanonicalUsers({ federationRead: true })).length, 3)
  assert.deepEqual(calls, ['', '', 'b'])
  const missing = fixture({ rows, dropOne: true })
  await assert.rejects(missing.repo.listCanonicalUsers({ federationRead: true }), /Incomplete canonical user keyset page/)
  const duplicate = fixture({ rows: [...rows, { id: 'e', user_id: 'member-z' }] })
  await assert.rejects(duplicate.repo.listCanonicalUsers({ federationRead: true }), /Ambiguous canonical/)
})

function entryPoints({ requestsFail = false, scanFail = false } = {}) {
  const routes = new Map()
  function declaration(start, close) {
    const from = server.indexOf(start)
    assert.notEqual(from, -1, 'Missing server declaration: ' + start)
    const tail = server.slice(from)
    // Match the declaration’s own top-level closing line, not the next route.
    const end = tail.search(close)
    assert.notEqual(end, -1, 'Unclosed server declaration: ' + start)
    return tail.slice(0, end) + tail.slice(end).match(close)[0]
  }
  const source = [
    declaration('function buildFederationDirectoryResult', /^\}\r?$/m),
    declaration('function buildFederationReferralSnapshot', /^\}\r?$/m),
    declaration("app.get('/api/federation/command'", /^\}\);\r?$/m),
    declaration("app.get('/api/federation/referrals'", /^\}\);\r?$/m),
    declaration("app.get('/api/federation/me'", /^\}\);\r?$/m),
    declaration('async function listFederationMergedRequestsForUser', /^\}\r?$/m),
    declaration("app.get('/api/federation/connect/my-requests'", /^\}\);\r?$/m),
  ].join('\n')
  const noop = () => {}
  let referralCalls = 0
  let canonicalScans = 0
  const federationState = { approved: true, member: { referralCode: 'YHF-QA' }, userId: 'test', user: {} }
  vm.runInNewContext(source, {
    app: { get: (route, ...handlers) => routes.set(route, handlers.at(-1)) },
    requireApiUser: noop,
    requireFederationApiAccess: noop,
    getFederationUserState: async () => federationState,
    listFederationCanonicalServerUserRecords: async () => {
      canonicalScans++
      return [
        { uid: 'visible', user: { hasFederationAccess: true, federationApplication: { referralCodeUsed: 'yhf-qa', status: 'approved' } } },
        { uid: 'hidden', user: { hasFederationAccess: true, hidden: true, federationApplication: { referralCodeUsed: 'OTHER' } } },
      ]
    },
    isVisibleFederationDirectoryCard: ({ user }) => !user.hidden,
    mapFederationMemberUserRecord: (id, user) => ({ id, name: user.name || id }),
    mapFederationConnectTimestamp: s => String(s ?? ''),
    countSupabaseFederationReadyLeadMissions: async () => 4,
    sanitizeText: s => String(s ?? ''),
    getUserDivisionOverride: () => null,
    getFederationReferralSnapshot: async () => {
      referralCalls++
      if (scanFail) throw new Error('Incomplete canonical user page.')
      return { total: 1, recent: [] }
    },
    listFederationSupabaseRequestsForUser: async () => { if (requestsFail) throw new Error('DB unavailable'); return [] },
    listFederationFirebaseRequestsForUser: async () => [],
    mergeFederationRowsById: (primary, fallback) => [...primary, ...fallback],
    console: { error() {} },
  })
  return {
    get referralCalls() { return referralCalls },
    get canonicalScans() { return canonicalScans },
    async get(path, query = {}) {
      const response = { statusCode: 200, headers: {}, set(name, value) { this.headers[name] = value; return this }, status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } }
      await routes.get(path)({ query, user: { id: 'test' }, federationState }, response)
      return response
    },
  }
}

test('actual /me route preserves verified membership while isolating degraded optional referrals', async () => {
  const entry = entryPoints({ scanFail: true })
  const lite = await entry.get('/api/federation/me', { includeReferrals: '0' })
  assert.equal(lite.statusCode, 200)
  assert.equal(lite.body.canEnterFederation, true)
  assert.equal(entry.referralCalls, 0)
  const legacy = await entry.get('/api/federation/me')
  assert.equal(legacy.statusCode, 200)
  assert.equal(legacy.body.canEnterFederation, true)
  assert.equal(legacy.body.referrals, null)
  assert.equal(entry.referralCalls, 1)
})

test('actual My Requests route never treats an unavailable primary and empty legacy store as a genuine empty list', async () => {
  const fail = await entryPoints({ requestsFail: true }).get('/api/federation/connect/my-requests')
  assert.equal(fail.statusCode, 503)
  assert.equal(fail.body.requests, undefined)
  const ok = await entryPoints().get('/api/federation/connect/my-requests')
  assert.equal(ok.statusCode, 200)
  assert.equal(ok.body.requests.length, 0)
})

test('Command reuses one canonical scan for the opted-in overview and leaves other callers unchanged', async () => {
  const noBundle = entryPoints()
  const plain = await noBundle.get('/api/federation/command')
  assert.equal(plain.statusCode, 200)
  assert.equal(plain.body.overview, undefined)
  const entry = entryPoints()
  const response = await entry.get('/api/federation/command', { includeOverview: '1' })
  assert.equal(response.statusCode, 200)
  assert.equal(entry.canonicalScans, 1)
  assert.equal(response.headers['Cache-Control'], 'private, no-store')
  assert.deepEqual(Array.from(response.body.overview.members, row => row.id), ['visible'])
  assert.equal(response.body.overview.referrals.total, 1)
  assert.equal(response.body.overview.referrals.approved, 1)
  assert.equal(response.body.overview.referrals.recent[0].userId, 'visible')
  assert.equal(response.body.overview.requests.length, 0)
})

test('Referrals only includes viewer metadata when requested and keeps it off shared caches', async () => {
  const entry = entryPoints()
  const old = await entry.get('/api/federation/referrals')
  assert.equal(old.statusCode, 200)
  assert.equal(old.body.access, undefined)
  const enriched = await entry.get('/api/federation/referrals', { includeAccess: '1' })
  assert.equal(enriched.statusCode, 200)
  assert.equal(enriched.headers['Cache-Control'], 'private, no-store')
  assert.equal(enriched.body.access.canEnterFederation, true)
  assert.equal(enriched.body.access.member.referralCode, 'YHF-QA')
  assert.deepEqual(enriched.body.referrals, old.body.referrals)
})

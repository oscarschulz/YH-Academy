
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
    declaration("app.get('/api/federation/me'", /^\}\);\r?$/m),
    declaration('async function listFederationMergedRequestsForUser', /^\}\r?$/m),
    declaration("app.get('/api/federation/connect/my-requests'", /^\}\);\r?$/m),
  ].join('\n')
  const noop = () => {}
  let referralCalls = 0
  vm.runInNewContext(source, {
    app: { get: (route, ...handlers) => routes.set(route, handlers.at(-1)) },
    requireApiUser: noop,
    requireFederationApiAccess: noop,
    getFederationUserState: async () => ({ approved: true, member: { referralCode: 'YHF-QA' }, userId: 'test', user: {} }),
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
    async get(path, query = {}) {
      const response = { statusCode: 200, status(code) { this.statusCode = code; return this }, json(body) { this.body = body; return this } }
      await routes.get(path)({ query, user: { id: 'test' } }, response)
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

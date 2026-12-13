import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const repoSource = read('../backend/repositories/yhuUsersSupabaseRepo.js')
const dashboardSource = read('../frontend/src/features/dashboard/dashboardAccess.js')
const serverSource = read('../server.js')

function repoFixture(raw, publicMeta = {}) {
  let row = raw ? { id: 'row-1', data_hash: 'initial', raw_data: raw, data: raw, public_meta: publicMeta } : null
  const admin = { from(table) {
    assert.equal(table, 'yhu_users')
    let update, inserted
    const clauses = []
    return {
      update(patch) { update = patch; return this },
      insert(patch) { inserted = patch; return this },
      select() { return this },
      eq(key, value) { clauses.push([key, value]); return this },
      limit() { return this },
      async single() {
        row = { id: 'row-1', ...inserted }
        return { data: row }
      },
      async maybeSingle() {
        if (update) {
          assert.deepEqual(clauses, [['id', 'row-1'], ['data_hash', row.data_hash]])
          row = { ...row, ...update }
        }
        return { data: row }
      }
    }
  } }
  const module = { exports: {} }
  vm.runInNewContext(repoSource, {
    module,
    require: key => key.endsWith('supabaseAdmin') ? { yhuSupabaseAdmin: admin } : require(key),
  })
  return module.exports
}

test('a profile sync cannot erase newly submitted Plaza or Federation applications or the admin override', async () => {
  const repo = repoFixture({ authSessionVersion: 0 }, { hasPlazaAccess: false, hasFederationAccess: false })
  const plaza = { id: 'plaza-test', status: 'Under Review', submittedAt: '2026-01-01T00:00:00Z' }
  const federation = { id: 'federation-test', status: 'Under Review' }
  await repo.patchByUid('member', {
    plazaApplication: plaza,
    plazaAccessStatus: 'under review',
    hasPlazaAccess: false,
    federationApplication: federation,
    federationApplicationStatus: 'Under Review',
    hasFederationAccess: false,
    divisionApplicationOverrides: { plaza: { unlocked: true, reason: 'fixture' } },
    divisionTutorials: { plazas: { completedVersion: 1, completionMethod: 'seen' }, federation: { completedVersion: 1, completionMethod: 'seen' } },
  })
  const fresh = await repo.upsertFromFirestoreUser('member', {
    authSessionVersion: 0,
    name: 'New display name',
    hasPlazaAccess: true,
    plazaMembershipStatus: 'rejected',
    academyApplication: { id: 'academy-test', status: 'Approved' },
  })
  assert.equal(fresh.raw_data.name, 'New display name')
  assert.equal(fresh.raw_data.academyApplication.status, 'Approved')
  assert.equal(fresh.raw_data.plazaApplication.id, plaza.id)
  assert.equal(fresh.data.federationApplication.id, federation.id)
  assert.equal(fresh.raw_data.plazaMembershipStatus, undefined)
  assert.equal(fresh.raw_data.divisionApplicationOverrides.plaza.unlocked, true)
  assert.equal(fresh.data.divisionTutorials.plazas.completionMethod, 'seen')
  assert.equal(fresh.data.divisionTutorials.federation.completionMethod, 'seen')
  assert.equal(fresh.public_meta.hasPlazaAccess, false)
  assert.equal(fresh.public_meta.hasFederationAccess, false)
  assert.equal(fresh.data_hash, createHash('sha256').update(JSON.stringify(fresh.raw_data)).digest('hex'))
})

test('existing canonical decisions survive older Firebase decisions, but legacy-only imports still work', async () => {
  const repo = repoFixture({
    authSessionVersion: 0,
    plazaApplication: { id: 'plaza-test', status: 'Rejected' },
    plazaApplicationStatus: 'Rejected',
    hasPlazaAccess: false
  }, { plazaApplicationStatus: 'Approved', hasPlazaAccess: true })
  const next = await repo.upsertFromFirestoreUser('member', {
    authSessionVersion: 0,
    plazaApplication: { id: 'old', status: 'Approved' },
    hasPlazaAccess: true,
    federationApplication: { id: 'legacy-fed', status: 'Under Review' },
  })
  assert.equal(next.raw_data.plazaApplication.status, 'Rejected')
  assert.equal(next.public_meta.hasPlazaAccess, false)
  assert.equal(next.raw_data.federationApplication.id, 'legacy-fed')
  const imported = await repoFixture(null).upsertFromFirestoreUser('old-member', {
    plazaApplication: { id: 'legacy-plaza', status: 'Under Review' },
  })
  assert.equal(imported.raw_data.plazaApplication.id, 'legacy-plaza')
})

test('Plaza status prefers the saved application decision to stale top-level rejected metadata', async () => {
  const start = serverSource.indexOf('function normalizePlazaAccessStatus(')
  const end = serverSource.indexOf('async function requirePlazaApiAccess', start)
  const row = { data: {
    plazaApplication: { id: 'plaza-reapplied', status: 'Under Review' },
    plazaApplicationStatus: 'Rejected',
    plazaMembershipStatus: 'rejected',
    plazaAccessStatus: 'rejected',
    hasPlazaAccess: false,
  } }
  const ctx = {
    sanitizeText: value => String(value ?? '').trim(),
    isLocalSuperdevIdentity: () => false,
    yhuUsersSupabaseRepo: { getByUid: async () => row },
    getServerSupabaseAuthUser: r => r.data,
    getUserDivisionOverride: () => null,
    app: { get() {} },
  }
  vm.runInNewContext(serverSource.slice(start, end), ctx)
  const status = await ctx.getPlazaAccessSnapshotForUser('member')
  assert.equal(status.hasApplication, true)
  assert.equal(status.applicationStatus, 'under review')
  assert.equal(status.canEnterPlaza, false)
})

function dashboardFixture(apiFetch) {
  const storage = new Map()
  const ctx = {
    apiFetch, getStoredAuthToken: () => 'qa-token',
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  }
  vm.runInNewContext(dashboardSource.replace(/^import [^\r\n]*\r?\n/, '').replace(/\bexport /g, '') +
    '\nObject.assign(globalThis, { verifyDivisionAccess, requireSavedApplication, rememberSubmittedApplication, getCachedDivisionAccessState })', ctx)
  return ctx
}

for (const [division, capability] of [['academy', 'canEnterAcademy'], ['plazas', 'canEnterPlaza'], ['federation', 'canEnterFederation']]) {
  test(division + ': only a valid receipt triggers confirmation and a pre-submit GET is discarded', async () => {
    let resolveOld, requests = 0
    const application = { id: 'app-1', status: 'Under Review' }
    const confirmed = { success: true, hasApplication: true, application, applicationStatus: 'Under Review', [capability]: false }
    const ctx = dashboardFixture(() => ++requests === 1 ? new Promise(ok => { resolveOld = ok }) : Promise.resolve(confirmed))
    for (const response of [{}, { success: true }, { success: true, application: [] }, { success: false, application }]) {
      assert.throws(() => ctx.requireSavedApplication(response), /draft was kept/)
    }
    assert.equal(ctx.requireSavedApplication(confirmed).id, 'app-1')
    const first = ctx.verifyDivisionAccess(division)
    ctx.rememberSubmittedApplication(division, confirmed)
    resolveOld({ success: true, hasApplication: false })
    const fresh = await first
    assert.equal(fresh.pending, true)
    assert.equal(fresh.approved, false)
    assert.equal(fresh.hasApplication, true)
    assert.equal(ctx.getCachedDivisionAccessState(division).pending, true)
    assert.equal(requests, 2)
    const invalid = dashboardFixture(async () => ({}))
    await assert.rejects(invalid.verifyDivisionAccess(division), /Unable to verify/)
  })
}

test('Federation recognizes a pending status on a legacy record without a nested form', async () => {
  const ctx = dashboardFixture(async () => ({ success: true, hasApplication: false, applicationStatus: 'Under Review' }))
  assert.equal((await ctx.verifyDivisionAccess('federation')).pending, true)
})


test('real Plaza POST persists a resubmission, survives a profile sync, and returns the same record on retry', async () => {
  const repo = repoFixture({
    plazaApplication: { id: 'plaza-old', status: 'Rejected' },
    plazaApplicationStatus: 'Rejected', hasPlazaAccess: false,
  }, { plazaApplicationStatus: 'Rejected', plazaMembershipStatus: 'rejected', plazaAccessStatus: 'rejected' })
  const take = (a, b) => {
    const start = serverSource.indexOf(a)
    const end = serverSource.indexOf(b, start)
    assert.ok(start >= 0 && end > start, a)
    return serverSource.slice(start, end)
  }
  const routes = new Map()
  const ctx = {
    app: { post: (paths, ...handlers) => routes.set(paths[0], handlers.at(-1)) },
    requireApiUser() {},
    sanitizeText: value => String(value ?? '').trim(),
    isLocalSuperdevIdentity: () => false,
    getServerSupabaseAuthUser: row => ({ ...row.raw_data, ...row.data, ...row.public_meta }),
    getUserDivisionOverride: () => null,
    yhuUsersSupabaseRepo: repo,
    rejectIfAcademyProgressionLocked: () => false,
    resolveServerDivisionApplicationTrack: () => 'academy_progression',
    buildServerDivisionGatePayloadForUser: async () => ({ academySignalSnapshot: {}, academyUnlockRequirement: {} }),
    console,
  }
  vm.runInNewContext([
    take('function normalizePlazaAccessStatus(', 'async function requirePlazaApiAccess'),
    take('function normalizePlazaApplicationShort(', 'const YH_PLAZA_ACADEMY_UNLOCK_SCORE'),
    take('function normalizePlazaMembershipType(', 'function parseAdminEmailList('),
  ].join('\n'), ctx)
  const req = {
    user: { id: 'member' },
    body: {
      membershipType: 'academy', email: 'member@example.invalid', fullName: 'Synthetic Member',
      age: 27, currentProject: 'QA mock', resourcesNeeded: 'Readback', joinedAt: 'Earlier',
      learntSoFar: 'Project planning', contribution: 'Documentation', wantsPatron: 'no',
      country: 'Philippines', wantsMarketplace: 'no', howHeard: 'Fixture',
    },
  }
  async function submit() {
    const res = { code: 200, status(n) { this.code = n; return this }, json(body) { this.body = body; return this } }
    await routes.get('/api/plaza/application')(req, res)
    return res
  }
  const saved = await submit()
  assert.equal(saved.code, 201)
  assert.equal(saved.body.application.status, 'Under Review')
  const canonical = await repo.getByUid('member')
  assert.equal(canonical.public_meta.plazaAccessStatus, 'under review')
  await repo.upsertFromFirestoreUser('member', {
    authSessionVersion: 0, name: 'Changed profile',
    plazaApplication: { id: 'plaza-old', status: 'Rejected' },
    plazaApplicationStatus: 'Rejected',
  })
  const snapshot = await ctx.getPlazaAccessSnapshotForUser('member')
  assert.equal(snapshot.application.id, saved.body.application.id)
  assert.equal(snapshot.applicationStatus, 'under review')
  assert.equal(snapshot.canEnterPlaza, false)
  const retry = await submit()
  assert.equal(retry.code, 200)
  assert.equal(retry.body.application.submittedAt, saved.body.application.submittedAt)
})


test('admin changes validated against an older canonical revision do not overwrite a newer write', async () => {
  const repo = repoFixture({ plazaApplication: { id: 'p', status: 'Under Review' } })
  const before = await repo.getByUid('member')
  await repo.patchByUid('member', { updatedAt: '2026-01-01T00:00:00Z', displayName: 'Changed profile' })
  await assert.rejects(
    repo.patchByUid('member', { plazaApplication: { id: 'p', status: 'Approved' } }, { expectedDataHash: before.data_hash }),
    error => error.statusCode === 409
  )
  assert.equal((await repo.getByUid('member')).data.plazaApplication.status, 'Under Review')
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../academyControllers.js', import.meta.url), 'utf8')
const from = source.indexOf('/* PATCH: Universe division tutorial persistence v2 */')
const to = source.indexOf('/* END PATCH: Universe division tutorial persistence v2 */', from)
assert.ok(from >= 0 && to > from)

const old = { completedVersion: 1, completedAt: '2025-01-01T00:00:00.000Z', completionMethod: 'skip', approvalToken: 'plazas:old-approval' }
const approved = { plazaApplication: { status: 'Approved', reviewedAt: '2026-12-13T00:00:00Z' }, hasFederationAccess: true }
function fixtures({ canonical = approved, legacy = {}, legacyOutage = false } = {}) {
  let row = { data_hash: '0', raw_data: structuredClone(canonical), data: structuredClone(canonical) }
  let writes = 0, legacyWrites = 0
  const ctx = {
    exports: {},
    sanitize: value => String(value ?? '').trim(),
    getAcademyAuthUid: req => req.user?.id,
    isLocalSuperdevIdentity: () => false,
    getAcademyMemberProfileSupabaseSnapshot: async () => ({ exists: false }),
    yhuUsersSupabaseRepo: {
      async getByUid() { return structuredClone(row) },
      async patchByUid(_uid, patch, ctx) {
        if (ctx.expectedDataHash !== row.data_hash) {
          throw Object.assign(new Error('conflict'), { statusCode: 409 })
        }
        writes++
        const data = { ...row.data, ...patch }
        row = { data_hash: '' + writes, raw_data: data, data }
      }
    },
    firestore: { collection: () => ({ doc: () => ({
      async get() {
        if (legacyOutage) throw new Error('Legacy backend unavailable')
        return { exists: true, data: () => legacy }
      },
      async set() { legacyWrites++ }
    }) }) },
    console: { warn() {}, error() {} }
  }
  vm.runInNewContext(source.slice(from,to),ctx)
  const request = async (action, division, uid = 'fixture') => {
    const res = { code: 200, headers: {}, status(code) { this.code = code; return this }, set(key,value) { this.headers[key]=value;return this }, json(data) { this.body=data;return this } }
    await ctx.exports[action]({ user: uid ? { id: uid } : null, params:{division}, body:{completionMethod:'seen'} },res)
    return res
  }
  return { get: uid => request('getDivisionTutorials', '', uid), claim: (division,uid) => request('updateDivisionTutorial',division,uid),
    writes: () => writes, legacyWrites: () => legacyWrites }
}

test('approved Plazas and Federation claims use canonical membership even if the legacy store is down', async () => {
  const f = fixtures({ legacyOutage:true })
  for (const division of ['plazas','federation']) {
    const first = await f.claim(division)
    assert.equal(first.code,200)
    assert.equal(first.body.alreadyCompleted,false)
    assert.equal(first.body.tutorials[division].completionMethod,'seen')
    const repeat = await f.claim(division)
    assert.equal(repeat.body.alreadyCompleted,true)
  }
  const stored = await f.get()
  assert.equal(stored.headers['Cache-Control'],'private, no-store')
  assert.equal(stored.body.tutorials.plazas.completedVersion,1)
  assert.equal(stored.body.tutorials.federation.completedVersion,1)
  assert.equal(f.writes(),2)
  assert.equal(f.legacyWrites(),0)
})

test('same-account parallel display claims grant only one first display and preserve both divisions', async () => {
  const f = fixtures()
  const [a,b,c] = await Promise.all([f.claim('plazas'),f.claim('plazas'),f.claim('federation')])
  assert.equal([a,b].filter(x => x.body.alreadyCompleted === false).length,1)
  assert.equal(c.body.alreadyCompleted,false)
  assert.equal((await f.get()).body.tutorials.federation.completedVersion,1)
  assert.equal(f.writes(),2)
})

test('existing completion survives a changed approval cycle; unauthenticated or unapproved users cannot claim', async () => {
  const f = fixtures({ legacy:{divisionTutorials:{plazas:{},plaza:old}} })
  assert.equal((await f.get()).body.tutorials.plazas.completedAt,old.completedAt)
  assert.equal((await f.claim('plazas')).body.alreadyCompleted,true)
  assert.equal((await f.get()).body.tutorials.plazas.completedAt,old.completedAt)
  assert.equal((await f.claim('plazas','')).code,401)
  const denied = fixtures({ canonical:{plazaApplication:{status:'Under Review'}}, legacy:{hasPlazaAccess:true} })
  assert.equal((await denied.claim('plazas')).code,403)
  assert.equal(denied.writes(),0)
})

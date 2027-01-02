import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const admin = readFileSync(new URL('../routes/admin-auth-routes.js', import.meta.url), 'utf8')
const adminSection = (from, to, offset = 0) => {
  const start = admin.indexOf(from, offset)
  const end = admin.indexOf(to, start)
  assert.ok(start >= 0 && end > start, `Missing section: ${from}`)
  return admin.slice(start, end)
}

function fixture() {
  const id = 'PLAZA-APP-fixture'
  const uid = 'fixture'
  const application = { id, status: 'Under Review', submittedAt: '2026-12-13T06:00:00.000Z', fullName: 'Fixture', currentProject: 'Fixture project' }
  const row = { data: { plazaApplication: application, plazaApplicationStatus: 'Under Review', name: 'Fixture' } }
  const canonicalRows = [{ uid, row }]
  const paths = new Map()
  const firestoreCalls = []
  const patches = []
  const notifications = []
  const referrals = []
  const requireAdminSession = () => {}
  const context = {
    requireAdminSession,
    deliverApplicationDecision: async ({changed}) => ({decisionEmailSent:changed,decisionEmailStatus:changed?'accepted':'not_needed',decisionEmailError:''}),
    manualTransition: (before, after) => before?.unlocked === after.unlocked ? null : {action:after.unlocked?'unlock_granted':'unlock_removed',transition:'fixture-transition'},
    global: {},
    apiRouter: {
      post(path, middleware, handle) {
        assert.equal(middleware, requireAdminSession)
        paths.set(path, handle)
      }
    },
    yhuUsersSupabaseRepo: {
      listCanonicalUsers: async () => canonicalRows,
      getByUid: async () => row,
      patchByUid: async (key, patch) => {
        assert.equal(key, uid)
        patches.push(patch)
        row.data = { ...row.data, ...patch }
      }
    },
    firestore: {
      collection(name) {
        firestoreCalls.push(name)
        throw new Error('Canonical Plaza application should not fall through to Firestore')
      }
    },
    buildApplicationReviewNotification({ matchedField, application }) {
      return { matchedField, id: application.id, status: application.status }
    },
    prependUserInProductNotification(items = [], item) { return [item, ...items] },
    userNotificationsSupabaseRepo: {
      async syncUserNotificationsFromList(owner, items) {
        assert.equal(owner, uid)
        notifications.push(...items)
        return items
      }
    },
    qualifyUniverseReferralRewardForUser: async input => { referrals.push(input); return null },
    console: { error() {} }
  }

  const queueProjection = adminSection('const applications = users.flatMap', '  /* PATCH: Merge Supabase Patron')
  const reviewOffset = admin.indexOf('/* END PATCH: Admin division canonical approval repair v1 */')
  const review = adminSection("apiRouter.post('/api/admin/applications/:id/review'", '    const federationMatches', reviewOffset)
  const override = adminSection("apiRouter.post('/api/admin/applications/:applicationId/division-override'", "apiRouter.post('/api/admin/logout'")
  vm.runInNewContext([
    adminSection('function toIso(', 'const UNIVERSE_REFERRAL_LEDGER_COLLECTION'),
    adminSection('function canonicalApplicationRecord(', 'async function buildAdminBootstrapPayload('),
    adminSection('function publishSavedApplicationReview(', 'function prependUserInProductNotification('),
    'function queued(users, rows) { mergeCanonicalDivisionApplications(users, rows);',
    queueProjection,
    'return applications; }',
    review,
    "throw Error('Canonical Plaza application not handled'); } catch (e) { throw e; } });",
    override
  ].join('\n'), context)

  return {
    id, uid, row, application, canonicalRows, patches, firestoreCalls, notifications, referrals,
    queue(users = []) { return context.queued(users, canonicalRows) },
    async review(body) {
      const res = { code: 200, status(n) { this.code = n; return this }, json(data) { this.body = data; return this } }
      await paths.get('/api/admin/applications/:id/review')({ params: { id }, body, adminSession: { username: 'fixture-admin' } }, res)
      return res
    },
    async override(body) {
      const res = { code: 200, status(n) { this.code = n; return this }, json(data) { this.body = data; return this } }
      await paths.get('/api/admin/applications/:applicationId/division-override')({
        params: { applicationId: id }, body, adminSession: { username: 'fixture-admin' }
      }, res)
      return res
    }
  }
}

test('Admin queue includes a new canonical-only Plaza application and supersedes stale mirrors without losing legacy records', () => {
  const f = fixture()
  const newRecord = f.queue().find(app => app.id === f.id)
  assert.equal(newRecord.status, 'Under Review')
  assert.equal(newRecord.reviewLane, 'Plaza Access')
  assert.equal(newRecord.submittedAt, f.application.submittedAt)
  assert.match(admin, /mergeCanonicalDivisionApplications\(users, await yhuUsersSupabaseRepo\.listCanonicalUsers/)
  const withMirrors = f.queue([
    { id: f.uid, plazaApplication: { id: 'stale', status: 'Rejected' }, academyApplication: { id: 'academy' } },
    { id: 'legacy', plazaApplication: { id: 'legacy-plaza' } }
  ])
  assert.ok(withMirrors.some(app => app.id === 'academy'))
  assert.ok(withMirrors.some(app => app.id === 'legacy-plaza'))
  assert.equal(withMirrors.filter(app => app.id === f.id).length, 1)
  assert.ok(!withMirrors.some(app => app.id === 'stale'))
})

test('canonical-only Plaza reviews update the source used by member status and the admin queue, not Firestore', async () => {
  const f = fixture()
  const result = await f.review({ decision: 'approve' })
  assert.equal(result.code, 200)
  assert.equal(result.body.application.status, 'Approved')
  assert.equal(f.row.data.plazaAccessStatus, 'approved')
  assert.equal(f.row.data.hasPlazaAccess, true)
  assert.equal(f.queue()[0].status, 'Approved')
  assert.equal(f.notifications[0].matchedField, 'plazaApplication')
  assert.equal(f.referrals.length, 1)
  assert.equal((await f.review({ decision: 'approve' })).body.alreadyReviewed, true)
  assert.equal(f.patches.length, 1)
  assert.equal(f.referrals.length, 1)
  assert.equal(f.firestoreCalls.length, 0)
})

test('canonical Plaza manual unlock persists on the correct application without granting membership', async () => {
  const f = fixture()
  const result = await f.override({ division: 'plaza', unlocked: true })
  assert.equal(result.code, 200)
  assert.equal(f.row.data.divisionApplicationOverrides.plaza.unlocked, true)
  assert.equal(f.queue()[0].academyUnlockRequirement.divisionOverride.unlocked, true)
  assert.equal(f.row.data.hasPlazaAccess, undefined)
  assert.equal(f.row.data.plazaApplication.status, 'Under Review')
  assert.equal(f.firestoreCalls.length, 0)
})

test('duplicate Plaza application IDs fail closed for review and manual unlock', async () => {
  const f = fixture()
  f.canonicalRows.push({ uid: 'duplicate-fixture', row: f.row })
  assert.equal((await f.review({ decision: 'approve' })).code, 409)
  assert.equal((await f.override({ division: 'plaza', unlocked: true })).code, 409)
  assert.equal(f.patches.length, 0)
})

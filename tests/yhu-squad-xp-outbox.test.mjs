import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import worker from '../backend/services/yhuSquadXpDeliveryWorker.cjs'

const { createSquadXpDeliveryWorker } = worker
const job = {
  id: 1, event_type: 'plaza_opportunity_approved', owner_uid: 'qa-owner',
  source_id: 'qa-source', event_at: '2026-12-19T08:00:00.000Z'
}
function fixture({ jobs = [job], missing = false } = {}) {
  const data = []
  const client = { rpc(name, args) { return { abortSignal() {
    data.push({ name, args })
    if (name.includes('claim')) return Promise.resolve(missing ? { error: { code: 'PGRST202' } } : { data: jobs })
    return Promise.resolve({ data: args.p_outcome === 'retry' ? 'pending' : args.p_outcome })
  } } } }
  return { client, data, settlements: () => data.filter(x => x.name.includes('settle')).map(x => x.args) }
}

test('restart/retry keeps the verified source and original event time and accepts idempotent completion', async () => {
  const f = fixture(), awards = []
  const create = () => createSquadXpDeliveryWorker({ client: f.client, logger: { warn() {} }, award: async item => {
    awards.push(item)
    return awards.length === 1 ? { reason: 'squad_mission_progress_failed' }
      : { duplicate: true, completionDelivery: { deliveries: [{ notificationFailures: [] }] } }
  } })
  await create().drain()
  await create().drain()
  assert.deepEqual(awards.map(item => item.eventAt), [job.event_at, job.event_at])
  assert.equal(awards[0].missionType, 'plaza_opportunities')
  assert.equal(awards[0].sourceId, job.source_id)
  assert.deepEqual(f.settlements().map(x => x.p_outcome), ['retry', 'done'])
  assert.notEqual(f.settlements()[0].p_lease, f.settlements()[1].p_lease)
})

test('an incomplete member notice stays retryable and a known unavailable mission is terminal', async () => {
  const f = fixture({ jobs: [job, { ...job, id: 2, event_type: 'federation_deal_room_approved' }] })
  const w = createSquadXpDeliveryWorker({ client: f.client, logger: { warn() {} }, award: async ({ missionType }) =>
    missionType === 'plaza_opportunities'
      ? { duplicate: true, completionDelivery: { deliveries: [{ notificationFailures: ['unavailable'] }] } }
      : { reason: 'no_active_squad' }
  })
  await w.drain()
  assert.deepEqual(f.settlements().map(x => [x.p_outcome, x.p_detail]), [
    ['retry','completion_delivery_incomplete'], ['ignored','no_active_squad'],
  ])
})

test('worker bounds a timed-out award and never sends an invalid source to the award path', async () => {
  const f = fixture({ jobs: [job, { ...job, id: 2, event_type: 'not_verified' }] })
  let calls = 0
  const w = createSquadXpDeliveryWorker({ client: f.client, logger: { warn() {} }, timeoutMs: 8, award: () => {
    calls++
    return new Promise(() => {})
  } })
  assert.deepEqual(await w.drain(), { claimed: 2 })
  assert.equal(calls, 1)
  assert.deepEqual(f.settlements().map(x => [x.p_outcome, x.p_detail]), [
    ['retry','award_unavailable'], ['failed','invalid_verified_event'],
  ])
})

test('missing schema has no effect on awards and one process does not overlap drain passes', async () => {
  const f = fixture({ missing: true })
  let warnings = 0, awards = 0
  const w = createSquadXpDeliveryWorker({ client: f.client, logger: { warn() { warnings++ } }, award: () => { awards++ } })
  await Promise.all([w.drain(), w.drain()])
  await w.drain()
  assert.equal(awards, 0)
  assert.equal(warnings, 1)
  assert.equal(f.data.length, 2)
})

test('Federation retry uses the original trusted marker, stores it outside mapped room data and refuses unconfirmed canon', () => {
  const source = readFileSync(new URL('../routes/admin-auth-routes.js', import.meta.url), 'utf8')
  const a = source.indexOf("apiRouter.post('/api/admin/federation/deal-rooms/:roomId/status'")
  const b = source.indexOf("apiRouter.post('/api/admin/federation/connection-requests/:requestId/status'", a)
  assert.ok(a > 0 && b > a)
  const route = source.slice(a,b)
  assert.match(route, /priorApprovalAt.+firstApproval/)
  assert.match(route, /firstApproval && !priorApprovalAt/)
  assert.match(route, /!savedFederationRoom && nextStatus === 'approved'[\s\S]*?res.status\(503\)/)
  assert.match(source, /delete normalized\.squadXpDeliveryRequestedAtV1/)
  assert.match(source, /payload\.private_meta\.squadXpDeliveryRequestedAtV1/)
})

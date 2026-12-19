import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

// This fixture uses in-memory PostgreSQL (PGlite) only, never a database URL.
const runtime = process.env.YHU_TEST_PGLITE_MODULE
assert.ok(runtime, 'Set YHU_TEST_PGLITE_MODULE to the local PGlite dist/index.js')
const { PGlite } = await import(pathToFileURL(runtime).href)
const db = new PGlite()
const migration = readFileSync(new URL('../supabase/migrations/20261219082632_yhu_squad_xp_delivery_outbox.sql', import.meta.url), 'utf8')
const one = async (query, args) => (await db.query(query, args)).rows[0]
const count = async () => Number((await one('select count(*) from yhu_squad_xp_private.delivery')).count)
const plaza = (id, overrides = {}) => {
  const { beneficiary = 'issuer', source = 'admin_plaza_listing_status_v1', occurred = null } = overrides
  return db.query("insert into public.yhu_plaza_event_ledger values ($1,'qa-owner','opportunity_approved','plaza_opportunity',$2,$3,'qa-admin',5,coalesce($4::timestamptz,clock_timestamp())) on conflict (source_id) do nothing", [id, beneficiary, source, occurred])
}
const federation = (id, approval, { privateMarker = true, provenance = 'api/admin/federation/deal-rooms/status', owner = 'qa-owner' } = {}) => db.query(
  "insert into public.yhu_federation_records values ($1,'deal_room',$2,$3::jsonb,$4::jsonb) on conflict(source_document_id) do update set data=excluded.data,private_meta=excluded.private_meta",
  [id, owner, JSON.stringify({ adminStatus: 'approved', creatorUid: 'qa-owner', adminSyncedBy: 'qa-admin', dualSyncedFrom: provenance, squadXpApprovedAt: approval }), JSON.stringify(privateMarker ? { squadXpDeliveryRequestedAtV1: approval } : {})]
)
const lease1 = '11111111-1111-4111-8111-111111111111'
const lease2 = '22222222-2222-4222-8222-222222222222'
const claim = token => db.query('select * from public.yhu_claim_squad_xp_delivery_v1($1,4)', [token])
const settle = async (id, token, outcome) => (await one('select public.yhu_settle_squad_xp_delivery_v1($1,$2,$3,$4) as state', [id, token, outcome, 'fixture'])).state

try {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls; create table public.yhu_plaza_event_ledger(source_id text primary key,user_id text,event_type text,source_type text,beneficiary_role text,verified_source text,verified_by text,reputation_points integer,occurred_at timestamptz); create table public.yhu_federation_records(source_document_id text primary key,record_type text,owner_user_id text,data jsonb,private_meta jsonb); grant insert,select,update on public.yhu_plaza_event_ledger,public.yhu_federation_records to service_role")
  await plaza('historical-existing')
  await federation('historical-existing', '2025-01-01T00:00:00.000Z')
  await db.exec(migration)
  assert.equal(await count(), 0)

  await db.exec('begin')
  await plaza('rolled-back')
  assert.equal(await count(), 1)
  await db.exec('rollback')
  assert.equal(await count(), 0)
  assert.equal((await db.query("select * from public.yhu_plaza_event_ledger where source_id='rolled-back'")).rows.length, 0)

  await plaza('non-issuer', { beneficiary: 'reader' })
  await plaza('wrong-provenance', { source: 'not-admin-approved' })
  await plaza('old-timestamp', { occurred: '2025-01-01T00:00:00.000Z' })
  await plaza('historical-existing')
  const time = (await one('select clock_timestamp() as now')).now.toISOString()
  await federation('public-marker', time, { privateMarker: false })
  await federation('wrong-route', time, { provenance: 'federation-public-write' })
  await federation('wrong-owner', time, { owner: 'different-owner' })
  await federation('historical-existing', '2025-01-01T00:00:00.000Z')
  assert.equal(await count(), 0)

  await db.exec('set role service_role')
  await plaza('verified-plaza')
  await federation('verified-federation', time)
  await federation('verified-federation', time)
  assert.equal((await claim(lease1)).rows.length, 0, 'first claim is intentionally delayed')
  await assert.rejects(db.exec("insert into yhu_squad_xp_private.delivery (event_type,source_id,owner_uid,event_at) values ('plaza_opportunity_approved','forged','qa',now())"), /permission denied/)
  await db.exec('reset role')
  assert.equal(await count(), 2)
  await db.exec("update yhu_squad_xp_private.delivery set next_attempt_at=clock_timestamp()-interval '1 second'")

  for (const role of ['anon','authenticated']) {
    await db.exec('set role ' + role)
    await assert.rejects(claim(lease1), /permission denied/)
    await assert.rejects(db.exec('select * from yhu_squad_xp_private.delivery'), /permission denied/)
    await db.exec('reset role')
  }

  await db.exec('set role service_role')
  const first = (await claim(lease1)).rows
  assert.equal(first.length, 2)
  assert.equal((await claim(lease2)).rows.length, 0)
  const fed = first.find(job => job.event_type === 'federation_deal_room_approved')
  const plazaJob = first.find(job => job.event_type === 'plaza_opportunity_approved')
  assert.equal(fed.event_at.toISOString(), time)
  assert.equal(await settle(fed.id, lease2, 'done'), null, 'other worker cannot settle active lease')
  assert.equal(await settle(fed.id, lease1, 'retry'), 'pending')
  assert.equal((await claim(lease2)).rows.length, 0, 'retry backoff not bypassed')
  await db.exec('reset role')
  await db.exec("update yhu_squad_xp_private.delivery set next_attempt_at=clock_timestamp()-interval '1 second'")

  await db.exec('set role service_role')
  assert.equal(await settle(plazaJob.id, lease1, 'done'), null, 'stale lease no longer owns the job')
  const reclaimed = (await claim(lease2)).rows
  assert.equal(reclaimed.length, 2)
  assert.equal(reclaimed.find(job => job.id === fed.id).event_at.toISOString(), time)
  assert.equal(await settle(fed.id, lease2, 'done'), 'done')
  assert.equal(await settle(plazaJob.id, lease2, 'ignored'), 'ignored')
  assert.equal((await claim(lease1)).rows.length, 0)
  await db.exec('reset role')
  assert.equal(await count(), 2)
  console.log('PASS: in-memory PostgreSQL migration; atomic rollback, verified provenance, no historical enqueue, restricted access, lease/backoff, and same event time after reclaim.')
} finally {
  await db.close()
}

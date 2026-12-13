
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const code = readFileSync(new URL('../backend/repositories/academySupabaseRepo.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const start = code.indexOf('async function getAcademyProgressionLeaderboardSnapshotV2(')
const end = code.indexOf('\n}\n', start)
assert.ok(start >= 0 && end > start)

const thisWeek = '2026-12-14T00:00:00.000Z'
const pastWeek = '2026-12-07T00:00:00.000Z'
const row = (userId, weeklyXp, weekStartAt = thisWeek, totalXp = weeklyXp) => ({
  user_id: userId, data: { userId, weeklyXp, weekStartAt, totalXp, updatedAt: thisWeek }
})
function fixture(rows) {
  const lookups = []
  const query = {
    select() { return this }, eq() { return this }, order() { return this },
    async range(from, to) { return { data: rows.slice(from, to + 1), error: null } }
  }
  const ctx = {
    TABLE: 'academy', ACADEMY_PROGRESSION_RECORD_TYPE: 'progression',
    ACADEMY_LEADERBOARD_STALE_MS_V2: 86400000, ACADEMY_LEADERBOARD_FRESH_MS_V2: 21600000,
    yhuSupabaseAdmin: { from: () => query },
    rowData: row => row.data, sanitizeString: v => String(v ?? '').trim(),
    nowIso: () => thisWeek, academyProgressionWeekStartIsoV1: () => thisWeek,
    toNumber: (n, fallback) => Number.isFinite(Number(n)) ? Number(n) : fallback,
    toIso: v => v || '',
    async resolveAcademyLeaderboardIdentityV1(uid) { lookups.push(uid); return {} }
  }
  vm.runInNewContext(code.slice(start, end + 2), ctx)
  return {
    async snapshot(...args) { return JSON.parse(JSON.stringify(await ctx.getAcademyProgressionLeaderboardSnapshotV2(...args))) },
    lookups
  }
}

test('weekly leaderboard clears zero and expired XP before ranking or identity lookups', async () => {
  const f = fixture([row('zero', 0), row('expired', 75, pastWeek, 100), row('first', 15), row('second', 5)])
  const s = await f.snapshot('weekly', 1, 'second')
  assert.deepEqual(s.leaderboard.map(e => [e.userId, e.position]), [['first', 1]])
  assert.equal(s.playerPosition, 2)
  assert.equal(s.totalRanked, 2)
  assert.deepEqual(f.lookups.sort(), ['first', 'second'])
})

test('a zero-XP or previous-week viewer is unranked and an empty week returns no rows', async () => {
  const f = fixture([row('zero', 0), row('expired', 75, pastWeek, 100)])
  for (const viewer of ['zero', 'expired']) {
    const s = await f.snapshot('weekly', 5, viewer)
    assert.deepEqual(s.leaderboard, [])
    assert.equal(s.playerPosition, null)
    assert.equal(s.totalRanked, 0)
  }
  assert.deepEqual(f.lookups, [])
})

test('historical XP and all-time rankings are not cleared', async () => {
  const f = fixture([row('zero', 0), row('expired', 75, pastWeek, 100)])
  const s = await f.snapshot('all_time', 5, 'expired')
  assert.equal(s.playerPosition, 1)
  assert.equal(s.leaderboard[0].xp, 100)
  assert.equal(s.totalRanked, 2)
})

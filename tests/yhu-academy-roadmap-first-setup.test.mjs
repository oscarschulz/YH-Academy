import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const source = readFileSync(new URL('../academyControllers.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const branchStart = source.indexOf('            if (\n                !academyRoadmapRepairProfileHasInputV1(')
const branchEnd = source.indexOf('            const reuseRoadmapId =', branchStart)
const missingInputBranch = vm.runInNewContext(
  `({ activeRoadmap, sourceRoadmap, userData, cachedHome }) => {
    const repairProfile = {}
    const legacyMigrated = false
    ${source.slice(branchStart, branchEnd)}
  }`,
  { academyRoadmapRepairProfileHasInputV1: () => false, roadmapHomeStepCount: data => data.missions?.length || 0 }
)

test('an unlocked first-time member gets Build rather than Rebuild', () => {
  const out = missingInputBranch({ userData: { roadmapApplication: { status: 'Approved', id: 'application-only' } } })
  assert.equal(out.roadmapReady, false)
  assert.equal(out.requiresRoadmapRebuild, false)
  assert.equal(out.reason, 'initial_personalization_required')
})

test('an existing or previously generated roadmap still gets repair guidance', () => {
  for (const history of [
    { activeRoadmap: { id: 'current' } },
    { sourceRoadmap: { id: 'legacy' } },
    { userData: { roadmapApplication: { roadmapId: 'last' } } },
    { cachedHome: { plannerRunId: 'last-run' } },
    { cachedHome: { missions: [{ id: 'mission' }] } },
  ]) {
    const out = missingInputBranch(history)
    assert.equal(out.requiresRoadmapRebuild, true)
    assert.equal(out.reason, 'missing_personalization_input')
  }
})

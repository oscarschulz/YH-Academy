import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { cleanAcademyMissionCopy, inlineEmphasisParts } from '../frontend/src/app/presentationCopy.mjs'

test('formats paired two or three asterisks as bold and keeps line breaks', () => {
  assert.deepEqual(inlineEmphasisParts('Open **Missions**.\nTry ***Day 1: Move Your Body Today***.'), [
    { text: 'Open ' }, { text: 'Missions', bold: true }, { text: '.\nTry ' },
    { text: 'Day 1: Move Your Body Today', bold: true }, { text: '.' },
  ])
})

test('leaves code, escaped emphasis, unmatched symbols and ordinary text literal', () => {
  for (const plain of ['Run \x60**literal**\x60', '\\**literal**', 'Read **today', '2 * 8 = 16', '*** and **']) {
    const parts = inlineEmphasisParts(plain)
    assert.equal(parts.map(p => p.text).join(''), plain)
    assert.ok(parts.every(p => !p.bold))
  }
  assert.deepEqual(inlineEmphasisParts('**<img src=x onerror=alert(1)>**'), [
    { text: '<img src=x onerror=alert(1)>', bold: true },
  ])
})

test('hides the exact legacy Roadmap intake suffix without changing other copy', () => {
  const original = 'Record your energy, sleep, or training consistency honestly. Use this context from your Roadmap activation: preferred format: detailed steps • activation answers: bodyGoal: build_muscle | trainingExperienceMonths: 0 | trainingStyle: home_workouts. Do this as one focused action, not a full-life overhaul.'
  assert.equal(cleanAcademyMissionCopy(original), 'Record your energy, sleep, or training consistency honestly.')
  assert.equal(cleanAcademyMissionCopy('Track trainingExperienceMonths in your own spreadsheet.'), 'Track trainingExperienceMonths in your own spreadsheet.')
  assert.match(original, /trainingExperienceMonths/)
})

test('new 28-day missions keep cleaned context separately, not in their visible descriptions', () => {
  const src = readFileSync(new URL('../academyControllers.js', import.meta.url), 'utf8')
  const from = src.indexOf('function academyHumanizeRoadmapValue')
  const to = src.indexOf('async function refreshBehaviorState', from)
  assert.ok(from >= 0 && to > from)
  const build = vm.runInNewContext(src.slice(from, to) + '\nacademyBuild28DayFoundationMissions', {
    sanitize: value => String(value ?? '').trim(),
    toInt: value => Number(value) || 0,
    ensureMissionSentence: value => value,
    normalizeMissionTextArray: (_, fallback) => fallback,
    coerceMissionDoneLooksLike: value => value,
    normalizeMissionLifeAreaImpact: (_, fallback) => fallback,
    addDaysISO: index => 'day-' + index,
  })
  const missions = build({
    focusAreaKey: 'fitness', next30DaysWin: 'QA target', scopeAnswers: {
      bodyGoal: 'build_muscle', trainingExperienceMonths: 0, trainingStyle: 'home_workouts', dietStyle: 'High protein',
    },
  })
  assert.equal(missions.length, 28)
  assert.ok(missions.every(m => m.description && !/QA target|trainingExperienceMonths|bodyGoal|home_workouts/.test(m.description)))
  const data = missions[0].activationHydration
  assert.equal(data.target30Days, 'QA target')
  assert.match(data.scopeSummary, /Fitness goal: build muscle/)
  assert.match(data.scopeSummary, /Training experience \(months\): 0/)
  assert.match(data.scopeSummary, /Training style: home workouts/)
})

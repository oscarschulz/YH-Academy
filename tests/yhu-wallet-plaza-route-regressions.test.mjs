import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { mergeRegions, withListedRegionCountries } from '../frontend/src/features/plaza/plazaRegionCoverage.js'

test('Explorer and Regions agree on the seeded countries without adding unlisted cards', () => {
  const rows = [{ region: 'Asia Plaza 1', countries: [] }, { region: 'Unlisted region', countries: [] }]
  const cards = withListedRegionCountries(rows)
  assert.deepEqual(cards[0].countries, mergeRegions(rows)[0].countries)
  assert.equal(cards[0].countries.length, 4)
  assert.deepEqual(cards[1].countries, [])
  assert.equal(cards.length, rows.length)
  assert.deepEqual(withListedRegionCountries([]), [])
  assert.deepEqual(withListedRegionCountries([{ ...rows[0], countries: ['Japan'] }])[0].countries, ['Japan'])
})

const src = readFileSync(new URL('../frontend/src/features/tutorials/yh-division-tutorials.js', import.meta.url), 'utf8')
const start = src.indexOf('    async function openTutorial(')
const closeEnd = src.indexOf('    function goToSlide(', start)
const tutorial = src.slice(start, closeEnd)
const walletText = src.slice(src.indexOf('        wallet: {'), src.indexOf('Track your Referral Money', src.indexOf('        wallet: {')) + 'Track your Referral Money'.length)
function fixture() {
  let route = 'wallet', resolve
  const state = new Promise(r => { resolve = r })
  let recorded = 0, shown = 0, hidden = 0
  const classes = {add(){},remove(){}}
  const overlay = {
    hidden: true, classList: classes, contains: () => false,
    getAttribute: () => 'false', removeAttribute(){},
    setAttribute(k, v){ if(k==='aria-hidden' && v==='true') hidden++ }
  }
  const ctx = {
    getCurrentWorkspace:()=>route, isDashboardPage:()=>true, normalizeDivision:d=>d,
    DIVISION_CONFIG:{wallet:{version:2, slides:[{}]}}, LIFETIME_TUTORIALS:new Set(),
    isLocalFederationTutorialPreview:()=>false, isDivisionCompleted:()=>false,
    isEmbeddedChildPage:()=>false, currentWorkspaceBelongsToDivision:()=>route==='wallet',
    verifyDivisionAccessApproved:async()=>true, loadTutorialState:()=>state,
    HTMLElement:class {}, renderActiveSlide:()=>shown++, ensureOverlay:()=>overlay,
    document:{getElementById:id=> id==='yh-division-tutorial-overlay' ? overlay : null, body:{classList:classes}, documentElement:{classList:classes}},
    window:{setTimeout(){}, requestAnimationFrame(){}}, markDivisionCompletedLocally:()=>recorded++,
    persistDivisionCompletion:()=>Promise.resolve(), console
  }
  const api = runInNewContext('let tutorialCloseEpoch=0,academyOpenEpoch=0,tutorialCloseGeneration=0,activeDivision="",activeSlideIndex=0,tutorialReturnFocus=null;'+tutorial+';({openTutorial,closeTutorial})', ctx)
  return {...api, leave:()=>{route='my-contacts'}, goBack:()=>{route='wallet'}, finish:()=>resolve({}), counts:()=>[shown,hidden,recorded]}
}
test('a delayed Wallet result from the old visit cannot spawn a modal on Contacts or after Back', async () => {
  for(const back of [false,true]) {
    const f=fixture(), abort=new AbortController()
    const opening=f.openTutorial('wallet',{signal:abort.signal})
    await Promise.resolve()
    f.leave()
    if(back){ abort.abort(); f.goBack() }
    f.finish()
    assert.equal(await opening,false)
    assert.deepEqual(f.counts(),[0,0,0])
  }
})
test('Wallet opens normally and leaving dismisses without recording completion', async () => {
  const f=fixture()
  const opening=f.openTutorial('wallet')
  f.finish()
  assert.equal(await opening,true)
  f.leave()
  f.closeTutorial('workspace-exit')
  assert.deepEqual(f.counts(),[1,1,0])
  f.goBack()
  assert.equal(await f.openTutorial('wallet'),true)
  f.closeTutorial('finish')
  assert.deepEqual(f.counts(),[2,2,1])
  assert.match(walletText,/Referral Money/i)
})

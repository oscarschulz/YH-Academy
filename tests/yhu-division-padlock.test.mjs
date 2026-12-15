import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { applicationReviewDivision } from '../frontend/src/features/dashboard/dashboardDivisionReview.mjs'

const from = path => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('only authenticated member-system reviews for the three divisions request an access refresh', () => {
  for (const [applicationField, expected] of [['academyApplication','academy'],['plazaApplication','plazas'],['federationApplication','federation']]) {
    const record = { notificationType:'application-review', applicationField, applicationStatus:'Approved' }
    assert.equal(applicationReviewDivision(record,'member-system'), expected)
    assert.equal(applicationReviewDivision(record,'realtime'), '')
  }
  assert.equal(applicationReviewDivision({notificationType:'application-review',applicationField:'plazaPatronApplication'},'member-system'), '')
  assert.equal(applicationReviewDivision({notificationType:'promotion',applicationField:'plazaApplication'},'member-system'), '')
})

test('the admin sends exactly the saved review to the reviewed member and never an unsaved notice', () => {
  const source = from('../routes/admin-auth-routes.js')
  const a = source.indexOf('function publishSavedApplicationReview(')
  const z = source.indexOf('function prependUserInProductNotification(', a)
  assert.ok(a >= 0 && z > a)
  const emissions = []
  const emit = vm.runInNewContext(source.slice(a,z)+'\npublishSavedApplicationReview', {
    global: {yhEmitRealtimeNotification: (...args) => emissions.push(args)}, console,
  })
  const receipt = {data:{id:'review-1',applicationField:'plazaApplication',applicationStatus:'Approved'},is_read:false}
  emit('member-1',[receipt],{id:'other'})
  emit('',[receipt],{id:'review-1'})
  assert.equal(emissions.length,0)
  emit('member-1',[receipt],{id:'review-1'})
  assert.equal(emissions.length,1)
  assert.equal(emissions[0][0],'member-1')
  assert.equal(emissions[0][1].id,'review-1')
  assert.equal(emissions[0][2],'member-system')
})

test('application review refresh requires a new verified access state; polling is a fallback', async () => {
  const source = from('../frontend/src/features/dashboard/DashboardPage.jsx')
  const a = source.indexOf('  useEffect(() => {',source.indexOf('/* Original Dashboard: refresh pending approvals'))
  const z = source.indexOf('  /* YHU_PROFILE_DM_ROOM_HANDOFF_PARITY */',a)
  assert.ok(a >= 0 && z > a)
  const handlers = new Map(), notified = [], requests = []
  const cached = new Map([['plazas',{approved:false,pending:true,rejected:false,status:'under review'}]])
  const unlisted = {approved:false,pending:false,rejected:false,status:''}
  const get = division => cached.get(division) || unlisted
  let approval = false, tick, cleanup
  const flush = () => new Promise(resolve => setImmediate(resolve))
  vm.runInNewContext(source.slice(a,z), {
    useEffect: action => { cleanup = action() },
    location: {pathname:'/dashboard'},
    document:{hidden:false,addEventListener(){},removeEventListener(){}},
    window:{
      setInterval(cb,ms){tick=cb;assert.equal(ms,10_000);return 1},clearInterval(){},
      addEventListener(type,cb){handlers.set(type,cb)},removeEventListener(type){handlers.delete(type)},
      dispatchEvent(event){notified.push(event)},
    },
    CustomEvent:class {constructor(type, options){this.type=type;this.detail=options.detail}},
    getCachedDivisionAccessState:get,
    verifyDivisionAccess:async division=>{
      requests.push(division)
      if(division==='plazas'&&approval)cached.set(division,{approved:true,pending:false,rejected:false,status:'approved'})
      return get(division)
    },
  })
  await flush()
  assert.equal(notified.length,0)
  handlers.get('yh:division-review-received')({detail:{division:'plazas',approved:true}})
  await flush()
  assert.equal(notified.length,0)
  approval=true
  handlers.get('yh:division-review-received')({detail:{division:'plazas'}})
  await flush()
  assert.equal(requests.at(-1),'plazas')
  assert.equal(notified[0].detail.divisions.join(','),'plazas')
  cached.set('federation',{approved:false,pending:true,rejected:false,status:'under review'})
  tick()
  await flush()
  assert.equal(requests.at(-1),'federation')
  cleanup()
  assert.equal(handlers.has('yh:division-review-received'),false)
})

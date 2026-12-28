import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { applicationStatusKey, applicationStatusLabel, sortApplicationQueue, confirmedApplicationReview, applyConfirmedApplicationReview } from '../src/features/admin/adminApplicationQueue.mjs'

const row = (id, status, submittedAt) => ({ id, status, submittedAt, email: id + '@example.invalid' })
const rows = [row('a','Approved','2026-12-28T10:00:00Z'),row('b','Under Review','2026-12-26'),row('c','New','2026-12-28'),row('d','approved','2026-12-27')]
test('approved rows below all nonapproved rows, newest submissions first within each group; original unchanged', () => {
  assert.deepEqual(sortApplicationQueue(rows).map(a=>a.id), ['c','b','a','d'])
  assert.deepEqual(rows.map(a=>a.id), ['a','b','c','d'])
})
test('review response must match exact ID and expected saved status', () => {
  assert.deepEqual(confirmedApplicationReview({id:'b',status:' APPROVED '},'b','approved'),{id:'b',status:'Approved'})
  assert.equal(confirmedApplicationReview({id:'c',status:'Approved'},'b','approved'),null)
  assert.equal(confirmedApplicationReview({id:'b',status:'Under Review'},'b','approved'),null)
  assert.equal(confirmedApplicationReview(null,'b','approved'),null)
})
test('approved row immediately reorders without modifying original application metadata', () => {
  const updated=applyConfirmedApplicationReview(rows,confirmedApplicationReview({id:'c',status:'Approved'},'c','approved'))
  assert.deepEqual(sortApplicationQueue(updated).map(a=>a.id), ['b','a','c','d'])
  assert.equal(updated.find(x=>x.id==='c').email,'c@example.invalid')
  assert.equal(rows.find(x=>x.id==='c').status,'New')
  assert.equal(applicationStatusLabel('approved'),'Approved')
  assert.equal(applicationStatusKey('Approved'),'approved')
})
test('missing submission date goes after dated applications in same group', () => {
  assert.deepEqual(sortApplicationQueue([row('x','approved',''),row('y','Approved','2026-12-10'),row('z','New','')]).map(a=>a.id),['z','y','x'])
})

const source=readFileSync(new URL('../src/features/admin/AdminApplicationsView.jsx',import.meta.url),'utf8')
const start=source.indexOf('  async function review(record, decision)')
const end=source.indexOf('\n  return (',start)
function fixture({ response={application:{id:'c',status:'Approved'}}, failure=null }={}) {
  let applications=rows
  let resolveBootstrap
  let bootstrapCalled=false
  let refreshed=0
  let message=''
  const bootstrap=new Promise(resolve=>resolveBootstrap=resolve)
  const sandbox={
    finalStatuses:new Set(['approved','rejected']), pendingId:'', unverifiedIds:[],
    setPendingId(){}, setMessage(v){message=v}, setUnverifiedIds(){},
    confirmedApplicationReview,
    applyApplicationReview(review){applications=applyConfirmedApplicationReview(applications,review)},
    adminFetchJson:async()=>{if(failure)throw failure;return response},
    getAdminBootstrap(){bootstrapCalled=true;return bootstrap},
    refresh(){refreshed++}
  }
  vm.runInNewContext(source.slice(start,end)+'\nthis.review=review',sandbox)
  return { run:()=>sandbox.review(rows[2],'approve'), state:()=>applications, bootstrapCalled:()=>bootstrapCalled, complete:()=>resolveBootstrap({state:{applications}}), refreshed:()=>refreshed, message:()=>message }
}
test('approve renders verified server response while canonical GET is still pending, no reload',async()=>{
  const f=fixture();const pending=f.run()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.bootstrapCalled(),true)
  assert.equal(f.state().find(x=>x.id==='c').status,'Approved')
  assert.equal(sortApplicationQueue(f.state()).at(2).id,'c')
  f.complete();await pending
  assert.equal(f.refreshed(),1)
  assert.match(f.message(),/Application approved/)
})
test('request failure does not falsely approve or move a record',async()=>{
  const f=fixture({failure:new Error('Request failed')});await f.run()
  assert.equal(f.state().find(x=>x.id==='c').status,'New')
  assert.equal(f.refreshed(),0)
  assert.match(f.message(),/Request failed/)
})
test('mismatched response never marks another application approved',async()=>{
  const f=fixture({response:{application:{id:'b',status:'Approved'}}});const pending=f.run()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(f.state().find(x=>x.id==='c').status,'New')
  assert.equal(f.state().find(x=>x.id==='b').status,'Under Review')
  f.complete();await pending
  assert.match(f.message(),/could not be verified/)
})
test('applications region scrolls independently and uses minimum table width',()=>{
  const css=readFileSync(new URL('../web-public/admin-react-panel.css',import.meta.url),'utf8')
  assert.match(source,/className="applications-table-wrap" role="region"/)
  assert.match(css,/\.table-wrap,\s*\.applications-table-wrap\s*\{\s*overflow: auto/)
  assert.match(css,/\.applications-table-wrap table\s*\{\s*min-width: 1360px/)
})
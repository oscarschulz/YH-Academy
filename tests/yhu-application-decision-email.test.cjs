const {test}=require('node:test');
const assert=require('node:assert/strict');
const {renderDecisionEmail,eventKey,dispatchDecisionEmail,manualTransition}=require('../backend/services/yhuApplicationDecisionEmail');
const fields=['academyApplication','plazaApplication','federationApplication','plazaPatronApplication'];
const labels=['Academy','Plaza','Federation','Plaza Patron'];
const decisions=['approved','rejected','waitlisted'];
function fixture(overrides={}) {
  const rows=new Map(), mails=[];
  const client={from(table){assert.equal(table,'yhu_application_email_deliveries');return {
    async insert(row){if(rows.has(row.event_key))return{error:{code:'23505'}};rows.set(row.event_key,{...row});return{error:null}},
    update(patch){return {async eq(key,id){assert.equal(key,'event_key'); Object.assign(rows.get(id),patch);return{error:null}}}}
  }}};
  return {rows,mails,input:{client, sendMail:async m=>{mails.push(m);return {accepted:[m.to],rejected:[]}}, userId:'fixture-user',field:'academyApplication', application:{id:'app1',email:'fixture@example.test'},user:{name:'<script>'},action:'approved',changed:true,...overrides}};
}
for(const [i,field] of fields.entries()){
  for(const action of decisions){
    test(field+' '+action+' division-specific email', async()=>{
      const f=fixture({field,action});const r=await dispatchDecisionEmail(f.input);
      assert.equal(r.decisionEmailStatus,'accepted');assert.equal(f.mails.length,1);
      assert.ok(f.mails[0].subject.includes(labels[i]+' Application'));
      assert.ok(f.mails[0].html.includes('&lt;script&gt;'));assert.ok(!f.mails[0].html.includes('<script>'));
      assert.ok(f.mails[0].text.includes('https://younghustlersuniverse.com/'));
      assert.ok(!f.mails[0].text.includes('verification code'));
      assert.equal([...f.rows.values()][0].state,'accepted');
      assert.equal((await dispatchDecisionEmail(f.input)).decisionEmailStatus,'already_claimed');
      assert.equal(f.mails.length,1);
    })
  }
}
test('concurrent requests send once; separate divisions, statuses and new applications send separately',async()=>{
  const f=fixture();await Promise.all(Array.from({length:20},()=>dispatchDecisionEmail(f.input)));
  assert.equal(f.mails.length,1);
  for(const v of [{field:'plazaApplication'},{action:'rejected'},{application:{id:'app2',email:'fixture@example.test'}},{userId:'user2'}]) await dispatchDecisionEmail({...f.input,...v});
  assert.equal(f.mails.length,5);
});
test('unchanged historical actions and unsupported application types do not send',async()=>{
  const f=fixture();assert.equal((await dispatchDecisionEmail({...f.input,changed:false})).decisionEmailStatus,'not_needed');
  assert.equal((await dispatchDecisionEmail({...f.input,field:'roadmapApplication'})).decisionEmailStatus,'not_needed');assert.equal(f.rows.size,0);
});
test('invalid/multiple recipient addresses do not claim or send',async()=>{
  const f=fixture();for(const email of ['','user@invalid','a@ex.test,b@ex.test','a@ex.test\\r\\nBcc:b@ex.test']){const r=await dispatchDecisionEmail({...f.input,application:{id:'x',email}});assert.equal(r.decisionEmailStatus,'not_sent');}
  assert.equal(f.rows.size,0);assert.equal(f.mails.length,0);
});
test('claim failure refuses mail; email SMTP failure retains idempotent claim',async()=>{
  const f=fixture(); const denied={from(){return{insert:async()=>({error:{code:'42501'}})}}};
  assert.equal((await dispatchDecisionEmail({...f.input,client:denied})).decisionEmailStatus,'not_sent');
  const r=await dispatchDecisionEmail({...f.input,sendMail:async()=>{throw Error('private provider error')}});
  assert.equal(r.decisionEmailStatus,'failed_or_unknown');assert.ok(!r.decisionEmailError.includes('private provider error'));
  assert.equal((await dispatchDecisionEmail(f.input)).decisionEmailStatus,'already_claimed');assert.equal(f.mails.length,0);
});
test('provider acceptance required',async()=>{
  const f=fixture({sendMail:async()=>({accepted:[],rejected:['fixture@example.test']})});
  assert.equal((await dispatchDecisionEmail(f.input)).decisionEmailStatus,'failed_or_unknown');
});
for(const field of ['plazaApplication','federationApplication']) for(const action of ['unlock_granted','unlock_updated','unlock_removed']) test(field+' '+action+' copy does not promise approved membership',()=>{
  const m=renderDecisionEmail({field,action,expiresAt:'2027-01-04T02:00:00Z'});
  assert.ok(m.subject.includes('Manual Application Unlock'));assert.ok(m.text.includes('eligibility'));assert.ok(!m.text.includes('has been approved'));
});
test('manual override only sends on changes, repeated unlock/update/remove has distinct transition',async()=>{
  const f=fixture({field:'plazaApplication'}), off={unlocked:false, updatedAt:'2027-01-01'};
  const on={unlocked:true,expiresAt:'2027-01-05',updatedAt:'2027-01-02'};
  const ext={...on,expiresAt:'2027-01-06',updatedAt:'2027-01-03'};
  for(const [from,to] of [[off,on],[on,ext],[ext,off]]) {
    const t=manualTransition(from,to);assert.ok(t);const v={...f.input,...t};await dispatchDecisionEmail(v);await dispatchDecisionEmail(v);
  }
  assert.equal(f.mails.length,3);assert.equal(manualTransition(on,on),null);assert.equal(manualTransition(off,off),null);
});

const vm=require('node:vm');
const fs=require('node:fs');
const routeSource=fs.readFileSync(require('node:path').join(__dirname,'../routes/admin-auth-routes.js'),'utf8');
function reviewFixture(field, initial='Under Review') {
  const f=fixture(), app={id:'app1',status:initial,email:'fixture@example.test'};
  let data={ [field]:app,email:'fixture@example.test',name:'Fixture' };
  const uid='fixture-user',row={data,data_hash:'hash'},doc={id:uid,ref:{},data:()=>data};
  const canonical=field==='plazaApplication'||field==='federationApplication';
  const handlers=[];
  const context={
    apiRouter:{post(path,middleware,fn){handlers.push(fn)}},requireAdminSession(){},
    cleanText:v=>String(v??'').trim(), global:{}, console:{error(){}},
    canonicalPlazaApplicationMatches:(rows,id)=>rows.filter(x=>x.row.data.plazaApplication?.id===id),
    canonicalApplicationRecord:r=>r.data,
    yhuUsersSupabaseRepo:{listCanonicalUsers:async()=>canonical?[{uid,row}]:[],getByUid:async()=>row,patchByUid:async(_id,patch)=>{data={...data,...patch};row.data=data;}},
    userNotificationsSupabaseRepo:{syncUserNotificationsFromList:async(_id,items)=>items},
    buildApplicationReviewNotification:({matchedField,application})=>({id:'n'+application.status,matchedField}),
    prependUserInProductNotification:(items=[],item)=>[item,...items],
    publishSavedApplicationReview(){},
    qualifyUniverseReferralRewardForUser:async()=>null,
    firestore:{collection(){return{limit(){return{get:async()=>({docs:[doc]})}}}},runTransaction:async fn=>fn({get:async()=>({exists:true,data:()=>data}),set(_ref,patch){data={...data,...patch};}})},
    repairAdminReviewedDivisionCanonicalAccessV1:async()=>{},
    syncAdminUserInProductNotificationsFromUserRef:async()=>[],
    syncAdminYhuUserToSupabase:async()=>{},syncAdminAcademyMemberProfileFromFirestoreUserRef:async()=>{},
    academyFirestoreRepo:{setAccessUnlocked:async()=>{}},
    deliverApplicationDecision:input=>dispatchDecisionEmail({...f.input,...input}),
    adminPatronApplicationsSupabaseRepo:{reviewPatronApplication:async(_id,decision)=>{
      if(field!=='plazaPatronApplication')return{handled:false};
      const status={approve:'Approved',reject:'Rejected',waitlist:'Waitlisted'}[decision];
      const alreadyReviewed=data[field].status===status;
      data[field]={...data[field],status};
      return {handled:true,application:data[field],userSync:{userId:uid},alreadyReviewed};
    }}
  };
  const first=routeSource.indexOf("apiRouter.post('/api/admin/applications/:id/review'");
  const firstEnd=routeSource.indexOf('/* END PATCH: Supabase Patron application admin review override',first);
  const second=routeSource.indexOf("apiRouter.post('/api/admin/applications/:id/review'",first+5);
  const secondEnd=routeSource.indexOf('\n});',second)+4;
  vm.runInNewContext(routeSource.slice(first,firstEnd)+'\n'+routeSource.slice(second,secondEnd),context);
  const review=async(decision)=>{
    const res={code:200,status(n){this.code=n;return this},json(body){this.body=body;return this}};
    const req={params:{id:'app1'},body:{decision},adminSession:{username:'fixture-admin'}};
    await handlers[0](req,res,async()=>handlers[1](req,res));
    return res;
  };
  return {review,mails:f.mails,rows:f.rows,data:()=>data};
}
for (const field of fields) for(const action of ['approve','reject','waitlist']) test('real review handler: '+field+' '+action,async()=>{
  const f=reviewFixture(field);
  const r=await f.review(action);assert.equal(r.code,200,JSON.stringify(r.body));assert.equal(r.body.decisionEmailSent,true);
  assert.equal(f.mails.length,1);assert.ok(f.mails[0].subject.includes(labels[fields.indexOf(field)]));
  await f.review(action);assert.equal(f.mails.length,1);
});
for(const field of fields) test('historical same-status retry is not backfilled: '+field,async()=>{
  const f=reviewFixture(field,'Approved');await f.review('approve');assert.equal(f.mails.length,0);
});

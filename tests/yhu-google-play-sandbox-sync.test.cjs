'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createGooglePlaySandboxService, googlePlaySandboxAllowed,fetchGooglePlaySandboxSubscriber,hashReceipt}=require('../backend/services/yhuGooglePlaySandbox');
const {createGooglePlaySandboxClaimsRepo}=require('../backend/repositories/yhuGooglePlaySandboxClaimsRepo');
const now=Date.parse('2026-12-29T00:00:00Z');
const env={YHU_GOOGLE_PLAY_QA_ENABLED:'true',YHU_GOOGLE_PLAY_QA_LICENSE_TESTER_CONFIRMED:'true',YHU_DEPLOYMENT_STAGE:'qa',
  YHU_GOOGLE_PLAY_QA_USER_IDS:'account-A,account-B',YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY:'goog_SyntheticTestOnly',YHU_SUPABASE_URL:'https://blsdlhrmfwpftotflaan.supabase.co',YHU_GOOGLE_PLAY_QA_DATABASE_URL:'https://blsdlhrmfwpftotflaan.supabase.co'};
const blank=(id='account-A')=>({original_app_user_id:id,entitlements:{},subscriptions:{},non_subscriptions:{}});
function receipt(id='account-A',division='academy',plan='monthly',overrides={}) {
  const prefix=division==='academy'?'yha':'yhf';
  const sku='com.younghustlersuniverse.'+prefix+'.'+plan;
  const row={store:'play_store',store_transaction_id:'GPA.synthetic',purchase_date:'2026-12-28T00:00:00Z',is_sandbox:true,...overrides};
  const result=blank(id);
  result.entitlements[prefix+'_access']={product_identifier:sku,product_plan_identifier:'monthly'};
  if(plan==='monthly')result.subscriptions[sku]={expires_date:'2026-12-30T00:00:00Z',product_plan_identifier:'monthly',...row};
  else result.non_subscriptions[sku]=[row];
  return result;
}
function harness(options={}) {
  let fetched=0,claimsCalled=0;
  const records=new Map();
  const repo={ready:async()=>options.dbReady!==false,read:async key=>records.get(key)||null,
    claim:async row=>{claimsCalled++;if(options.dbFails)throw Error('synthetic failure');
      if(!records.has(row.receipt_hash))records.set(row.receipt_hash,{...row});
      return records.get(row.receipt_hash);
    }};
  const service=createGooglePlaySandboxService({env:options.env||env,now:()=>now,claims:repo,
    fetchSubscriber:async uid=>{fetched++;if(options.providerFails)throw Error('synthetic timeout');return {subscriber:options.subscriber===undefined?receipt(uid):typeof options.subscriber==='function'?options.subscriber(uid):options.subscriber}}});
  return {service,records,call:(overrides={})=>service.sync({userId:'account-A',division:'academy',eligible:true,...overrides}),counts:()=>({fetched,claimsCalled})};
}
test('QA flags, explicit tester allowlist, secret and non-production guard all required',()=>{
  assert.equal(googlePlaySandboxAllowed(env,'account-A'),true);
  for(const e of [{YHU_GOOGLE_PLAY_QA_ENABLED:'false'},{YHU_GOOGLE_PLAY_QA_LICENSE_TESTER_CONFIRMED:''},{YHU_DEPLOYMENT_STAGE:'production'},{VERCEL_ENV:'production'},{RAILWAY_ENVIRONMENT_NAME:'production'},{YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY:'',REVENUECAT_SECRET_API_KEY:'synthetic-live-secret'},{YHU_SUPABASE_URL:'https://different.invalid'},{YHU_SUPABASE_URL:'https://mxswibewphdpceelrweq.supabase.co',YHU_GOOGLE_PLAY_QA_DATABASE_URL:'https://mxswibewphdpceelrweq.supabase.co'},{YHU_GOOGLE_PLAY_QA_USER_IDS:'a,b,c,d,e,f,account-A'}])
    assert.equal(googlePlaySandboxAllowed({...env,...e},'account-A'),false);
  assert.equal(googlePlaySandboxAllowed(env,'account-C'),false);
});
test('QA provider uses only the Google public SDK key, exact allowlisted account and GET',async()=>{
   const calls=[];
   const request=async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>({subscriber:blank()})}};
   const actual=await fetchGooglePlaySandboxSubscriber('account-A',{...env,REVENUECAT_SECRET_API_KEY:'never-use'},request);
   assert.equal(actual.subscriber.original_app_user_id,'account-A');
   assert.equal(calls[0].url,'https://api.revenuecat.com/v1/subscribers/account-A');
   assert.equal(calls[0].options.method,'GET');
   assert.equal(calls[0].options.headers.Authorization,'Bearer goog_SyntheticTestOnly');
   assert.equal(calls[0].options.redirect,'error');
   await assert.rejects(fetchGooglePlaySandboxSubscriber('other',env,request));
   await assert.rejects(fetchGooglePlaySandboxSubscriber('account-A',{...env,VERCEL_ENV:'production'},request));
   assert.equal(calls.length,1);
 });
 test('not configured or database unavailable cannot fetch provider or claim',async()=>{
  for(const options of [{env:{}},{dbReady:false}]){
    const h=harness(options);assert.equal((await h.call()).status,503);assert.deepEqual(h.counts(),{fetched:0,claimsCalled:0});
  }
});
test('approved division required, existing Stripe or Apple badge preserved',async()=>{
  const h=harness();assert.equal((await h.call({eligible:false})).status,403);
  for(const provider of ['stripe','apple','manual']){
    const badge={provider,active:true,status:'active'};
    const result=await h.call({currentBadge:badge});assert.deepEqual(result.body.badge,badge);assert.equal(result.body.alreadyActive,true);
  }
  assert.deepEqual(h.counts(),{fetched:0,claimsCalled:0});
});
for(const division of ['academy','federation']) for(const plan of ['monthly','lifetime']){
  test('verified '+division+' '+plan+' purchase and restore are idempotent',async()=>{
    const h=harness({subscriber:receipt('account-A',division,plan)});
    const first=await h.call({division});
    const restore=await h.call({division});
    assert.equal(first.status,200);assert.equal(first.body.qaOnly,true);assert.deepEqual(first,restore);
    assert.equal(first.body.badge.billingPlan,plan);assert.equal(first.body.badge.isSandbox,true);
    assert.equal(first.body.badge.provider,'google_play');assert.equal(h.records.size,1);
    assert.equal(h.records.get(hashReceipt('GPA.synthetic')).owner_id,'account-A');
    assert.equal(JSON.stringify(first).includes('GPA.synthetic'),false);
  });
}
test('no receipt permits the pre-purchase flow only for a verified empty original account',async()=>{
  const h=harness({subscriber:blank()});
  assert.equal((await h.call()).body.code,'revenuecat_entitlement_inactive');assert.equal(h.records.size,0);
});
test('provider error, malformed payload or mismatched original never permits another purchase',async()=>{
  for(const options of [{providerFails:true},{subscriber:null},{subscriber:{}},{subscriber:blank('account-B')}]) {
    const h=harness(options);const result=await h.call();assert.notEqual(result.body.code,'revenuecat_entitlement_inactive');assert.equal(h.records.size,0);
  }
});
test('live, refunded, revoked, pending, expired, unsupported plan and wrong store all blocked',async()=>{
  for(const overrides of [
    {is_sandbox:false},{refunded_at:'2026-12-29'},{revoked_at:'2026-12-29'},{is_pending:true},
    {expires_date:'2026-12-28'},{product_plan_identifier:'annual'},{store:'app_store'}]){
      const h=harness({subscriber:receipt('account-A','academy','monthly',overrides)});
      const result=await h.call();assert.notEqual(result.body.code,'revenuecat_entitlement_inactive');assert.notEqual(result.status,200);assert.equal(h.records.size,0);
  }
  const h=harness({subscriber:receipt('account-A','academy','30day')});assert.notEqual((await h.call()).status,200);
});
test('concurrent duplicate receipt under different account IDs has only one immutable claim',async()=>{
  const h=harness({subscriber:id=>receipt(id)});
  const results=await Promise.all([h.call(),h.call({userId:'account-B'})]);
  assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.body.code==='google_play_owner_mismatch').length,1);
  assert.equal(h.records.size,1);
});
test('atomic claim failure cannot be reported as active',async()=>{
  const h=harness({dbFails:true});assert.equal((await h.call()).status,503);assert.equal(h.records.size,0);
});
test('read-only restoration projection cannot create unclaimed grant',async()=>{
  const h=harness();assert.notEqual((await h.call({claim:false})).status,200);assert.equal(h.records.size,0);
  assert.equal((await h.call()).status,200);assert.equal((await h.call({claim:false})).status,200);assert.equal(h.records.size,1);
});
test('same receipt cannot move to another division or plan',async()=>{
  const h=harness({subscriber:id=>receipt(id, id==='account-A'?'academy':'federation')});
  assert.equal((await h.call()).status,200);
  assert.notEqual((await h.call({userId:'account-B',division:'federation'})).status,200);
  assert.equal(h.records.size,1);
});
test('repo uses conflict-ignore plus independent read, never overwrites an owner',async()=>{
  const calls=[];const saved={receipt_hash:'hash',owner_id:'A'};
  const client={rpc:async name=>({data:name==='yhu_google_play_sandbox_ready',error:null}),from:table=>{calls.push(['table',table]);return {
    upsert:async (row,opts)=>{calls.push(['upsert',opts]);return {error:null}},
    select:()=>({eq:()=>({maybeSingle:async()=>({data:saved,error:null})}),limit:async()=>({error:null})})
  }}};
  const repo=createGooglePlaySandboxClaimsRepo(client);
  assert.equal(await repo.ready(),true);assert.deepEqual(await repo.claim({owner_id:'B',receipt_hash:'hash'}),saved);
  assert.deepEqual(calls.find(x=>x[0]==='upsert')[1],{onConflict:'receipt_hash',ignoreDuplicates:true});
});
test('separate QA schema does not grant real badge or payment access; Android route isolated from Apple',()=>{
  const sql=fs.readFileSync('scripts/yhu-google-play-sandbox-qa.sql','utf8');
  assert.match(sql,/receipt_hash text primary key/);assert.match(sql,/enable row level security/);
  assert.match(sql,/grant select, insert .* to service_role/);assert.doesNotMatch(sql,/yhu_verified_badge_records|payment_ledger|referral_commissions/);
  const service=fs.readFileSync('backend/services/yhuGooglePlaySandbox.js','utf8');
  assert.doesNotMatch(service,/paymentLedgerRepo|upsertVerifiedBadgeRecord|firestore\.collection/);
  const ctrl=fs.readFileSync('controllers/paymentControllers.js','utf8');
  assert.ok(ctrl.indexOf('if (isGooglePlayRequest(req))',ctrl.indexOf('async function syncVerifiedBadgeRevenueCat'))<ctrl.indexOf('const revenueCatConfig =',ctrl.indexOf('async function syncVerifiedBadgeRevenueCat')));
  const frontend=fs.readFileSync('frontend/src/features/settings/settingsRevenueCat.js','utf8');assert.match(frontend,/X-YHU-Native-Store': 'google_play'/);
});

// Google Play renewal order IDs are not stable across billing periods.
test('read-only relaunch retains verified renewed monthly badge, no duplicate claim',async()=>{
  let order='GPA.1234-5678-9012-34567', expires='2026-12-30T00:00:00Z';
  const h=harness({subscriber:id=>receipt(id,'academy','monthly',{store_transaction_id:order,expires_date:expires})});
  assert.equal((await h.call()).status,200);
  order+='..0'; expires='2026-12-31T00:00:00Z';
  const reopened=await h.call({claim:false}); assert.equal(reopened.status,200);assert.equal(reopened.body.badge.expiresAt,'2026-12-31T00:00:00.000Z');
  assert.equal(h.records.size,1);assert.equal(h.counts().claimsCalled,1);
  assert.equal((await h.call({userId:'account-B',claim:true})).body.code,'google_play_owner_mismatch');
  expires='2026-12-28T00:00:00Z';assert.notEqual((await h.call({claim:false})).status,200);
});
test('legacy renewal evidence is read-only and cannot transfer ownership',async()=>{
  const base='GPA.1111-2222-3333-44444';
  const h=harness({subscriber:id=>receipt(id,'federation','monthly',{store_transaction_id:base+'..1'})});
  const hash=hashReceipt(base+'..0');h.records.set(hash,{receipt_hash:hash,owner_id:'account-A',division:'federation',product_identifier:'com.younghustlersuniverse.yhf.monthly',billing_plan:'monthly',is_sandbox:true});
  assert.equal((await h.call({division:'federation',claim:false})).status,200);assert.equal(h.records.size,1);
  assert.equal((await h.call({division:'federation',userId:'account-B'})).body.code,'google_play_owner_mismatch');
  assert.equal((await h.call({division:'federation'})).status,200);assert.equal(h.records.get(hashReceipt(base)).owner_id,'account-A');
});
test('new renewal chain without prior claim cannot be projected merely on relaunch',async()=>{
  const h=harness({subscriber:receipt('account-A','academy','monthly',{store_transaction_id:'GPA.9999-8888-7777-66666..0'})});assert.notEqual((await h.call({claim:false})).status,200);assert.equal(h.records.size,0);
});

test('a known expired monthly chain reports inactive and never alters ownership',async()=>{
  let expired=false;
  const order='GPA.2222-3333-4444-55555';
  const h=harness({subscriber:id=>receipt(id,'academy','monthly',expired?{
    purchase_date:'2026-12-27T00:00:00Z',expires_date:'2026-12-28T00:00:00Z',store_transaction_id:order+'..1'
  }:{store_transaction_id:order})});
  assert.equal((await h.call()).status,200);expired=true;
  for(const claim of [false,true])assert.equal((await h.call({claim})).body.code,'revenuecat_entitlement_inactive');
  assert.notEqual((await h.call({userId:'account-B'})).body.code,'revenuecat_entitlement_inactive');
  assert.equal(h.records.size,1);assert.equal(h.counts().claimsCalled,1);
});
test('unclaimed expired receipt, invalid date, future grace, refund or mismatched entitlement stays blocked',async()=>{
  const order='GPA.2222-3333-4444-55555';
  for(const overrides of [{},{expires_date:'invalid'},{grace_period_expires_date:'2027-01-01'},{refunded_at:'2026-12-28'},{is_pending:true}]){
    const h=harness({subscriber:receipt('account-A','academy','monthly',{purchase_date:'2026-12-27T00:00:00Z',expires_date:'2026-12-28T00:00:00Z',store_transaction_id:order,...overrides})});
    if(Object.keys(overrides).length){const hash=hashReceipt(order);h.records.set(hash,{receipt_hash:hash,owner_id:'account-A',division:'academy',product_identifier:'com.younghustlersuniverse.yha.monthly',billing_plan:'monthly',is_sandbox:true});}
    const r=await h.call();if(overrides.grace_period_expires_date){assert.equal(r.status,200);}else assert.notEqual(r.body.code,'revenuecat_entitlement_inactive');
    assert.equal(h.counts().claimsCalled,0);
  }
});

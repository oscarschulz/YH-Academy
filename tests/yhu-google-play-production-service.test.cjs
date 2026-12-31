'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {googlePlayProductionReady,fetchProductionSubscriber,createGooglePlayProductionService,webhookSignal}=require('../backend/services/yhuGooglePlayProductionService');
const now=Date.parse('2026-12-30T04:00:00Z'),uid='qa-fixture-owner',sku='com.younghustlersuniverse.yha.monthly';
const env={YHU_GOOGLE_PLAY_PRODUCTION_ENABLED:'true',YHU_GOOGLE_PLAY_PRODUCTION_LEDGER_READY:'true',YHU_GOOGLE_PLAY_PRODUCTION_RTDN_READY:'true',YHU_DEPLOYMENT_STAGE:'production',VERCEL_ENV:'production',YHU_GOOGLE_PLAY_PRODUCTION_DATABASE_URL:'https://mxswibewphdpceelrweq.supabase.co',YHU_SUPABASE_URL:'https://mxswibewphdpceelrweq.supabase.co',REVENUECAT_SECRET_API_KEY:'synthetic-server-key',YHU_REVENUECAT_WEBHOOK_SECRET:'synthetic-webhook-secret-000000000000'};
function fixture(options={}){const calls=[];const repository={ready:async()=>true,readMember:async userId=>({user_id:userId,auth_uid:userId,account_status:'active',is_deleted:false,raw_data:{academyMembershipStatus:'approved'}}),readBadge:async()=>null,readReceipt:async()=>null,atomicApply:async arg=>{calls.push(arg);return {ok:true,badge:{active:true,provider:'google_play'}}},...options.repository};const subscriber={original_app_user_id:uid,entitlements:{yha_access:{product_identifier:sku}},subscriptions:{[sku]:{store:'play_store',is_sandbox:false,store_transaction_id:'GPA.1234-5678-9012-34567',purchase_date:'2026-12-29T04:00:00Z',expires_date:'2027-01-29T04:00:00Z',product_plan_identifier:'monthly'}},non_subscriptions:{}}; const s=createGooglePlayProductionService({env:options.env||env,fetchSubscriber:options.fetchSubscriber||(async()=>({subscriber})),repository,now:()=>now});return {s,calls};}
test('disabled by default',()=>assert.equal(googlePlayProductionReady({}),false));
for(const [name,patch] of Object.entries({preview:{VERCEL_ENV:'preview'},qa:{YHU_DEPLOYMENT_STAGE:'qa'},'ledger missing':{YHU_GOOGLE_PLAY_PRODUCTION_LEDGER_READY:'false'},'RTDN missing':{YHU_GOOGLE_PLAY_PRODUCTION_RTDN_READY:'false'},'staging database':{YHU_GOOGLE_PLAY_PRODUCTION_DATABASE_URL:'https://blsdlhrmfwpftotflaan.supabase.co',YHU_SUPABASE_URL:'https://blsdlhrmfwpftotflaan.supabase.co'}}))test(name+' cannot enable',()=>assert.equal(googlePlayProductionReady({...env,...patch}),false));
test('valid production receipt uses atomic apply only',async()=>{const {s,calls}=fixture();const result=await s.sync({userId:uid,division:'academy'});assert.equal(result.status,200);assert.equal(calls.length,1);assert.equal(calls[0].proof.isSandbox,false);assert.equal(calls[0].expectedUpdatedAt,null);});
test('store unavailable no write',async()=>{const {s,calls}=fixture({repository:{ready:async()=>false}});assert.equal((await s.sync({userId:uid,division:'academy'})).status,503);assert.equal(calls.length,0);});
test('QA account rejected before fetching provider',async()=>{const {s,calls}=fixture({repository:{readMember:async()=>({user_id:uid,auth_uid:uid,account_status:'active',raw_data:{billingQaOnly:true}})},fetchSubscriber:async()=>{throw Error('must not be called')}});assert.equal((await s.sync({userId:uid,division:'academy'})).status,403);assert.equal(calls.length,0);});
test('atomic failure cannot report success',async()=>{const {s}=fixture({repository:{atomicApply:async()=>({ok:false,code:'receipt_owner_mismatch'})}});assert.equal((await s.sync({userId:uid,division:'academy'})).status,409);});
test('client public SDK key cannot fetch production data',async()=>{await assert.rejects(fetchProductionSubscriber(uid,{...env,REVENUECAT_SECRET_API_KEY:'goog_fixture'},async()=>{throw Error('must not be fetched')}),/Secret key required/);});
const body={event:{id:'synthetic',environment:'PRODUCTION',store:'PLAY_STORE',app_id:'apped1ecb13bd',type:'RENEWAL',app_user_id:uid,product_id:sku}};
const authorization='Bearer '+env.YHU_REVENUECAT_WEBHOOK_SECRET;
test('valid authenticated webhook only returns reconciliation signal',()=>assert.deepEqual(webhookSignal({authorization,body,env}),{ok:true,userId:uid,division:'academy',eventId:'synthetic'}));
test('bad token rejected',()=>assert.equal(webhookSignal({authorization:'Bearer fake',body,env}).status,401));
test('sandbox webhook rejected',()=>assert.equal(webhookSignal({authorization,body:{event:{...body.event,environment:'SANDBOX'}},env}).status,400));
test('Apple webhook rejected',()=>assert.equal(webhookSignal({authorization,body:{event:{...body.event,store:'APP_STORE'}},env}).status,400));
test('Transfer requires review; no automatic reassignment',()=>assert.equal(webhookSignal({authorization,body:{event:{...body.event,type:'TRANSFER'}},env}).code,'manual_review_required'));
test('subscription extension is a reconciliation signal, not a payment proof',()=>{
 const extension={event:{...body.event,id:'extension-fixture',type:'SUBSCRIPTION_EXTENDED',price:2.81,currency:'USD'}};
 assert.deepEqual(webhookSignal({authorization,body:extension,env}),{ok:true,userId:uid,division:'academy',eventId:'extension-fixture'});
});

test('app-closed lifetime reconciliation uses verified provider truth and repeats without another write',async()=>{
 const {inspect}=require('../backend/services/yhuGooglePlayProductionReceipt');
 const lifetime='com.younghustlersuniverse.yha.lifetime';
 const row={store:'play_store',is_sandbox:false,store_transaction_id:'GPA.1234-5678-9012-34567',purchase_date:'2026-12-29T04:00:00Z'};
 const subscriber={original_app_user_id:uid,entitlements:{yha_access:{product_identifier:lifetime}},subscriptions:{},non_subscriptions:{[lifetime]:[row]}};
 const proof=inspect({subscriber,userId:uid,division:'academy',now}).proof;
 const member={user_id:uid,auth_uid:uid,account_status:'active',is_deleted:false,raw_data:{academyMembershipStatus:'approved',federationMembershipStatus:'approved'}};
 const federation={provider:'apple',active:true,status:'active'};
 let current={...proof,active:true,status:'active'},writes=0;
 const claim={owner_id:uid,division:'academy',product_identifier:lifetime,billing_plan:'lifetime',is_sandbox:false,last_status:'active',last_store_transaction_id:proof.providerPaymentId};
 row.revoked_at='2026-12-30T03:00:00Z';subscriber.entitlements={};
 const repository={ready:async()=>true,readMember:async()=>member,readBadge:async(userId,division)=>({updated_at:'canonical-version',mapped:division==='academy'?current:federation}),readReceipt:async()=>claim,atomicApply:async arg=>{
  assert.equal(arg.userId,uid);assert.equal(arg.division,'academy');assert.equal(arg.proof.receiptHash,proof.receiptHash);
  assert.equal(arg.expectedUpdatedAt,'canonical-version');assert.equal(arg.state,'revoked');
  writes++;claim.last_status=arg.state;current={...arg.proof,active:false,status:arg.state};return {ok:true,badge:current};
 }};
 const s=createGooglePlayProductionService({env,fetchSubscriber:async()=>({subscriber}),repository,now:()=>now});
 // Explicit service entry point with no device, webhook, network or payment.
 const first=await s.sync({userId:uid,division:'academy'});
 assert.equal(first.status,200);assert.equal(first.body.badge.active,false);assert.equal(first.body.badge.status,'revoked');
 const repeated=await s.sync({userId:uid,division:'academy'});
 assert.equal(repeated.status,200);assert.equal(writes,1);
 assert.equal(member.raw_data.academyMembershipStatus,'approved');assert.equal(federation.active,true);
 // A different receipt or another provider must not be revoked by this evidence.
 current={...proof,receiptHash:'different',active:true,status:'active'};
 assert.equal((await s.sync({userId:uid,division:'academy'})).status,409);
 current={provider:'apple',active:true,status:'active'};
 assert.equal((await s.sync({userId:uid,division:'academy'})).status,409);assert.equal(writes,1);
});

test('exact monthly lifecycle duplicate is a no-op; changed cancellation and renewal are applied',async()=>{
 const {inspect}=require('../backend/services/yhuGooglePlayProductionReceipt');
 const row={store:'play_store',is_sandbox:false,store_transaction_id:'GPA.1234-5678-9012-34567',purchase_date:'2026-12-29T04:00:00Z',expires_date:'2027-01-29T04:00:00Z',product_plan_identifier:'monthly'};
 const subscriber={original_app_user_id:uid,entitlements:{yha_access:{product_identifier:sku}},subscriptions:{[sku]:row},non_subscriptions:{}};
 const proof=inspect({subscriber,userId:uid,division:'academy',now}).proof;
 let badge={...proof,active:true,status:'active'}, writes=0;
 const claim={owner_id:uid,division:'academy',product_identifier:sku,billing_plan:'monthly',is_sandbox:false,last_status:'active',last_store_transaction_id:proof.providerPaymentId};
 const {s}=fixture({fetchSubscriber:async()=>({subscriber}),repository:{readBadge:async()=>({updated_at:'canonical-version',mapped:badge}),readReceipt:async()=>claim,atomicApply:async arg=>{writes++;badge={...arg.proof,active:arg.state==='active',status:arg.state};claim.last_store_transaction_id=arg.proof.providerPaymentId;claim.last_status=arg.state;return {ok:true,badge};}}});
 assert.equal((await s.sync({userId:uid,division:'academy'})).status,200);assert.equal(writes,0);
 row.unsubscribe_detected_at='2026-12-29T05:00:00Z';assert.equal((await s.sync({userId:uid,division:'academy'})).status,200);assert.equal(writes,1);
 assert.equal((await s.sync({userId:uid,division:'academy'})).status,200);assert.equal(writes,1);
 row.store_transaction_id+='..0';row.expires_date='2027-02-28T04:00:00Z';assert.equal((await s.sync({userId:uid,division:'academy'})).status,200);assert.equal(writes,2);
 assert.equal((await s.sync({userId:uid,division:'academy'})).status,200);assert.equal(writes,2);
});

test('production readiness requires exact YHU project and webhook configured',()=>{assert.equal(googlePlayProductionReady({...env,YHU_SUPABASE_URL:'https://other.supabase.co',YHU_GOOGLE_PLAY_PRODUCTION_DATABASE_URL:'https://other.supabase.co'}),false);assert.equal(googlePlayProductionReady({...env,YHU_REVENUECAT_WEBHOOK_SECRET:''}),false);});
test('billing readiness requires eligible member and atomic database access',async()=>{const {s}=fixture();assert.equal(await s.readiness({userId:uid,division:'academy'}),true);const denied=fixture({repository:{ready:async()=>false}});assert.equal(await denied.s.readiness({userId:uid,division:'academy'}),false);const qa=fixture({repository:{readMember:async()=>({user_id:uid,auth_uid:uid,account_status:'active',raw_data:{billingQaOnly:true,academyMembershipStatus:'approved'}})}});assert.equal(await qa.s.readiness({userId:uid,division:'academy'}),false);});

test('only authoritative absence with no active canonical badge allows new purchase',async()=>{const subscriber={original_app_user_id:uid,entitlements:{},subscriptions:{},non_subscriptions:{}};const f=fixture({fetchSubscriber:async()=>({subscriber})});assert.equal((await f.s.sync({userId:uid,division:'academy'})).body.code,'google_play_no_active_receipt');const held=fixture({fetchSubscriber:async()=>({subscriber}),repository:{readBadge:async()=>({mapped:{active:true,status:'active',provider:'google_play',expiresAt:'2027-01-29T04:00:00Z'}})}});assert.equal((await held.s.sync({userId:uid,division:'academy'})).body.code,'google_play_no_verified_receipt');});

test('historical event confirms immutable receipt owner before exact order-only RPC',async()=>{const sku='com.younghustlersuniverse.yha.monthly';const tx='GPA.1234-5678-9012-34567';let writes=0;const claim={owner_id:uid,division:'academy',product_identifier:sku,billing_plan:'monthly',is_sandbox:false,last_store_transaction_id:tx+'..1'};const {s}=fixture({repository:{readReceipt:async()=>claim,applyHistoricalOrder:async a=>{writes++;assert.equal(a.proof.providerPaymentId,tx);return {ok:true}}}});assert.equal(await s.reconcileHistorical({userId:uid,division:'academy',transactionId:tx,productIdentifier:sku}),true);assert.equal(writes,1);claim.owner_id='other';assert.equal(await s.reconcileHistorical({userId:uid,division:'academy',transactionId:tx,productIdentifier:sku}),false);assert.equal(writes,1);});

test('canonical legacy YHU member works with existing persisted identifiers and verified provider proof', async()=>{
 const member={user_id:uid,auth_uid:'',firebase_uid:uid,source_document_id:uid,account_status:'active',is_deleted:false,raw_data:{academyMembershipStatus:'approved'}};
 const {s,calls}=fixture({repository:{readMember:async()=>member}});
 assert.equal(await s.readiness({userId:uid,division:'academy'}),true);
 assert.equal((await s.sync({userId:uid,division:'academy'})).status,200);
 assert.equal(calls.length,1);assert.equal(calls[0].userId,uid);assert.equal(calls[0].proof.isSandbox,false);
});
test('canonical legacy identity rejects aliases, conflicts, and incomplete persisted bindings',async()=>{
 const canonical={user_id:uid,auth_uid:'',firebase_uid:uid,source_document_id:uid,account_status:'active',is_deleted:false,raw_data:{academyMembershipStatus:'approved'}};
 for(const patch of [{user_id:'other'},{auth_uid:'other'},{firebase_uid:'other'},{source_document_id:'other'},{firebase_uid:null},{source_document_id:''},{is_deleted:true},{account_status:'suspended'},{raw_data:{billingQaOnly:true,academyMembershipStatus:'approved'}}]){
  const {s,calls}=fixture({repository:{readMember:async()=>({...canonical,...patch})},fetchSubscriber:async()=>{throw Error('must not fetch')}});
  assert.equal(await s.readiness({userId:uid,division:'academy'}),false);
  assert.equal((await s.sync({userId:uid,division:'academy'})).status,403);
  assert.equal(calls.length,0);
 }
});
test('SQL canonical identity guard preserves service-only permission and receipt sandbox rejection',()=>{
 const sql=require('node:fs').readFileSync(require('node:path').join(__dirname,'../scripts/yhu-google-play-production-atomic-candidate.sql'),'utf8');
 assert.match(sql,/where user_id=p_uid and \(auth_uid=p_uid or \(coalesce\(auth_uid,''\)='' and firebase_uid=p_uid and source_document_id=p_uid\)\) for update;/);
 assert.match(sql,/security invoker/i);
 assert.match(sql,/p_proof->'isSandbox' is distinct from 'false'::jsonb/);
 assert.match(sql,/revoke all on function public\.yhu_apply_google_play_production_badge.*from public,\s*anon,\s*authenticated/i);
});
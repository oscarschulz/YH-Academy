'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createReleaseTestService,releaseTestEnabled}=require('../backend/services/yhuGooglePlayReleaseTest');
const {inspect,inspectSandbox}=require('../backend/services/yhuGooglePlayProductionReceipt');
const {verifyOrder,verifySandboxOrder}=require('../backend/services/yhuGooglePlayOrderProof');
const uid='qa-exact-release-member',sku='com.younghustlersuniverse.yha.monthly',tx='GPA.9999-9999-9999-99888';
const now=Date.parse('2026-12-31T03:40:00Z'),env={YHU_GOOGLE_PLAY_RELEASE_TEST_ENABLED:'true',YHU_GOOGLE_PLAY_RELEASE_TEST_UID:uid,YHU_GOOGLE_PLAY_RELEASE_TEST_UNTIL:new Date(now+3600000).toISOString(),YHU_GOOGLE_PLAY_PRODUCTION_ENABLED:'false',YHU_DEPLOYMENT_STAGE:'production',VERCEL_ENV:'production',YHU_SUPABASE_URL:'https://mxswibewphdpceelrweq.supabase.co',REVENUECAT_SECRET_API_KEY:'synthetic-server-key'};
const member={user_id:uid,auth_uid:'',firebase_uid:uid,source_document_id:uid,account_status:'active',is_deleted:false,raw_data:{academyMembershipStatus:'approved',federationMembershipStatus:'approved'}};
const subscriber=(patch={})=>({original_app_user_id:uid,subscriptions:{[sku]:{store:'play_store',is_sandbox:true,store_transaction_id:tx,purchase_date:'2026-12-31T03:30:00Z',expires_date:'2026-12-31T03:45:00Z',product_plan_identifier:'monthly',...patch}},entitlements:{yha_access:{product_identifier:sku}},non_subscriptions:{}});
const fixture=(options={})=>{const calls=[];const s=createReleaseTestService({env,now:()=>now,readMember:async x=>{calls.push(['member',x]);return member},fetchSubscriber:async x=>{calls.push(['subscriber',x]);return {subscriber:subscriber()}},readOrder:async p=>{calls.push(['order',p]);return {ok:true,orderId:p.providerPaymentId,productIdentifier:p.productIdentifier,paymentStatus:'paid'}},...options});return {s,calls}};
test('release tester only; expiry and all production environment conditions required',()=>{
 assert.equal(releaseTestEnabled(uid,env,now),true);
 for(const [id,patch] of [['other',{}],[uid,{YHU_GOOGLE_PLAY_RELEASE_TEST_ENABLED:'false'}],[uid,{YHU_GOOGLE_PLAY_PRODUCTION_ENABLED:'true'}],[uid,{YHU_GOOGLE_PLAY_RELEASE_TEST_UNTIL:new Date(now-1).toISOString()}],[uid,{YHU_GOOGLE_PLAY_RELEASE_TEST_UNTIL:new Date(now+25*3600000).toISOString()}],[uid,{VERCEL_ENV:'preview'}],[uid,{YHU_SUPABASE_URL:'https://blsdlhrmfwpftotflaan.supabase.co'}],[uid,{REVENUECAT_SECRET_API_KEY:'goog_fixture'}]])assert.equal(releaseTestEnabled(id,{...env,...patch},now),false);
});
test('exact tester only with canonical live account and approved division',async()=>{
 const {s,calls}=fixture();assert.equal(await s.readiness({userId:uid,division:'academy'}),true);
 const blocked=await s.sync({userId:'other',division:'academy'});assert.equal(blocked.status,503);assert.equal(calls.filter(c=>c[0]!=='member').length,0);
});
test('actual read-only sandbox verified, no live grant or ledger',async()=>{
 const {s,calls}=fixture();const r=await s.sync({userId:uid,division:'academy'});assert.equal(r.status,200);assert.equal(r.body.sandboxTestOnly,true);assert.equal(r.body.badge.isSandbox,true);assert.equal(r.body.badge.qaOnly,true);assert.equal(r.body.badge.active,true);assert.equal(r.body.badge.amount,0);assert.equal(calls.filter(c=>c[0]==='order').length,1);assert.equal(calls.find(c=>c[0]==='order')[1].isSandbox,true);
});
test('no receipt returns exact safe pre-purchase code',async()=>{
 const {s}=fixture({fetchSubscriber:async()=>({subscriber:{original_app_user_id:uid,entitlements:{},subscriptions:{},non_subscriptions:{}}})});assert.equal((await s.sync({userId:uid,division:'academy'})).body.code,'google_play_no_active_receipt');
});
test('real purchases, other original owner, malformed and pending receipts fail closed',async()=>{
 for(const sub of [subscriber({is_sandbox:false}),{...subscriber(),original_app_user_id:'other'},subscriber({is_pending:true}),subscriber({store_transaction_id:'invalid'})]){
  const {s,calls}=fixture({fetchSubscriber:async()=>({subscriber:sub})});assert.equal((await s.sync({userId:uid,division:'academy'})).status,409);assert.equal(calls.some(c=>c[0]==='order'),false);
 }
});
test('order mismatch, provider outage, and conflicting canonical identity fail closed',async()=>{
 const bad=fixture({readOrder:async()=>({ok:true,orderId:'other',productIdentifier:sku,paymentStatus:'paid'})});assert.equal((await bad.s.sync({userId:uid,division:'academy'})).status,503);
 const mismatch=fixture({readMember:async()=>({...member,auth_uid:'other'})});assert.equal(await mismatch.s.readiness({userId:uid,division:'academy'}),false);
 const disabled=fixture({readOrder:undefined,env:{...env,YHU_GOOGLE_PLAY_RELEASE_TEST_ENABLED:'false'}});assert.equal(await disabled.s.readiness({userId:uid,division:'academy'}),false);
});
test('read-only self display preserves live badges and no cross-user overlay',async()=>{
 const {s,calls}=fixture();const existing={academy:{active:true,provider:'stripe',status:'active',expiresAt:'2027-01-01T00:00:00Z'}};
 assert.deepEqual((await s.overlay({userId:uid,badges:existing})).academy,existing.academy);
 const before=calls.length;assert.deepEqual(await s.overlay({userId:'other',badges:{}}),{});assert.equal(calls.length,before);
});
test('expired sandbox subscription returns inactive with correct exact renewal',async()=>{
 const {s}=fixture({fetchSubscriber:async()=>({subscriber:subscriber({expires_date:'2026-12-31T03:35:00Z'})})});const result=await s.sync({userId:uid,division:'academy'});assert.equal(result.status,200);assert.equal(result.body.badge.active,false);assert.equal(result.body.badge.status,'expired');
});
test('production receipt and finance evidence can never accept test proofs',()=>{
 assert.equal(inspect({subscriber:subscriber(),userId:uid,division:'academy',now}).proof,undefined);
 const testProof=inspectSandbox({subscriber:subscriber(),userId:uid,division:'academy',now}).proof;
 assert.equal(testProof.isSandbox,true);
 assert.equal(require('../backend/services/yhuGooglePlayProductionReceipt').decide({inspection:{state:'active',proof:testProof},userId:uid,eligible:true,claim:{checked:true,receiptHash:testProof.receiptHash,isSandbox:false,ownerId:null},now}).action,'no_write');
 assert.equal(verifyOrder({order:{},proof:testProof,now}).code,'receipt_unverified');
 assert.equal(verifySandboxOrder({order:{},proof:{...testProof,isSandbox:false},now}).code,'receipt_unverified');
});
test('release tester is display-only and visited profile has an explicit deny guard',()=>{
 const payment=fsRead('controllers/paymentControllers.js'),profile=fsRead('academyControllers.js'),service=fsRead('backend/services/yhuGooglePlayReleaseTest.js');
 assert.ok(profile.includes('!req.params?.targetUserId&&tester.enabled(uid)'));
 assert.ok(payment.includes('buildMySubscriptionsSnapshot(viewer,{sandboxTestView:true})'));
 for(const method of ['.insert(','.update(','.upsert(','.rpc(','atomicApply','paymentLedgerRepo'])assert.equal(service.includes(method),false);
});
function fsRead(path){return require('node:fs').readFileSync(require('node:path').join(__dirname,'..',path),'utf8')}

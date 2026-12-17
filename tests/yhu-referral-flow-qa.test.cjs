'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=p=>fs.readFileSync(require('node:path').join(__dirname,'..',p),'utf8');
const response=()=>({statusCode:200,headers:{},set(k,v){this.headers[k]=v},status(n){this.statusCode=n;return this},sendStatus(n){return this.status(n)},json(body){this.body=body;return this},send(body){this.body=body;return this}});

test('YHU referral link capture and signup record stay pending until a paid purchase',async()=>{
 const landing=read('frontend/src/features/landing/landingAuth.js');
 const js=landing.slice(landing.indexOf('function normalizeReferralCode'),landing.indexOf('export function setPendingVerifyEmail')).replaceAll('export function','function');
 const map=new Map();const storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k),removeItem:k=>map.delete(k)};
 const env={URL,window:{location:{href:'https://www.younghustlersuniverse.com/?ref=yh-example'}},localStorage:storage,sessionStorage:storage};
 const browser=vm.runInNewContext("const REFERRAL_KEY='fixture';const clean=String;"+js+";({captureReferralFromUrl,getReferralCode,clearReferralCode})",env);
 assert.equal(browser.captureReferralFromUrl(),'YH-EXAMPLE');
 env.window.location.href='https://www.younghustlersuniverse.com/';
 const code=browser.getReferralCode();assert.equal(code,'YH-EXAMPLE');
 const auth=read('controllers/authControllers.js');
 const calls=new Map();
 const ctx={firestore:{},usersCollection:()=>({where:(_a,_b,c)=>({limit:()=>({get:async()=>c==='YH-EXAMPLE'?
    {empty:false,docs:[{id:'owner',data:()=>({email:'owner@example.invalid'})}]}:{empty:true,docs:[]}})})}),
   universeReferralLedgerCollection:()=>({doc:id=>({get:async()=>({exists:calls.has(id),id,data:()=>calls.get(id)}),set:async val=>calls.set(id,val)})}),
   nowIso:()=>new Date().toISOString(),UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT:28.12,UNIVERSE_REFERRAL_COMMISSION_CURRENCY:'USD'};
 const f=vm.runInNewContext(auth.slice(auth.indexOf('function normalizeUniverseReferralCode'),auth.indexOf('function buildUniverseReferralBaseUrl'))+';({buildUniverseReferralAttribution,createPendingUniverseReferralLedger})',ctx);
 assert.equal(await f.buildUniverseReferralAttribution({referralCode:code,referredUid:'owner'}),null);
 assert.equal(await f.buildUniverseReferralAttribution({referralCode:'bad',referredUid:'buyer'}),null);
 const referredBy=await f.buildUniverseReferralAttribution({referralCode:code,referredUid:'buyer',referredEmail:'buyer@example.invalid'});
 assert.equal(referredBy.referrerUid,'owner');
 for(let i=0;i<2;i++)await f.createPendingUniverseReferralLedger({referredUid:'buyer',referredBy});
 assert.equal(calls.size,1);assert.equal([...calls.values()][0].rewardStatus,'awaiting_payment');assert.equal([...calls.values()][0].totalCommissionAmount,0);
 assert.match(auth,/referredBy = await buildUniverseReferralAttribution/);
 assert.match(auth,/await ensureVerifiedYhuIdentity\(updatedUser, 'auth_verify_otp'\)/);
 browser.clearReferralCode();assert.equal(browser.getReferralCode(),'');
});
test('withdrawal handler binds to signed-in referrer and never returns bank details',async()=>{
 const module={exports:{}};const calls=[];
 vm.runInNewContext(read('controllers/referralMoneyControllers.js'),{module,require:key=>key.includes('supabaseAdmin')?{yhuSupabaseAdmin:{rpc:async(_fn,args)=>{calls.push(args);return {data:{id:'fixture',status:'pending_review',amount:7.91}}}}}:{UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT:28.12}});
 const post=module.exports.requestReferralWithdrawal;
 const body={requestId:'00000000-0000-4000-8000-000000000001',amount:'7.91',bankCountry:'Philippines',bankName:'Test Bank',accountName:'Synthetic user',accountNumber:'1234567',receiverUid:'not-the-viewer'};
 let r=response();await post({body},r);assert.equal(r.statusCode,401);
 r=response();await post({user:{id:'owner'},body:{...body,amount:'7.911'}},r);assert.equal(r.statusCode,400);assert.equal(calls.length,0);
 r=response();await post({user:{id:'owner'},body},r);assert.equal(r.statusCode,201);
 assert.equal(calls[0].p_uid,'owner');assert.equal(calls[0].p_amount_minor,791);assert.equal(r.headers['Cache-Control'],'private, no-store');assert.equal(r.body.withdrawal.accountNumber,undefined);
});
test('signed synthetic Stripe Checkout event enters the actual webhook without the buyer returning',async()=>{
 const stripe=require('stripe')('sk_test_fixture_no_requests');
 const secret='whsec_local_fixture';
 const code=read('server.js'),start=code.indexOf("app.post('/api/stripe/webhook'"),end=code.indexOf('\napp.',start+10);
 let hook,settlements=0;
 let failSettlement=false;
 vm.runInNewContext(code.slice(start,end),{app:{post(_url,_raw,fn){hook=fn}},express:{raw:()=>()=>{}},Buffer,console:{error(){},warn(){},log(){}},
   getStripeClient:()=>stripe,sanitizeText:v=>String(v??'').trim(),getStripeExpandableId:v=>typeof v==='string'?v:v?.id,
   process:{env:{NODE_ENV:'production',STRIPE_WEBHOOK_SECRET:secret}},
   reconcileCurrentStripeBadgeCheckout:async(input)=>{
     assert.equal(input.userId,'buyer');assert.equal(input.division,'federation');
     assert.equal(input.paymentId,'ledger-fixture');assert.equal(input.requestedSession,'cs_test_fixture');
     settlements++;return {status:failSettlement ? 503 : 200};
   }});
 const fire=async(status,key=secret,type="checkout.session.completed",reference="ledger-fixture")=>{
   const data=JSON.stringify({type,data:{object:{id:'cs_test_fixture',mode:'payment',payment_status:status,client_reference_id:reference,payment_intent:'pi_fixture',metadata:{kind:'verified_badge',paymentLedgerId:'ledger-fixture',userId:'buyer',badgeDivision:'federation'}}}});
   const r=response();const signature=stripe.webhooks.generateTestHeaderString({payload:data,secret:key});
   await hook({headers:{'stripe-signature':signature},body:Buffer.from(data)},r);return r;
 };
 assert.equal((await fire('paid','whsec_wrong')).statusCode,400);assert.equal(settlements,0);
 assert.equal((await fire('unpaid')).statusCode,200);assert.equal(settlements,0);
 assert.equal((await fire('paid')).statusCode,200);assert.equal(settlements,1);
 assert.equal((await fire('paid',secret,'checkout.session.async_payment_succeeded')).statusCode,200);assert.equal(settlements,2);
 assert.equal((await fire('paid',secret,'checkout.session.completed','wrong')).statusCode,400);assert.equal(settlements,2);
 failSettlement=true;
 assert.equal((await fire('paid')).statusCode,500);assert.equal(settlements,3);
});

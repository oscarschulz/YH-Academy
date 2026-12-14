'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const { verifyStripeBadgeCheckout } = require('../backend/services/yhuStripeBadgeRecovery');
const { isEntitlementActive } = require('../backend/services/yhuSubscriptionAccess');
const now = Date.now();
const created = Math.floor(now / 1000) - 120;
const expiry = new Date((created + 30 * 86400) * 1000).toISOString();

function fixture(division, billingPlan = 'one_time') {
  const userId = 'member_one', id = 'existing_checkout', amount = division === 'academy' ? 281 : 2812;
  const metadata = { kind: 'verified_badge', paymentLedgerId:id, userId, badgeDivision:division, billingPlan };
  const payment = { id, payerUid:userId, sourceDivision:division, sourceFeature:'verified_badge', provider:'stripe',
    status:'checkout_started', providerPaymentId:'cs_live_fixture', currency:'USD', amount:amount/100, metadata };
  const session = { id:payment.providerPaymentId, livemode:true, mode:'payment', status:'complete', payment_status:'paid',
    client_reference_id:id, amount_total:amount, currency:'usd', customer:null, payment_intent:'pi_fixture', metadata:{...metadata} };
  const intent = { id:'pi_fixture', livemode:true, status:'succeeded', amount_received:amount, currency:'usd', customer:null, latest_charge:'ch_fixture' };
  const charge = { id:'ch_fixture', livemode:true, paid:true, captured:true, refunded:false, disputed:false,
    amount_refunded:0, amount, currency:'usd', payment_intent:intent.id, customer:null, created };
  const stripe = {checkout:{sessions:{retrieve:async()=>session}},paymentIntents:{retrieve:async()=>intent},charges:{retrieve:async()=>charge}};
  return {payment, session, intent, charge, stripe, division, billingPlan, userId, live:true, now};
}

const source = readFileSync(require.resolve('../server.js'), 'utf8');
const start = source.indexOf("app.post('/api/payments/badges/:division/sync-paid-stripe-checkout'");
const end = source.indexOf("\napp.use('/api', apiRoutes);",start);
function route(f) {
  let badge = { status:'pending_payment', paymentLedgerId:f.payment.id, provider:'stripe', providerPaymentId:f.session.id, billingPlan:f.billingPlan };
  let stored = badge, writes = 0, handler, webhook, accountingCalls=0;
  const signatureClient = require('stripe')('sk_test_no_network_fixture');
  const context={
    app:{post(url,_auth,h){if (url.includes('webhook')) webhook=h; else handler=h}}, requireApiUser(){},
    express:{raw:()=>()=>{}},Buffer,console:{error(){}},sanitizeText:s=>s||'',normalizeYHVerifiedBadgeDivision:s=>s,
    normalizeYHBadgeBillingPlan:s=>s,isEntitlementActive,verifyStripeBadgeCheckout,getStripeClient:()=>({...f.stripe,webhooks:signatureClient.webhooks}),process:{env:{NODE_ENV:'production',STRIPE_WEBHOOK_SECRET:'whsec_qa_fixture'}},
    paymentLedgerRepo:{getPaymentRecordById:async()=>f.payment,recordVerifiedStripeBadgeCheckoutPayment:async({proof})=>{assert.ok(proof.paidAt); accountingCalls++; f.accounted=true}},verifiedBadgeSupabaseRepo:{getVerifiedBadgeRecord:async()=>stored,mapVerifiedBadgeRecord:x=>x},
    getYHVerifiedBadgePlan:()=>({}),buildActiveYHVerifiedBadgePayload:(_plan,p,ctx)=>({...ctx,active:true,status:'active',paymentLedgerId:p.id}),
    firestore:{collection:()=>({doc:()=>({})}),runTransaction:async fn=>fn({
      get:async()=>({exists:true,data:()=>({verificationBadges:{[f.division]:badge}})}),
      set:(_ref,props)=>{badge=props.verificationBadges[f.division];writes++}
    })},syncServerYhuUserToSupabase:async()=>{},syncYHVerifiedBadgeStatusToSupabase:async x=>{stored=x.badge}
  };
  const guardStart = source.indexOf('async function forExistingBillingAccount(');
  const guardEnd = source.indexOf('async function syncYHVerifiedBadgePaymentStatus(', guardStart);
  context.runWithAccountBillingLock = async ({run}) => run();
  context.yhuUsersSupabaseRepo = {getByUid:async()=>f.accountDeleted ? null : {account_status:'active'}};
  runInNewContext(source.slice(guardStart,guardEnd),context);
  runInNewContext(source.slice(start,end),context);
  const hookStart = source.indexOf("app.post('/api/stripe/webhook'");
  const hookEnd = source.indexOf("\napp.post('/api/oxapay/webhook'",hookStart);
  runInNewContext(source.slice(hookStart,hookEnd),context);
  return {get writes(){return writes},get accountingCalls(){return accountingCalls},async event(type='checkout.session.completed'){
    const payload=JSON.stringify({type,data:{object:f.session}});
    const signature=signatureClient.webhooks.generateTestHeaderString({payload,secret:'whsec_qa_fixture'});
    const res={statusCode:200,status(s){this.statusCode=s;return this},json(body){this.body=body;return this},send(){return this}};
    await webhook({headers:{'stripe-signature':signature},body:Buffer.from(payload)},res);
    return res;
  }, async handle({userId=f.userId,sessionId}={}){
    const res={statusCode:200,set(){},status(s){this.statusCode=s;return this},sendStatus(s){return this.status(s)},json(body){this.body=body;return this}};
    await handler({user:{id:userId},params:{division:f.division},body:{payment:f.payment.id,...(sessionId?{sessionId}:{})}},res);
    return res;
  }};
}

for(const division of ['academy','federation']){
  test(division+' legacy one-time return activates and replay does not extend/write',async()=>{
    const f=fixture(division), app=route(f);
    const first=await app.handle(); assert.equal(first.statusCode,200);assert.equal(first.body.active,true);assert.equal(first.body.expiresAt,expiry);assert.equal(f.accounted,true);
    const replay=await app.handle({sessionId:f.session.id});assert.equal(replay.body.expiresAt,expiry);assert.equal(app.writes,1);
  });
  test(division+' lifetime uses verified charge with no expiry',async()=>{
    const f=fixture(division,'lifetime');const app=route(f);
    const res=await app.handle();assert.equal(res.body.active,true);assert.equal(res.body.expiresAt,'');assert.equal(app.writes,1);
  });
}
for(const [reason,mutate] of [
  ['abandoned checkout',f=>{f.session.status='open';f.session.payment_status='unpaid'}],
  ['refunded charge',f=>{f.charge.refunded=true;f.charge.amount_refunded=1}],
  ['disputed charge',f=>{f.charge.disputed=true}],
  ['wrong amount',f=>{f.intent.amount_received--}],
  ['wrong division',f=>{f.session.metadata.badgeDivision='federation'}],
  ['wrong plan',f=>{f.session.metadata.billingPlan='lifetime'}],
  ['expired one-time pass',f=>{f.charge.created-=31*86400}],
  ['wrong Stripe mode',f=>{f.session.livemode=false}],
]){
  test(reason+' cannot activate',async()=>{
    const f=fixture('academy');mutate(f);
    await assert.rejects(verifyStripeBadgeCheckout(f),{statusCode:409});
    const app=route(f);assert.equal((await app.handle()).statusCode,409);assert.equal(app.writes,0);assert.equal(f.accounted,undefined);
  });
}
test('wrong owner and mismatched return session cannot activate',async()=>{
  const app=route(fixture('federation'));
  assert.equal((await app.handle({userId:'another_member'})).statusCode,404);
  assert.equal((await app.handle({sessionId:'cs_live_different'})).statusCode,409);
  assert.equal(app.writes,0);
});

test('only abandoned badge checkouts omit the status label', async () => {
  const raw = readFileSync(require.resolve('../frontend/src/features/settings/settingsUtils.js'), 'utf8');
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(raw.replace(/^import[^\n]+\n/, 'const clearClientAuthState = () => {};')).toString('base64');
  const { statusLabel } = await import(moduleUrl);
  for (const division of ['academy','federation']) {
    const item = { key:'verified_badge', division };
    assert.equal(statusLabel({...item,status:'checkout_started'}), '');
    assert.equal(statusLabel({...item,status:'active',active:true}), 'Active');
    assert.equal(statusLabel({...item,status:'expired'}), 'Expired');
  }
  assert.equal(statusLabel({key:'other',status:'checkout_started'}),'Checkout Started');
});


test('signed YHF event verifies, activates and posts accounting without a browser return',async()=>{
    const f=fixture('federation');
    const harness=route(f);
    assert.equal((await harness.event()).statusCode,200);
    assert.equal(f.accounted,true);
    assert.equal(harness.writes,1);
    assert.equal((await harness.event('checkout.session.async_payment_succeeded')).statusCode,200);
    assert.equal(harness.writes,1);
    assert.equal(harness.accountingCalls,2); // production repository deduplicates by paid source ID
});
test('signed event with a refunded charge never activates or posts accounting',async()=>{
    const f=fixture('federation');f.charge.amount_refunded=100;f.charge.refunded=true;
    const harness=route(f);
    assert.equal((await harness.event()).statusCode,500);
    assert.equal(harness.writes,0);
    assert.equal(harness.accountingCalls,0);
});

test('signed paid checkout retry cannot reactivate a deleted account', async () => {
    const f=fixture('federation');f.accountDeleted=true;
    const harness=route(f);
    assert.equal((await harness.event()).statusCode,200);
    assert.equal((await harness.handle()).statusCode,410);
    assert.equal(harness.writes,0);
    assert.equal(harness.accountingCalls,0);
});

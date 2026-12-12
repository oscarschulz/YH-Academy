'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {verifyStripeBadgeRenewal}=require('../backend/services/yhuStripeBadgeRenewal');
const fs=require('node:fs');
const vm=require('node:vm');

function fixture(){
 const now=Date.parse('2026-12-12T02:00:00Z'), end=now/1000+86400;
 const payment={id:'badge_monthly_fixture',payerUid:'buyer',sourceDivision:'federation',sourceFeature:'verified_badge',provider:'stripe',
   currency:'USD',amount:28.12,status:'paid',providerPaymentId:'cs_test_Initial',metadata:{billingPlan:'monthly',stripeSubscriptionId:'sub_YHU'}};
 const meta={kind:'verified_badge',paymentLedgerId:payment.id,userId:payment.payerUid,badgeDivision:payment.sourceDivision,billingPlan:'monthly'};
 const invoice={id:'in_Renewal',livemode:false,billing_reason:'subscription_cycle',status:'paid',total:2812,amount_paid:2812,currency:'usd',
   customer:'cus_YHU',parent:{subscription_details:{subscription:'sub_YHU'}},
   lines:{has_more:false,data:[{period:{end},parent:{subscription_item_details:{subscription_item:'si_YHU'}}}]}};
 const subscription={id:'sub_YHU',livemode:false,status:'active',customer:'cus_YHU',latest_invoice:invoice.id,metadata:meta,
   items:{has_more:false,data:[{id:'si_YHU',price:{recurring:{interval:'month'}}}]}};
 const pi={id:'pi_Renewal',livemode:false,status:'succeeded',amount_received:2812,currency:'usd',customer:'cus_YHU',latest_charge:'ch_Renewal'};
 const charge={id:'ch_Renewal',livemode:false,paid:true,captured:true,amount_captured:2812,currency:'usd',
   payment_intent:pi.id,customer:'cus_YHU',amount_refunded:0,disputed:false,created:now/1000-30};
 const invoicePayment={status:'paid',currency:'usd',amount_paid:2812,invoice:invoice.id,payment:{type:'payment_intent',payment_intent:pi.id}};
 const stripe={invoices:{retrieve:async()=>invoice},subscriptions:{retrieve:async()=>subscription},
   invoicePayments:{list:async q=>{assert.equal(q.invoice,invoice.id);return {has_more:false,data:[invoicePayment]};}},
   paymentIntents:{retrieve:async()=>pi},charges:{retrieve:async()=>charge}};
 const input={stripe,invoiceId:invoice.id,subscriptionId:subscription.id,payment,invoiceOwner:'buyer',division:'federation',live:false,now};
 return {input,invoice,subscription,charge,pi,invoicePayment,metadata:meta,payment};
}
test('exact captured subscription cycle has an individual invoice, intent and charge',async()=>{
  const f=fixture();const proof=await verifyStripeBadgeRenewal(f.input);
  assert.equal(proof.amountMinor,2812);assert.equal(proof.currency,'USD');
  assert.equal(proof.invoiceId,f.invoice.id);assert.equal(proof.paymentIntentId,f.pi.id);assert.equal(proof.chargeId,f.charge.id);
  assert.equal(proof.isCurrentPeriod,true);
  f.subscription.latest_invoice='in_After';
  assert.equal((await verifyStripeBadgeRenewal(f.input)).isCurrentPeriod,false);
});
for(const [label,change] of [
 ['initial invoice',f=>f.invoice.billing_reason='subscription_create'],
 ['wrong owner',f=>f.input.invoiceOwner='other'],
 ['wrong subscription',f=>f.payment.metadata.stripeSubscriptionId='sub_Other'],
 ['card payment in a different Stripe mode',f=>f.charge.livemode=true],
 ['inconsistent paid invoice amount',f=>f.invoice.amount_paid=100],
 ['wrong InvoicePayment',f=>f.invoicePayment.invoice='in_other'],
 ['wrong charge link',f=>f.charge.payment_intent='pi_other'],
 ['already refunded renewal',f=>f.charge.amount_refunded=1],
 ['open dispute',f=>f.charge.disputed=true],
 ['no captured charge',f=>f.charge.captured=false]
]) test('renewal proof rejects '+label,async()=>{const f=fixture();change(f);await assert.rejects(verifyStripeBadgeRenewal(f.input),/fully captured/);});

test('signed renewal event writes exactly one invoice path, not the initial checkout',async()=>{
 const f=fixture();
 const sdk=require('stripe')('sk_test_fixture_no_requests'),secret='whsec_local_renewal_test';
 const source=fs.readFileSync(require.resolve('../server.js'),'utf8');
 const start=source.indexOf("app.post('/api/stripe/webhook'"),end=source.indexOf("\napp.post('/api/oxapay/webhook'",start);
 const writes=[],syncs=[];
 let hook;
 vm.runInNewContext(source.slice(start,end),{
   Buffer,express:{raw:()=>()=>{}},app:{post(_p,_raw,fn){hook=fn;}},console:{error(){}},
   getStripeClient:()=>({...f.input.stripe,webhooks:sdk.webhooks}),
   process:{env:{NODE_ENV:'development',STRIPE_WEBHOOK_SECRET:secret,YHU_STRIPE_BADGE_RENEWALS_ENABLED:'1'}},
   sanitizeText:x=>String(x??'').trim(),
   resolveStripeInvoiceSubscriptionContext:async()=>({metadata:f.metadata,subscriptionId:'sub_YHU'}),
   paymentLedgerRepo:{getPaymentRecordById:async id=>{assert.equal(id,f.payment.id);return f.payment;},
       recordVerifiedStripeBadgeRenewal:async x=>{writes.push(x);}},
   verifyStripeBadgeRenewal:o=>verifyStripeBadgeRenewal({...o,now:f.input.now}),
   syncStripeRecurringEntitlementFromMetadata:async x=>{syncs.push(x);}
 });
 const send=async(type,key=secret)=>{
   const payload=JSON.stringify({type,livemode:false,data:{object:f.invoice}});
   const signature=sdk.webhooks.generateTestHeaderString({payload,secret:key});
   const res={statusCode:200,status(n){this.statusCode=n;return this;},send(){return this;},json(){return this;}};
   await hook({body:Buffer.from(payload),headers:{'stripe-signature':signature}},res);return res.statusCode;
 };
 assert.equal(await send('invoice.paid','whsec_wrong'),400);
 f.invoice.billing_reason='subscription_create';
 assert.equal(await send('invoice.paid'),200);
 assert.equal(writes.length,0);
 f.invoice.billing_reason='subscription_cycle';
 assert.equal(await send('invoice.paid'),200);
 assert.equal(writes.length,1);assert.equal(writes[0].proof.invoiceId,f.invoice.id);
 assert.equal(syncs[0].preservePaymentLedger,true);
 assert.equal(await send('invoice.payment_failed'),200);
 assert.equal(writes.length,1);assert.equal(syncs[1].preservePaymentLedger,true);
 f.subscription.latest_invoice='in_current';
 assert.equal(await send('invoice.paid'),200);
 assert.equal(writes.length,2);assert.equal(syncs.length,2); // historical receipt does not replace current access
});

test('legacy subscription on the exact matching badge is accepted but never a different badge',async()=>{
  const f=fixture();
  delete f.payment.metadata.stripeSubscriptionId;
  const badge={userId:'buyer',division:'federation',billingPlan:'monthly',provider:'stripe',
    paymentLedgerId:f.payment.id,providerSubscriptionId:'sub_YHU'};
  assert.equal((await verifyStripeBadgeRenewal({...f.input,badge})).invoiceId,f.invoice.id);
  await assert.rejects(verifyStripeBadgeRenewal({...f.input,badge:{...badge,paymentLedgerId:'other'}}),/fully captured/);
  await assert.rejects(verifyStripeBadgeRenewal({...f.input,badge:{...badge,providerSubscriptionId:'sub_wrong'}}),/fully captured/);
});

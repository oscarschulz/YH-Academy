'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fullSucceededRefund,matchBadge,verifyCurrentFullStripeBadgeRefund,refundBadgePayload}=require('../backend/services/yhuStripeBadgeRefund');
const {reconcileStripeReferralAdjustment}=require('../backend/services/yhuStripeReferralEvents');
const {isEntitlementActive}=require('../backend/services/yhuSubscriptionAccess');
const end=Math.floor(Date.now()/1000)+86400;
const payment={id:'stripe_badge_renewal_in_current',provider:'stripe',status:'paid',currency:'USD',sourceFeature:'verified_badge_renewal',sourceDivision:'academy',payerUid:'u1',amount:2.81,
 metadata:{initialPaymentId:'p1',billingPlan:'monthly',stripePaymentIntentId:'pi_current',stripeSubscriptionId:'sub_current',stripeChargeId:'ch_current',stripeInvoiceId:'in_current'}};
const badge={paymentLedgerId:'p1',provider:'stripe',providerPaymentId:'sub_current',providerSubscriptionId:'sub_current',billingPlan:'monthly',division:'academy',userId:'u1',status:'active',paymentStatus:'paid',active:true,expiresAt:new Date(end*1000).toISOString(),learnFromAccess:true,unlocksLearnFrom:true};
function fixture({refundAmount=281,refundStatus='succeeded',latestInvoice='in_current',invoiceIntent='pi_current',live=false}={}){
 const charge={id:'ch_current',livemode:live,payment_intent:'pi_current',paid:true,captured:true,amount_captured:281,currency:'usd'};
 const refunds=[{id:'re_current',object:'refund',charge:'ch_current',payment_intent:'pi_current',currency:'usd',amount:refundAmount,status:refundStatus}];
 const sub={id:'sub_current',livemode:live,customer:'cus_current',latest_invoice:latestInvoice,metadata:{kind:'verified_badge',paymentLedgerId:'p1',userId:'u1',badgeDivision:'academy',billingPlan:'monthly'}};
 const inv={id:'in_current',livemode:live,subscription:'sub_current',customer:'cus_current',currency:'usd',status:'paid',amount_paid:281,billing_reason:'subscription_cycle',lines:{data:[{period:{end}}],has_more:false},payment_intent:invoiceIntent};
 return {charges:{retrieve:async()=>charge},refunds:{list:async()=>({data:refunds,has_more:false})},disputes:{list:async()=>({data:[],has_more:false})},subscriptions:{retrieve:async()=>sub},invoices:{retrieve:async()=>inv},invoicePayments:{list:async()=>({data:[{status:'paid',invoice:'in_current',amount_paid:281,payment:{type:'payment_intent',payment_intent:'pi_current'}}],has_more:false})}};
}
function verify(stripe=fixture(),p=payment,b=badge){return verifyCurrentFullStripeBadgeRefund({stripe,payment:p,badge:b,intentId:'pi_current',chargeId:'ch_current',live:false});}
test('full current renewal refund disables only that badge; gross record unchanged',async()=>{
 const before=structuredClone(payment), unrelated={...badge,division:'federation',paymentLedgerId:'other'};
 const proof=await verify();assert.deepEqual(proof,{intentId:'pi_current',chargeId:'ch_current',invoiceId:'in_current'});
 const after=refundBadgePayload(badge,proof,new Date().toISOString());assert.equal(isEntitlementActive(after),false);assert.equal(after.status,'refunded');assert.equal(after.learnFromAccess,false);assert.deepEqual(payment,before);assert.equal(unrelated.active,true);assert.equal((await verify(fixture(),payment,after)).intentId,'pi_current');
});
test('partial, pending and failed refunds do not revoke access',async()=>{
 for(const opts of [{refundAmount:100},{refundStatus:'pending'},{refundStatus:'failed'}])assert.equal(await verify(fixture(opts)),null);
});
test('old renewal, changed owner, provider, ledger, division, period and intent cannot revoke newer badge',async()=>{
 assert.equal(await verify(fixture({latestInvoice:'in_new'})),null);
 for(const b of [{...badge,userId:'another'},{...badge,provider:'apple'},{...badge,paymentLedgerId:'another'},{...badge,division:'federation'},{...badge,providerSubscriptionId:'sub_new'},{...badge,expiresAt:new Date((end+86400)*1000).toISOString()}])assert.equal(await verify(fixture(),payment,b),null);
 assert.equal(await verify(fixture({invoiceIntent:'pi_new'})),null);
});
test('no cross-mode or mismatched payment charge',async()=>{
 await assert.rejects(verify(fixture({live:true})),/does not match/);
 await assert.rejects(verify(fixture(),{...payment,metadata:{...payment.metadata,stripeChargeId:'ch_other'}}),/charge binding/);
});
test('current lifetime/one-time matching purchase is revoked; other checkout is untouched',async()=>{
 for(const plan of ['lifetime','one_time']){
  const p={...payment,id:'p2',sourceFeature:'verified_badge',providerPaymentId:'cs_test_exact',metadata:{billingPlan:plan,stripePaymentIntentId:'pi_current',stripeCheckoutSessionId:'cs_test_exact'}};
  const b={...badge,paymentLedgerId:'p2',providerSubscriptionId:'',providerPaymentId:'cs_test_exact',billingPlan:plan,lifetimeAccess:plan==='lifetime',expiresAt:plan==='lifetime'?'':badge.expiresAt};
  const q=await verify(fixture(),p,b);assert.equal(q.invoiceId,'');assert.equal(refundBadgePayload(b,q,'now').lifetimeAccess,false);
  assert.equal(await verify(fixture(),p,{...b,providerPaymentId:'cs_test_other'}),null);
 }
});
test('refund proof supports optional mode on refund object, modern invoice payments and initial monthly invoice',async()=>{
 const f=fixture({invoiceIntent:undefined});const original=f.invoices.retrieve;
 f.invoices.retrieve=async()=>({...await original(),payment_intent:null});
 assert.ok(await verify(f));
 const p={...payment,id:'p1',sourceFeature:'verified_badge',metadata:{billingPlan:'monthly',stripePaymentIntentId:'pi_current',stripeSubscriptionId:'sub_current'}};
 f.invoices.retrieve=async()=>({...await original(),billing_reason:'subscription_create',payment_intent:'pi_current'});
 assert.ok(await verify(f,p,badge));
});
test('duplicate refund IDs do not inflate totals; only succeeded refunds count',()=>{
 assert.equal(fullSucceededRefund({capturedMinor:281,refunds:[{id:'re_1',amount:150,status:'succeeded'},{id:'re_1',amount:150,status:'succeeded'}]}),false);
 assert.equal(fullSucceededRefund({capturedMinor:281,refunds:[{id:'re_1',amount:150,status:'succeeded'},{id:'re_2',amount:131,status:'succeeded'}]}),true);
 assert.equal(fullSucceededRefund({capturedMinor:281,refunds:[{id:'re_1',amount:281,status:'pending'}]}),false);
});
test('webhook callback executes on succeeded full refund even for repeated snapshot; never partial',async()=>{
 let callbacks=0,writes=0;
 const repository={findStripeReferralSource:async()=>({rowId:1,sourcePaymentId:payment.id,capturedMinor:281}),reserveStripeReferralRevision:async()=>1,writeStripeReferralExposure:async()=>++writes===1};
 const event={livemode:false,type:'charge.refunded',data:{object:{id:'ch_current',payment_intent:'pi_current'}}};
 const onFullRefund=async x=>{assert.equal(x.sourcePaymentId,payment.id);assert.equal(x.intentId,'pi_current');callbacks++};
 await reconcileStripeReferralAdjustment({stripe:fixture(),event,repository,live:false,onFullRefund});
 await reconcileStripeReferralAdjustment({stripe:fixture(),event,repository,live:false,onFullRefund});
 await reconcileStripeReferralAdjustment({stripe:fixture({refundAmount:10}),event,repository,live:false,onFullRefund});
 assert.equal(callbacks,2);
});
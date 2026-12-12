'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {reconcileStripeReferralAdjustment}=require('../backend/services/yhuStripeReferralEvents');

test('an early refund for a matching badge checkout is retried and never invents a source',async()=>{
  const event={livemode:false,type:'refund.created',data:{object:{id:'re_fixture',charge:'ch_yhu',payment_intent:'pi_yhu',metadata:{}}}};
  const repo={findStripeReferralSource:async()=>null, reserveStripeReferralRevision(){throw Error('unexpected write');}};
  const params=[];
  const line={payment_intent:'pi_yhu',client_reference_id:'badge_attempt',livemode:false,
    metadata:{kind:'verified_badge',paymentLedgerId:'badge_attempt'}};
  const stripe={checkout:{sessions:{list:async p=>{params.push(p);return {has_more:false,data:[line]};}}}};
  await assert.rejects(reconcileStripeReferralAdjustment({stripe,event,repository:repo,live:false}),/not yet bound/);
  assert.deepEqual(params,[{payment_intent:'pi_yhu',limit:2}]);
  line.metadata={kind:'another_brand'};
  assert.equal(await reconcileStripeReferralAdjustment({stripe,event,repository:repo,live:false}),'unmatched');
  await assert.rejects(reconcileStripeReferralAdjustment({stripe,event,repository:repo,live:true}),/mode mismatch/);
});

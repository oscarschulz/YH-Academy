'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {calculateStripeReferralExposure: compute}=require('../backend/services/yhuStripeReferralExposure');
const base={capturedMinor:2812,grossCommissionMinor:791,refunds:[],disputes:[]};
const item=(id,amount,status)=>({id,amount,status});
test('partial refund reprices the original credit in cents; a duplicate does not double-count',()=>{
  const r=item('re_partial',1000,'succeeded');
  assert.deepEqual(compute({...base,refunds:[r,r]}),{earnedMinor:510,availableMinor:510,reversedMinor:281,heldMinor:0});
});
test('a full refund zeros the credit',()=>{
  assert.deepEqual(compute({...base,refunds:[item('re_full',2812,'succeeded')]}),{earnedMinor:0,availableMinor:0,reversedMinor:791,heldMinor:0});
});
test('a pending refund holds funds; failed or canceled refunds release the hold',()=>{
  assert.equal(compute({...base,refunds:[item('re_1',1000,'pending')]}).heldMinor,281);
  for(const state of ['failed','canceled']) assert.equal(compute({...base,refunds:[item('re_1',1000,state)]}).availableMinor,791);
});
test('an open dispute holds, a won dispute releases, and a lost dispute reverses',()=>{
  const result=status=>compute({...base,disputes:[item('dp_1',2812,status)]});
  assert.deepEqual(result('needs_response'),{earnedMinor:791,availableMinor:0,reversedMinor:0,heldMinor:791});
  assert.equal(result('won').availableMinor,791);
  assert.equal(result('lost').earnedMinor,0);
});
test('refund and dispute lists never reverse or hold more than the credited basis',()=>{
  const result=compute({...base,refunds:[item('re_part',1000,'succeeded')],disputes:[item('dp_lost',2812,'lost')]});
  assert.equal(result.reversedMinor,791);
  assert.equal(result.heldMinor,0);
});
test('ambiguous duplicates, unknown states, and invalid amounts fail closed',()=>{
  assert.throws(()=>compute({...base,refunds:[item('re_a',1,'pending'),item('re_a',1,'succeeded')]}),/Conflicting/);
  assert.throws(()=>compute({...base,disputes:[item('dp_x',1,'new_provider_state')]}),/Unsupported/);
  assert.throws(()=>compute({...base,refunds:[item('re_bad',9000,'succeeded')]}),/Invalid/);
  assert.throws(()=>compute({...base,refunds:undefined}),/complete/);
});



const {readStripeReferralChargeState: readState}=require('../backend/services/yhuStripeReferralExposure');
const chargeId='ch_testYHU', expected={intentId:'pi_testYHU',currency:'usd',capturedMinor:2812,live:false};
function stripeFixture(){
  const charge={id:chargeId,livemode:false,paid:true,captured:true,amount_captured:2812,payment_intent:expected.intentId,currency:'usd'};
  const re={id:'re_partial',amount:1000,status:'succeeded',charge:chargeId,currency:'usd'};
  const dp={id:'dp_fixture',amount:1812,status:'needs_response',charge:chargeId,currency:'usd'};
  const queries=[];
  const stripe={charges:{retrieve:async id=>{assert.equal(id,chargeId);return charge;}},
    refunds:{list:async q=>{queries.push(q);return q.starting_after?{data:[re],has_more:false}:{data:[re],has_more:true};}},
    disputes:{list:async q=>{assert.equal(q.charge,chargeId);return {data:[dp],has_more:false};}}};
  return {stripe,charge,re,dp,queries};
}
test('fresh Stripe charge state uses the bound intent, all pages and canonical amounts',async()=>{
  const f=stripeFixture();
  const summary=await readState({stripe:f.stripe,chargeId,expected});
  assert.deepEqual(f.queries,[{charge:chargeId,limit:100},{charge:chargeId,limit:100,starting_after:'re_partial'}]);
  assert.deepEqual(compute({...summary,grossCommissionMinor:791}),{earnedMinor:510,availableMinor:0,reversedMinor:281,heldMinor:510});
  f.dp.status='won';
  assert.equal(compute({...await readState({stripe:f.stripe,chargeId,expected}),grossCommissionMinor:791}).availableMinor,510);
});
test('never accepts adjustments tied to a different purchase or mode',async()=>{
  const f=stripeFixture();f.re.charge='ch_another';
  await assert.rejects(readState({stripe:f.stripe,chargeId,expected}),/does not belong/);
  f.charge.livemode=true;
  await assert.rejects(readState({stripe:f.stripe,chargeId,expected}),/does not match/);
});

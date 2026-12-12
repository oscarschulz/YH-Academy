'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const source=readFileSync(require.resolve('../backend/repositories/paymentLedgerSupabaseRepo'),'utf8');

function fixture(){
 const records=[{id:1,source_document_id:'Payment_One',source_document_path:'yhPaymentLedger/Payment_One',record_type:'payment',payer_uid:'buyer',
  currency:'USD',status:'checkout_started',updated_at:'2026-12-11T00:00:00Z',
  data:{id:'Payment_One',payerUid:'buyer',payerEmail:'buyer@example.invalid',sourceDivision:'federation',sourceFeature:'verified_badge',
    amount:28.12,currency:'USD',provider:'stripe',providerPaymentId:'cs_live_Proof',status:'checkout_started',metadata:{billingPlan:'one_time'}}}];
 const buyer={email:'buyer@example.invalid',data:{referredBy:{referrerUid:'referrer',code:'YH-DEMO'}}};
 const referrer={email:'referrer@example.invalid',account_status:'active',data:{fullName:'Referrer'}};
 const users={getByUid:async(id)=>({buyer,referrer}[id]||null)};
 const firestore={collection:()=>({where:()=>({limit:()=>({get:async()=>({size:0,docs:[]})})})})};
 const exposure=[];
 function query(table){
   let predicates=[],action=null,limit=Infinity;
   const run=()=>{let matches;
     if(action?.kind==='upsert'){
       const data=action.row; let existing=records.find(x=>x.source_document_path===data.source_document_path);
       if(existing&&action.once)return {data:[],error:null};
       if(existing)Object.assign(existing,data);else records.push(existing={id:records.length+1,...data});
       matches=[existing];
     }else{
       matches=(table==='yhu_stripe_referral_exposure'?exposure:records).filter(x=>predicates.every(fn=>fn(x))).slice(0,limit);
       if(action?.kind==='update')matches.forEach(x=>Object.assign(x,action.row));
     }
     return {data:structuredClone(matches),error:null};
   };
   return {select(){return this},eq(k,v){predicates.push(x=>x[k]===v);return this},
     or(expression){const id=expression.split(',')[0].split('.').at(-1);predicates.push(x=>x.provider_payment_id===id||x.data?.metadata?.stripePaymentIntentId===id);return this},
     gt(k,v){predicates.push(x=>x[k]>v);return this},in(k,v){predicates.push(x=>v.includes(x[k]));return this},
     limit(l){limit=l;return this},order(){return this},
     update(row){action={kind:'update',row};return this},upsert(row,opts){action={kind:'upsert',row,once:opts.ignoreDuplicates};return this},
     async maybeSingle(){const res=run();return {data:res.data[0]||null,error:null}},
     then(ok,err){return Promise.resolve(run()).then(ok,err)}
   };
 }
 const module={exports:{}};
 runInNewContext(source,{module,console,process:{env:{UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT:'2.81'}},require(id){
   if(id.includes('firebaseAdmin'))return {firestore};
   if(id.includes('supabaseAdmin'))return {yhuSupabaseAdmin:{from:table=>query(table)}};
   if(id.includes('yhuUsersSupabaseRepo'))return users;
   if(id === '../services/yhuReferralPolicy') return require('../backend/services/yhuReferralPolicy');
   if(id === '../services/yhuStripeBadgeRenewal') return require('../backend/services/yhuStripeBadgeRenewal');
   return require(id);
 }});
 const options={payment:structuredClone(records[0].data),proof:{sessionId:'cs_live_Proof',paymentIntentId:'pi_paid',paidAt:'2026-12-11T14:07:38Z'}};
 return {repo:module.exports,records,options,buyer,exposure};
}
test('verified checkout creates one 28.12% commission and replay does not duplicate it',async()=>{
 const f=fixture();
 await f.repo.recordVerifiedStripeBadgeCheckoutPayment(f.options);
 await f.repo.recordVerifiedStripeBadgeCheckoutPayment(f.options);
 const rows=await f.repo.listEarnedUniverseReferralCommissions('referrer');
 assert.equal(f.records.length,2);assert.equal(rows.length,1);assert.equal(rows[0].commissionAmount,7.91);
 assert.equal(rows[0].sourcePaymentId,'Payment_One');assert.equal(f.records[0].status,'paid');
 assert.equal((await f.repo.listEarnedUniverseReferralCommissions('unrelated')).length,0);
 f.records[0].status='refunded';
 assert.equal((await f.repo.listEarnedUniverseReferralCommissions('referrer')).length,0);
});
test('wrong proof reference cannot settle and self-referrals are never credited',async()=>{
 const f=fixture();
 await assert.rejects(f.repo.recordVerifiedStripeBadgeCheckoutPayment({...f.options,proof:{...f.options.proof,sessionId:'cs_live_wrong'}}),{statusCode:409});
 assert.equal(f.records[0].status,'checkout_started');
 f.buyer.data.referredBy.referrerUid='buyer';
 await f.repo.recordVerifiedStripeBadgeCheckoutPayment(f.options);
 assert.equal(f.records.length,1);
});


test('the Referrals activity mirrors net Stripe commission and excludes fully refunded purchases',async()=>{
 const f=fixture(); await f.repo.recordVerifiedStripeBadgeCheckoutPayment(f.options);
 f.exposure.push({payment_row_id:1,captured_minor:2812,earned_basis_minor:1812,available_basis_minor:0});
 const [row]=await f.repo.listEarnedUniverseReferralCommissions('referrer');
 assert.equal(row.commissionAmount,5.10);
 assert.equal(row.amount,5.10);
 assert.equal(row.heldAmount,5.10);
 f.exposure[0].earned_basis_minor=0;
 assert.deepEqual(Array.from(await f.repo.listEarnedUniverseReferralCommissions('referrer')),[]);
});
test('an already-paid matching checkout saves its verified intent without changing the original paid timestamp',async()=>{
 const f=fixture();
 const paid='2026-12-11T12:00:00.000Z';
 Object.assign(f.records[0],{status:'paid',paid_at_source:paid});
 Object.assign(f.records[0].data,{status:'paid',paidAt:paid});
 await f.repo.recordVerifiedStripeBadgeCheckoutPayment(f.options);
 assert.equal(f.records[0].paid_at_source,paid);
 assert.equal(f.records[0].data.metadata.stripePaymentIntentId,'pi_paid');
 await assert.rejects(f.repo.recordVerifiedStripeBadgeCheckoutPayment({...f.options,proof:{...f.options.proof,paymentIntentId:'pi_wrong'}}),{statusCode:409});
 });


test('two renewal invoices earn distinct credits; replay keeps the original sale and its charge intact',async()=>{
 const f=fixture();
 Object.assign(f.records[0],{status:'paid',provider:'stripe',amount:28.12,paid_at_source:'2026-11-01T00:00:00.000Z'});
 Object.assign(f.records[0].data,{status:'paid',paidAt:'2026-11-01T00:00:00.000Z',
   metadata:{billingPlan:'monthly',stripeSubscriptionId:'sub_YHU',stripePaymentIntentId:'pi_original'}});
 const parent=structuredClone(f.records[0].data);
 const proof={invoiceId:'in_One',paymentIntentId:'pi_one',chargeId:'ch_one',subscriptionId:'sub_YHU',currency:'USD',
   amountMinor:2812,paidAt:'2026-12-01T00:00:00.000Z'};
 await f.repo.recordVerifiedStripeBadgeRenewal({payment:parent,proof});
 await f.repo.recordVerifiedStripeBadgeRenewal({payment:parent,proof});
 await f.repo.recordVerifiedStripeBadgeRenewal({payment:parent,proof:{...proof,invoiceId:'in_Two',paymentIntentId:'pi_two',chargeId:'ch_two'}});
 await assert.rejects(f.repo.recordVerifiedStripeBadgeRenewal({payment:parent,proof:{...proof,paymentIntentId:'pi_wrong'}}),/different payment binding/);
 await assert.rejects(f.repo.recordVerifiedStripeBadgeRenewal({payment:parent,proof:{...proof,invoiceId:'in_Reused'}}),/belongs to a different sale/);
 await assert.rejects(f.repo.recordVerifiedStripeBadgeRenewal({payment:parent,proof:{...proof,invoiceId:'in_Initial',paymentIntentId:'pi_original'}}),/belongs to a different sale/);
 assert.equal(f.records.filter(r=>r.record_type==='universe_referral_commission').length,2);
 assert.equal(f.records[0].data.metadata.stripePaymentIntentId,'pi_original');
 assert.equal(f.records[0].data.paidAt,parent.paidAt);
 const rows=await f.repo.listEarnedUniverseReferralCommissions('referrer');
 assert.equal(rows.length,2);
 assert.equal(rows.reduce((a,r)=>a+r.commissionAmount,0),15.82);
 assert.equal(new Set(rows.map(r=>r.referredUid)).size,1);
 const firstRenewal=f.records.find(r=>r.source_document_id==='stripe_badge_renewal_in_One');
 f.exposure.push({payment_row_id:firstRenewal.id,captured_minor:2812,earned_basis_minor:0,available_basis_minor:0});
 const afterRefund=await f.repo.listEarnedUniverseReferralCommissions('referrer');
 assert.equal(afterRefund.length,1);assert.equal(afterRefund[0].commissionAmount,7.91);
 assert.equal(afterRefund[0].sourcePaymentId,'stripe_badge_renewal_in_Two');
});

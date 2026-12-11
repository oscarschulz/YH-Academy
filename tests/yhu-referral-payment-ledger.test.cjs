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
 function query(){
   let predicates=[],action=null,limit=Infinity;
   const run=()=>{let matches;
     if(action?.kind==='upsert'){
       const data=action.row; let existing=records.find(x=>x.source_document_path===data.source_document_path);
       if(existing&&action.once)return {data:[],error:null};
       if(existing)Object.assign(existing,data);else records.push(existing={id:records.length+1,...data});
       matches=[existing];
     }else{
       matches=records.filter(x=>predicates.every(fn=>fn(x))).slice(0,limit);
       if(action?.kind==='update')matches.forEach(x=>Object.assign(x,action.row));
     }
     return {data:structuredClone(matches),error:null};
   };
   return {select(){return this},eq(k,v){predicates.push(x=>x[k]===v);return this},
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
   if(id.includes('supabaseAdmin'))return {yhuSupabaseAdmin:{from:()=>query()}};
   if(id.includes('yhuUsersSupabaseRepo'))return users;
   if(id === '../services/yhuReferralPolicy') return require('../backend/services/yhuReferralPolicy');
   return require(id);
 }});
 const options={payment:structuredClone(records[0].data),proof:{sessionId:'cs_live_Proof',paymentIntentId:'pi_paid',paidAt:'2026-12-11T14:07:38Z'}};
 return {repo:module.exports,records,options,buyer};
}
test('verified checkout creates one 2.81% commission and replay does not duplicate it',async()=>{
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

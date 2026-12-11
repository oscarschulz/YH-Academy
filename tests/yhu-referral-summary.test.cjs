'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {buildYhuReferralSummary} = require('../backend/services/yhuReferralSummary');
const row=(referredUid,sourcePaymentId,commissionAmount,currency='USD')=>({referredUid,sourcePaymentId,commissionAmount,currency,sourceDivision:'federation',sourceFeature:'verified_badge',earnedAt:'2026-12-11T14:07:38.000Z'});
const run=(registered,attributed,earned)=>buildYhuReferralSummary({registered,attributed,earned,commissionRatePercent:2.81});

test('merges captured signups and one paying member across separate verified purchases, without duplicates',()=>{
 const x=run([{referredUid:'A',referredName:'Buyer'},{referredUid:'B'}],[{referredUid:'A',status:'pending',commissionCount:99}],
  [row('A','paid-1',0.79),row('A','paid-2',0.08),row('A','paid-1',0.79)]);
 assert.equal(x.stats.total,2);assert.equal(x.stats.payingReferrals,1);assert.equal(x.stats.pending,1);
 assert.equal(x.stats.commissionedPayments,2);assert.equal(x.stats.totalEarned,0.87);
 assert.equal(x.referrals.find(v=>v.referredUid==='A').commissionCount,2);
 assert.equal(x.referrals.find(v=>v.referredUid==='B').status,'pending');
});
test('includes an earned buyer without legacy ledger and does not add different currencies together',()=>{
 const x=run([],[],[row('A','1',0.79),row('B','2',3.14,'EUR')]);
 assert.equal(x.stats.payingReferrals,2);assert.equal(x.stats.totalEarned,0.79);
 assert.deepEqual(x.stats.earnedByCurrency,[{currency:'EUR',amount:3.14},{currency:'USD',amount:0.79}]);
});
test('counts all canonical payments even when recent UI caps items to 25',()=>{
 const x=run([],[],Array.from({length:50},(_,i)=>row('user'+i,'payment'+i,0.08)));
 assert.equal(x.referrals.length,25);assert.equal(x.stats.payingReferrals,50);assert.equal(x.stats.totalEarned,4);
});
test('a paid purchase with a commission rounding to zero is still a paying referral',()=>{
 const x=run([],[],[row('A','1',0)]);assert.equal(x.stats.payingReferrals,1);assert.equal(x.stats.totalEarned,0);
});

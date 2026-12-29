const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { hasApprovedBadgeDivision, getVerifiedOneTimeReceipt } = require('../backend/services/yhuBadgeEligibility');
const { isEntitlementActive } = require('../backend/services/yhuSubscriptionAccess');
const now = Date.parse('2026-12-21T00:00:00Z');
const sku = 'com.younghustlersuniverse.yhf.30day';
const config = {products:{[sku]:'one_time',monthly:'monthly'}};
const receipt = {id:'receipt-test',store:'app_store',purchase_date:'2026-12-20T00:00:00Z'};
const check = (x, product=sku) => getVerifiedOneTimeReceipt({non_subscriptions:{[sku]:[x]}}, product, config, now);
test('approved access is independent by division',()=>{
  const row={data:{academyMembershipStatus:'approved',federationApplication:{status:'pending'}}};
  assert.equal(hasApprovedBadgeDivision(row,'academy'),true);
  assert.equal(hasApprovedBadgeDivision(row,'federation'),false);
  assert.equal(hasApprovedBadgeDivision(null,'academy'),false);
  assert.equal(hasApprovedBadgeDivision({data:{hasAcademyAccess:true, academyMembershipStatus:'rejected'}},'academy'),false);
  assert.equal(hasApprovedBadgeDivision({data:{hasFederationAccess:true}},'federation'),true);
  assert.equal(hasApprovedBadgeDivision({data:{hasFederationAccess:true},is_deleted:true},'federation'),false);
});
test('one time Apple receipt has fixed expiry from original purchase, not restore',()=>{
  assert.equal(check(receipt).expires_date,'2027-01-19T00:00:00.000Z');
  assert.equal(check({...receipt,expires_date:'2026-12-22T00:00:00Z'}).expires_date,'2026-12-22T00:00:00.000Z');
});
test('expired, refunded, future, wrong store, wrong sku, and missing id cannot activate',()=>{
  for(const r of [{...receipt,purchase_date:'2026-11-01T00:00:00Z'},{...receipt,refunded_at:'2026-12-20'},{...receipt,purchase_date:'2026-12-22'},{...receipt,store:'play_store'},{...receipt,id:''},{...receipt,expires_date:'2026-12-20'}]) assert.equal(check(r),null);
  assert.equal(check(receipt,'monthly'),null);
  assert.equal(check(receipt,'unknown'),null);
});
test('verified paid receipt pending approval cannot activate an entitlement',()=>{
  assert.equal(isEntitlementActive({active:false,status:'pending_membership_approval',paymentStatus:'paid',subscriptionStatus:'active'},now),false);
});
test('all purchasing routes preflight on server and both StoreKit locations guard before purchase',()=>{
  const controller=fs.readFileSync('controllers/paymentControllers.js','utf8');
  const start=controller.indexOf('async function createOrRefreshVerifiedBadgePayment(');
  const guard=controller.indexOf('if (!await readBadgeEligibility',start);
  assert.ok(guard>start && guard<controller.indexOf('paymentLedgerRepo.upsertPaymentRecord',start));
  for(const file of ['frontend/src/features/settings/settingsRevenueCat.js','frontend/src/features/federation/FederationBadgePaymentCard.jsx']){
    const source=fs.readFileSync(file,'utf8');
    assert.ok(source.lastIndexOf('await recoverVerifiedBadgeBeforePurchase')<source.lastIndexOf('purchasePackage('));
    assert.ok(source.includes('await recoverVerifiedBadgeBeforePurchase'));
  }
});

test('one-time subscription receipt with missing expiry uses original verified purchase',()=>{
  const result=getVerifiedOneTimeReceipt({subscriptions:{[sku]:receipt}},sku,config,now);
  assert.equal(result.expires_date,'2027-01-19T00:00:00.000Z');
});
test('native preflight never opens StoreKit if membership is denied, receipt exists, or verification fails',async()=>{
  const vm = require('node:vm');
  const source = fs.readFileSync('frontend/src/features/settings/settingsRevenueCat.js','utf8')
    .replace(/^import[^\r\n]*\r?\n/,'').replace(/export /g,'');
  async function run(eligibility, sync) {
    let purchases=0;
    let calls=0;
    const runtime={getOfferings:async()=>({all:{yhf_offering:{monthly:{identifier:'monthly'}}}}),
      purchasePackage:async()=>{purchases++}};
    const ctx={window:{YHNativeRuntime:{revenueCat:runtime}},apiFetch:async url=>{
      if(url.endsWith('/eligibility'))return eligibility;
      calls++;
      if(calls===1 && sync instanceof Error)throw sync;
      return sync instanceof Error ? {success:true,badge:{active:true}} : sync;
    }};
    vm.createContext(ctx);
    vm.runInContext(source+'\nthis.purchase = academyYhaPurchaseWithRevenueCat;',ctx);
    try{await ctx.purchase('monthly','federation')}catch{}
    return purchases;
  }
  const eligible={eligible:true};
  assert.equal(await run({eligible:false,message:'Approval required'},{}),0);
  assert.equal(await run(eligible,{success:true,badge:{active:true}}),0);
  assert.equal(await run(eligible,{success:true,badge:{active:false},pendingMembershipApproval:true}),0);
  assert.equal(await run(eligible,Object.assign(new Error('Unavailable'),{status:503})),0);
  assert.equal(await run(eligible,Object.assign(new Error('Receipt unverified'),{status:409,code:'revenuecat_receipt_unverified'})),0);
  assert.equal(await run(eligible,Object.assign(new Error('No active purchase'),{status:409,code:'revenuecat_entitlement_inactive'})),1);
});

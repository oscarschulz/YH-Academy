'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {inspect,decide}=require('../backend/services/yhuGooglePlayProductionReceipt');
const now=Date.parse('2026-12-30T04:00:00Z'),userId='qa-owner',sku='com.younghustlersuniverse.yha.monthly';
const dates={purchase_date:'2026-12-29T04:00:00Z',expires_date:'2027-01-29T04:00:00Z'};
function fixture(extra={},division='academy',plan='monthly'){
 const prefix=division==='academy'?'yha':'yhf',key=`com.younghustlersuniverse.${prefix}.${plan}`;
 const row={store:'play_store',is_sandbox:false,store_transaction_id:'GPA.1234-5678-9012-34567',...dates,product_plan_identifier:'monthly',...extra};
 return {original_app_user_id:userId,subscriptions:plan==='monthly'?{[key]:row}:{},non_subscriptions:plan==='lifetime'?{[key]:[row]}:{},entitlements:{[prefix+'_access']:{product_identifier:key}}};
}
function inspectFixture(extra={},division='academy',plan='monthly'){return inspect({subscriber:fixture(extra,division,plan),userId,division,now});}
function decideFixture(inspection,opts={}){return decide({inspection,userId,eligible:true,claim:{checked:true,receiptHash:inspection.proof?.receiptHash,isSandbox:false,ownerId:null},now,...opts});}
for(const division of ['academy','federation'])for(const plan of ['monthly','lifetime'])test(`${division} ${plan} production receipt`,()=>{const i=inspectFixture({},division,plan);assert.equal(i.state,'active');assert.equal(i.proof.billingPlan,plan);assert.equal(decideFixture(i).action,'atomic_claim_and_sync');});
for(const [name,extra] of Object.entries({sandbox:{is_sandbox:true},'unknown environment':{is_sandbox:undefined},'invalid transaction':{store_transaction_id:'fake'},'wrong base plan':{product_plan_identifier:'annual'},pending:{is_pending:true},'invalid expiry':{expires_date:'invalid'},'future purchase':{purchase_date:'2027-01-01T00:00:00Z'}}))test(name,()=>assert.equal(inspectFixture(extra).state,'unverified'));
test('wrong owner',()=>assert.equal(inspect({subscriber:fixture(),userId:'different',division:'academy',now}).state,'unverified'));
test('wrong division',()=>assert.equal(inspect({subscriber:fixture(),userId,division:'federation',now}).state,'absent'));
test('renewal uses original chain',()=>{const a=inspectFixture(),b=inspectFixture({store_transaction_id:'GPA.1234-5678-9012-34567..999'});assert.equal(a.proof.receiptHash,b.proof.receiptHash);});
test('cancellation preserves remaining paid period',()=>{const i=inspectFixture({unsubscribe_detected_at:'2026-12-29T13:00:00Z'});assert.equal(i.state,'active');assert.equal(i.proof.cancelAtPeriodEnd,true);});
test('grace period preserves access',()=>assert.equal(inspectFixture({expires_date:'2026-12-29T11:00:00Z',grace_period_expires_date:'2027-01-01T00:00:00Z'}).state,'active'));
test('unapproved member cannot grant',()=>assert.equal(decideFixture(inspectFixture(),{eligible:false}).action,'no_write'));
test('existing Apple/Stripe/manual active access preserved',()=>{for(const provider of ['apple','stripe','manual','oxapay'])assert.equal(decideFixture(inspectFixture(),{currentBadge:{active:true,status:'active',provider}}).action,'no_write');});
test('duplicate receipt on other account rejected',()=>{const i=inspectFixture();assert.equal(decideFixture(i,{claim:{checked:true,receiptHash:i.proof.receiptHash,isSandbox:false,ownerId:'different'}}).code,'owner_mismatch');});
test('missing ownership lookup fails closed',()=>assert.equal(decideFixture(inspectFixture(),{claim:null}).action,'no_write'));
for(const [name,extra] of Object.entries({expired:{expires_date:'2026-12-29T11:00:00Z'},refunded:{refunded_at:'2026-12-30T01:00:00Z'},revoked:{revoked_at:'2026-12-30T01:00:00Z'}}))test(name+' only removes matching Google badge',()=>{const i=inspectFixture(extra);assert.equal(i.state,name);assert.equal(decideFixture(i).action,'no_write');const claim={checked:true,receiptHash:i.proof.receiptHash,isSandbox:false,ownerId:userId};const currentBadge={provider:'google_play',receiptHash:i.proof.receiptHash,active:true,version:2};const d=decideFixture(i,{claim,currentBadge});assert.equal(d.badge.active,false);assert.equal(d.expectedVersion,2);assert.equal(decideFixture(i,{claim,currentBadge:{...currentBadge,provider:'apple'}}).action,'no_write');});
test('stale active snapshot cannot shorten newer expiry',()=>{const i=inspectFixture();assert.equal(decideFixture(i,{currentBadge:{provider:'google_play',receiptHash:i.proof.receiptHash,active:true,expiresAt:'2027-03-01T00:00:00Z'}}).code,'stale_active_snapshot');});
test('same paid order extension retains ownership and transaction, then renewal changes only transaction identity',()=>{
 const first=inspectFixture();
 const claim={checked:true,receiptHash:first.proof.receiptHash,isSandbox:false,ownerId:userId};
 const original={...first.proof,active:true,status:'active'};
 const extended=inspectFixture({expires_date:'2027-01-30T04:00:00Z'});
 assert.equal(extended.state,'active');
 assert.equal(extended.proof.receiptHash,first.proof.receiptHash);
 assert.equal(extended.proof.providerPaymentId,first.proof.providerPaymentId);
 const extension=decideFixture(extended,{claim,currentBadge:original});
 assert.equal(extension.action,'atomic_sync');
 assert.equal(extension.badge.expiresAt,'2027-01-30T04:00:00.000Z');
 const renewed=inspectFixture({store_transaction_id:'GPA.1234-5678-9012-34567..0',expires_date:'2027-02-28T04:00:00Z'});
 const renewal=decideFixture(renewed,{claim,currentBadge:extension.badge});
 assert.equal(renewal.action,'atomic_sync');
 assert.equal(renewal.badge.receiptHash,first.proof.receiptHash);
 assert.notEqual(renewal.badge.providerPaymentId,first.proof.providerPaymentId);
 assert.equal(decideFixture(extended,{claim,currentBadge:renewal.badge}).code,'stale_active_snapshot');
});
test('missing entitlement snapshot does not create a new grant',()=>{
 const subscriber=fixture();subscriber.entitlements={};
 const i=inspect({subscriber,userId,division:'academy',now});
 assert.equal(i.state,'unverified');
 assert.equal(decideFixture(i).action,'no_write');
});
test('cancelled before expiry stays active but verified expiry removes matching access',()=>{
 const cancelled=inspectFixture({unsubscribe_detected_at:'2026-12-29T13:00:00Z'});
 const claim={checked:true,receiptHash:cancelled.proof.receiptHash,isSandbox:false,ownerId:userId};
 const active=decideFixture(cancelled,{claim});
 assert.equal(active.badge.active,true);
 const expired=inspect({subscriber:fixture({unsubscribe_detected_at:'2026-12-29T13:00:00Z'}),userId,division:'academy',now:Date.parse('2027-01-30T00:00:00Z')});
 assert.equal(expired.state,'expired');
 assert.equal(decideFixture(expired,{claim,currentBadge:active.badge}).badge.active,false);
});

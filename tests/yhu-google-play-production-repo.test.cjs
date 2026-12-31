'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createGooglePlayProductionRepo}=require('../backend/repositories/yhuGooglePlayProductionRepo');
const {createOrderReader}=require('../backend/services/yhuGooglePlayOrderProof');
const input={userId:'fixture',division:'academy',proof:{provider:'google_play',providerPaymentId:'GPA.1234-5678-9012-34567',isSandbox:false},state:'active',observedAt:'2026-12-30T00:00:00Z',expectedUpdatedAt:null};
function fixture(readOrder){const calls=[];const repo=createGooglePlayProductionRepo({readOrder,client:{rpc:async(name,args)=>{calls.push({name,args});return {data:name.endsWith('_ready')?true:{ok:true,badge:{}}}}},users:{},badges:{}});return {repo,calls};}
test('no credential reader, readiness fails closed without RPC',async()=>{const {repo,calls}=fixture();assert.equal(await repo.ready(),false);assert.deepEqual(calls,[]);});
test('unverified order never calls atomic write',async()=>{const {repo,calls}=fixture(async()=>({ok:false}));assert.equal((await repo.atomicApply(input)).ok,false);assert.deepEqual(calls,[]);});
test('exact verified order enters one atomic badge and ledger RPC, never old badge-only RPC',async()=>{const order={ok:true,orderId:input.proof.providerPaymentId,paymentStatus:'paid'};const {repo,calls}=fixture(async proof=>{assert.deepEqual(proof,input.proof);return order});assert.equal((await repo.atomicApply(input)).ok,true);assert.equal(calls.length,1);assert.equal(calls[0].name,'yhu_apply_google_play_badge_and_order');assert.deepEqual(calls[0].args.p_order,order);});
test('wrong or absent service account not accepted',()=>{assert.equal(createOrderReader({}),undefined);assert.equal(createOrderReader({YHU_GOOGLE_PLAY_ORDER_SERVICE_ACCOUNT_JSON:'{"type":"service_account","project_id":"other"}'}),undefined);});

test('complete Google refund cannot grant active entitlement',async()=>{const {repo,calls}=fixture(async()=>({ok:true,paymentStatus:'refunded'}));assert.equal((await repo.atomicApply(input)).code,'google_play_order_state_mismatch');assert.deepEqual(calls,[]);});

test('historical order calls ledger-only RPC, never badge writer',async()=>{const {repo,calls}=fixture(async()=>({ok:true,paymentStatus:'refunded'}));assert.equal((await repo.applyHistoricalOrder(input)).ok,true);assert.equal(calls.length,1);assert.equal(calls[0].name,'yhu_reconcile_google_play_historical_order');});

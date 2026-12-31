'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHistoricalAuditHandler}=require('../backend/services/yhuGooglePlayHistoricalAudit');
const env={CRON_SECRET:'fixture-012345678901234567890123456789',YHU_GOOGLE_PLAY_PRODUCTION_ENABLED:'true',YHU_GOOGLE_PLAY_PRODUCTION_LEDGER_READY:'true',YHU_GOOGLE_PLAY_PRODUCTION_RTDN_READY:'true',YHU_DEPLOYMENT_STAGE:'production',VERCEL_ENV:'production',YHU_GOOGLE_PLAY_PRODUCTION_DATABASE_URL:'https://mxswibewphdpceelrweq.supabase.co',YHU_SUPABASE_URL:'https://mxswibewphdpceelrweq.supabase.co',REVENUECAT_SECRET_API_KEY:'fixture-server',YHU_REVENUECAT_WEBHOOK_SECRET:'fixture-secret-000000000000000000000000'};
const row={user_id:'fixture-owner',division:'academy',transaction_id:'GPA.1234-5678-9012-34567..0',product_identifier:'com.younghustlersuniverse.yha.monthly'};
async function run({settings=env,auth='Bearer '+env.CRON_SECRET,rows=[row],ok=true}={}){
 const calls=[],r={};
 const res={set:(k,v)=>{r[k]=v;return res},status:v=>{r.status=v;return res},json:v=>{r.body=v;return res}};
 const client={rpc:async(name,args)=>{calls.push([name,args]);return {data:rows}},from:name=>({update:update=>({eq:async(k,v)=>{calls.push([name,k,v]);return {error:null}}})})};
 const service={reconcileHistorical:async input=>{calls.push(input);return ok;}};
 await createHistoricalAuditHandler({env:settings,client,service})({headers:{authorization:auth}},res);
 return {calls,r};
}
test('unauthenticated scheduled request does not access database',async()=>{const {calls,r}=await run({auth:'Bearer wrong'});assert.equal(r.status,401);assert.deepEqual(calls,[]);});
test('production disabled: authenticated scheduler is harmless',async()=>{const {calls,r}=await run({settings:{...env,YHU_GOOGLE_PLAY_PRODUCTION_ENABLED:'false'}});assert.deepEqual(calls,[]);assert.equal(r.body.disabled,true);});
test('bounded historical-only reconciliation and success recorded',async()=>{const {calls,r}=await run();assert.deepEqual(calls[0],['yhu_claim_google_play_historical_audit_batch',{p_limit:12}]);assert.deepEqual(calls[1],{userId:row.user_id,division:row.division,transactionId:row.transaction_id,productIdentifier:row.product_identifier});assert.deepEqual(calls[2],['yhu_google_play_historical_audit_checks','order_id',row.transaction_id]);assert.deepEqual(r.body,{success:true,checked:1,failed:0});});
test('provider failure is not a successful reconciliation',async()=>{const {calls,r}=await run({ok:false});assert.equal(r.status,503);assert.equal(r.body.failed,1);assert.equal(calls.length,2);});
test('malformed or oversized candidates fail closed',async()=>{const {calls,r}=await run({rows:Array(13).fill(row)});assert.equal(r.status,503);assert.equal(calls.length,1);});

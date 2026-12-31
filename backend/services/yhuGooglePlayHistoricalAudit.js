'use strict';
// Fallback for refund-only changes to closed periods that do not emit RTDN.
// Never writes badges; only verified older orders are passed to the ledger RPC.
const {timingSafeEqual}=require('node:crypto');
const {googlePlayProductionReady}=require('./yhuGooglePlayProductionService');
function authorized(header,secret){
 if(typeof header!=='string'||typeof secret!=='string'||secret.length<32)return false;
 const a=Buffer.from(header),b=Buffer.from('Bearer '+secret);
 return a.length===b.length&&timingSafeEqual(a,b);
}
function createHistoricalAuditHandler({env=process.env,client,service}){
 return async function historicalAudit(req,res){
  res.set('Cache-Control','no-store');
  if(!authorized(req.headers?.authorization,env.CRON_SECRET))return res.status(401).json({success:false});
  if(!googlePlayProductionReady(env))return res.status(200).json({success:true,disabled:true});
  try {
   const {data,error}=await client.rpc('yhu_claim_google_play_historical_audit_batch',{p_limit:12});
   if(error||!Array.isArray(data)||data.length>12)return res.status(503).json({success:false});
   let checked=0,failed=0;
   // Bounded groups of three; each existing ledger record is independently re-proven.
   for(let i=0;i<data.length;i+=3){
    await Promise.all(data.slice(i,i+3).map(async row=>{
     try{
      const ok=await service.reconcileHistorical({userId:row.user_id,division:row.division,transactionId:row.transaction_id,productIdentifier:row.product_identifier});
      if(!ok){failed++;return;}
      const {error}=await client.from('yhu_google_play_historical_audit_checks').update({last_success_at:new Date().toISOString()}).eq('order_id',row.transaction_id);
      if(error)failed++;else checked++;
     }catch{failed++;}
    }));
   }
   return res.status(failed?503:200).json({success:failed===0,checked,failed});
  }catch{return res.status(503).json({success:false});}
 };
}
module.exports={createHistoricalAuditHandler};

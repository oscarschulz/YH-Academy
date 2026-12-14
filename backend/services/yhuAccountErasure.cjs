'use strict';
// Operator-injected adapters only. Returning "deleted" requires all four verified UID-only cleanup steps.
function createYhuAccountErasure({accounts,cleanup,clearAuthCookie,onRevoked=()=>{},runPending=(_uid,run)=>run()}={}){
 const steps=['profile','academyRecords','mirror','identity'];
 if(typeof accounts?.beginAccountErasure!=='function'||typeof accounts?.finishAccountErasure!=='function'||
    typeof accounts?.pendingAccountErasures!=='function'||typeof clearAuthCookie!=='function'||
    steps.some(name=>typeof cleanup?.[name]!=='function'))throw Error('Account erasure not configured');
 const inflight=new Map();
 const uidOK=uid=>typeof uid==='string'&&/^yhus-[a-z0-9-]{3,80}$/.test(uid);
 async function finish(uid){
  if(!uidOK(uid))throw Error('Account erasure not configured');
  if(inflight.has(uid))return inflight.get(uid);
  const work=(async()=>{
   for(const name of steps){
    if(await cleanup[name]({uid})!==true)throw Error('Account erasure cleanup unconfirmed');
   }
   await accounts.finishAccountErasure(uid);
  })();
  inflight.set(uid,work);
  try{await work;}finally{inflight.delete(uid);}
 }
 async function drain(){
  const pending=await accounts.pendingAccountErasures();
  let completed=0,failed=0;
  for(const uid of pending){
   try{await runPending(uid,()=>finish(uid));completed++;}catch{failed++;}
  }
  return {completed,failed};
 }
 async function handle(req,res){
  const uid=req.user?.id;
  if(!uidOK(uid))return res.status(401).json({success:false});
  if(req.body?.confirmation!=='DELETE')return res.status(400).json({success:false,code:'DELETE_CONFIRMATION_REQUIRED'});
  let queued;
  try{
   queued=await accounts.beginAccountErasure(uid);
   if(queued?.queued!==true)return res.status(409).json({success:false,code:'account_erasure_unconfirmed'});
   clearAuthCookie(res);
   onRevoked(uid);
   await finish(uid);
   return res.json({success:true,deleted:true,accountDeleted:true});
  }catch{
   return res.status(503).json({success:false,retryable:true,code:queued?.queued?'account_erasure_pending':'account_erasure_unavailable',
    message:queued?.queued?'Sign-in has been disabled. Account cleanup has not finished.':'Account deletion could not be confirmed.'});
  }
 }
 return Object.freeze({handle,drain});
}
function routeYhuAccountErasure(legacy){
 if(typeof legacy!=='function')throw Error('Legacy erasure handler required');
 return (req,res,next)=>{
  const id=req.user?.id;
  if(typeof id!=='string'||!id.startsWith('yhus-'))return legacy(req,res,next);
  const handler=req.app?.locals?.yhuAccountErasure?.handle;
  if(typeof handler!=='function')return res.status(503).json({success:false,retryable:true,code:'account_erasure_unavailable'});
  return handler(req,res);
 };
}
module.exports={createYhuAccountErasure,routeYhuAccountErasure};

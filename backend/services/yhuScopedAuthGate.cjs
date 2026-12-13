'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const {createYhuNewOnlyBoundary}=require('./yhuNewOnlyBoundary.cjs');
const authority=new AsyncLocalStorage();
const requestIdentity=Symbol('YHU verified session identity');
function currentScopedFirestore(legacyFirestore){
 return new Proxy(legacyFirestore,{
  get(target,key){
   const selected=authority.getStore()||target;
   const v=Reflect.get(selected,key,selected);
   return typeof v==='function'?v.bind(selected):v;
  }
 });
}
function primaryFirestore({accounts,referrals}){
 if(typeof accounts?.runTransaction!=='function'||!accounts?.users||typeof referrals?.doc!=='function')
  throw Error('A complete Supabase credential and referral adapter is required');
 return Object.freeze({
  collection(name){
    if(name==='users')return accounts.users;
    if(name==='universeReferralLedger')return referrals;
    // Never fall back to Firebase for an unsupported operation on the new store.
    throw Object.assign(Error('Supabase operation not implemented'),{code:'YHU_AUTH_STORE_UNAVAILABLE'});
  },
  runTransaction:fn=>accounts.runTransaction(fn)
 });
}
function createYhuNewAuthGate({handlers,primary,registry,readControl,allowPilotSignup,hasEverEnrolled=true}){
 if(!handlers||typeof primary?.collection!=='function'||typeof primary?.runTransaction!=='function')
  throw Error('Scoped auth handler is not configured');
 const invoke=(provider)=>({
  async call(action,body,opts){
   const h=handlers[action];if(typeof h!=='function')throw Error('Missing auth action');
   const old=opts.req.body;
   try {
    opts.req.body=body;
    return await authority.run(provider,()=>h(opts.req,opts.res));
   } finally {opts.req.body=old;}
  },
  authorized(){throw Error('Use existing authenticated middleware for sessions');}
 });
 const boundary=createYhuNewOnlyBoundary({legacy:invoke(null),primary:invoke(primary),registry,readControl,allowPilotSignup,hasEverEnrolled,
  verifiedUid:internal=>internal?.[requestIdentity]||null});
 return async function dispatch(action,req,res){
    const verified=req.user?.id||req.user?.uid;
    const internal=verified?{[requestIdentity]:verified}:null;
    // Take verified UID only from the preceding existing platform middleware.
    const result=await boundary.dispatch(action,req.body,{req,res,token:internal});
    if(!res.headersSent&&result?.statusCode){
      if(result.statusCode===200&&action==='checkRegistrationUsername')res.set('Cache-Control','no-store');
      return res.status(result.statusCode).json(result.body);
    }
    return result;
 };
}
function routeWithYhuNewAuth(action,original){
 if(typeof original!=='function')throw Error('Missing legacy handler');
 return (req,res,next)=>{
  // Off by default: without explicitly installed gate, preserve original app.
  const gate=req.app?.locals?.yhuNewAuthGate;
  return typeof gate==='function'?gate(action,req,res):original(req,res,next);
 };
}
module.exports={currentScopedFirestore,primaryFirestore,createYhuNewAuthGate,routeWithYhuNewAuth};

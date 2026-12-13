'use strict';
// New-only auth routing contract. DI construction; inert until a verified backend
// driver, credential store, exact cohort and cutover controls are provided.
const clean=v=>typeof v==='string'&&v.length<=254?v.trim().toLowerCase():'';
const username=v=>clean(v).replace(/[^a-z0-9]+/g,'');
const readAction=new Set(['verifyOTP','resendOTP','loginUser','forgotPassword','verifyForgotOTP','resetPassword','changePassword','checkRegistrationUsername']);
function createYhuNewOnlyBoundary({legacy,primary,registry,readControl,verifiedUid,allowPilotSignup=()=>false,hasEverEnrolled=true}={}){
 for(const s of [legacy,primary])if(typeof s?.call!=='function'||typeof s?.authorized!=='function')throw Error('Both distinct auth backends are required');
 if(legacy===primary||typeof registry?.byAlias!=='function'||typeof registry?.byUid!=='function'||typeof readControl!=='function'||typeof verifiedUid!=='function')
  throw Error('Auth authority dependencies missing');
 const deny=(statusCode,field)=>({statusCode,body:{success:false,...(field?{field}:{}),...(statusCode===503?{retryable:true,code:'yhu_auth_temporarily_unavailable'}:{})}});
 const service=owner=>owner==='supabase'?primary:owner==='firebase'?legacy:null;
 function owner(value){if(value===null||value==='supabase'||value==='firebase')return value;throw Error('Registry ownership invalid');}
 async function dispatch(action,body={},opts={}){
  if(action!=='registerUser'&&!readAction.has(action))return deny(400);
  let control;
  try{
   control=await readControl();
   if(!['legacy','pilot','public','paused'].includes(control?.enrollment))return deny(503);
   // The pre-release switch is the only case in which the old path can ignore
   // registry. After any new account exists it can be paused, not removed.
   if(control.enrollment==='legacy'&&hasEverEnrolled===false&&control.everEnrolled===false){
     return await legacy.call(action,body,opts);
   }
   if(action==='registerUser'){
     const email=clean(body.email), n=username(body.username);
     if(!email||!n)return deny(400);
     const emailOwner=owner(await registry.byAlias('email',email));
     const nameOwner=owner(await registry.byAlias('username',n));
     if(emailOwner==='firebase')return deny(409,'email');
     if(nameOwner==='firebase')return deny(409,'username');
     // A retry for an existing pending Supabase registration stays on the same path.
     // The controller remains responsible for returning conflict on an active user.
     if(emailOwner==='supabase'){
       if(control.enrollment==='paused'||control.enrollment==='legacy')return deny(503);
       if(control.enrollment==='pilot'&&!allowPilotSignup({email,username:n}))return deny(503);
       return await primary.call(action,body,opts);
     }
     if(nameOwner==='supabase')return deny(409,'username');
     if(control.reconciled!==true||control.legacyWritesFenced!==true||
       (control.enrollment!=='public'&&(control.enrollment!=='pilot'||!allowPilotSignup({email,username:n}))))return deny(503);
     // DB transaction does the final reservation + credential insertion.
     return await primary.call(action,body,opts);
   }
   if(action==='checkRegistrationUsername'){
     const n=username(body.username);if(!n)return deny(400);
     if(control.reconciled!==true)return deny(503);
     return {statusCode:200,body:{success:true,available:owner(await registry.byAlias('username',n))===null}};
   }
   if(action==='changePassword'){
     const uid=verifiedUid(opts.token); if(!uid)return deny(401);
     const s=service(owner(await registry.byUid(uid)));return s?await s.call(action,body,opts):deny(401);
   }
   let alias=clean(action==='loginUser'?(body.identifier||body.email||body.username):body.email);
   if(!alias)return deny(400);
   const kind=alias.includes('@')?'email':'username';
   if(kind==='username')alias=username(alias);
   const s=service(owner(await registry.byAlias(kind,alias)));
   // Never guess or cross-fall back after a failed password/OTP/lookup.
   if(!s)return action==='forgotPassword'?{statusCode:200,body:{success:true}}:deny(400);
   return await s.call(action,action==='loginUser'&&s===primary?{...body,identifier:alias}:body,opts);
  }catch{return deny(503);}
 }
 async function authorized(token,opts={}){
  try{
   const uid=verifiedUid(token);if(!uid)return {passed:false,status:401};
   const c=await readControl();
   if(c?.enrollment==='legacy'&&hasEverEnrolled===false&&c.everEnrolled===false)return await legacy.authorized(token,opts);
   const s=service(owner(await registry.byUid(uid)));
   return s?await s.authorized(token,opts):{passed:false,status:401};
  }catch{return {passed:false,status:503};}
 }
 return Object.freeze({dispatch,authorized});
}
module.exports={createYhuNewOnlyBoundary};

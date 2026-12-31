'use strict';
// Temporary private release-candidate QA on the existing production endpoint.
// The Android binary uses the production transport. The *payment* is sandbox only.
// No receipt claims, profile records, entitlement, ledger or commission writes.
const {inspectSandbox}=require('./yhuGooglePlayProductionReceipt');
const {canonicalMember}=require('./yhuGooglePlayProductionService');
const {hasApprovedBadgeDivision}=require('./yhuBadgeEligibility');
const {isEntitlementActive}=require('./yhuSubscriptionAccess');
const {createSandboxOrderReader}=require('./yhuGooglePlayOrderProof');
const divisions=['academy','federation'];
const str=v=>typeof v==='string'?v.trim():'';
function releaseTestEnabled(userId,env=process.env,now=Date.now()){
 const until=Date.parse(str(env.YHU_GOOGLE_PLAY_RELEASE_TEST_UNTIL));
 const id=str(env.YHU_GOOGLE_PLAY_RELEASE_TEST_UID);
 const secret=str(env.REVENUECAT_SECRET_API_KEY);
 return env.YHU_GOOGLE_PLAY_RELEASE_TEST_ENABLED==='true'&&env.YHU_GOOGLE_PLAY_PRODUCTION_ENABLED==='false'&&
  env.YHU_DEPLOYMENT_STAGE==='production'&&env.VERCEL_ENV==='production'&&
  str(env.YHU_SUPABASE_URL)==='https://mxswibewphdpceelrweq.supabase.co'&&
  /^[A-Za-z0-9_-]{1,128}$/.test(id)&&id!=='local-superdev'&&userId===id&&
  Number.isFinite(until)&&until>now&&until-now<=24*3600*1000&&
  !!secret&&!/^(goog_|appl_|test_|amzn_|stripe_)/.test(secret);
}
async function fetchReleaseTestSubscriber(uid,env,request=fetch){
 if(!releaseTestEnabled(uid,env))throw Error('Release test disabled');
 const response=await request('https://api.revenuecat.com/v1/subscribers/'+encodeURIComponent(uid),{
  method:'GET',headers:{Authorization:'Bearer '+str(env.REVENUECAT_SECRET_API_KEY),Accept:'application/json'},
  redirect:'error',signal:AbortSignal.timeout(12000)
 });
 if(!response.ok)throw Error('Release test subscriber unavailable');
 return response.json();
}
const fail=(status,code)=>({status,body:{success:false,code,message:code==='google_play_no_active_receipt'?'No active test purchase found.':'Test receipt could not be verified. Do not purchase again.',sandboxTestOnly:true}});
function createReleaseTestService({env=process.env,readMember,fetchSubscriber=uid=>fetchReleaseTestSubscriber(uid,env),readOrder=createSandboxOrderReader(env),now=Date.now}={}){
 const enabled=uid=>releaseTestEnabled(uid,env,now());
 async function readiness({userId,division}){
  if(!enabled(userId)||!divisions.includes(division)||typeof readOrder!=='function'||typeof readMember!=='function')return false;
  try{const member=await readMember(userId);return canonicalMember(member,userId)&&hasApprovedBadgeDivision(member,division);}
  catch{return false;}
 }
 async function sync({userId,division,currentBadge={}}){
  if(!await readiness({userId,division}))return fail(503,'google_play_release_test_disabled');
  if(isEntitlementActive(currentBadge,now())&&currentBadge.isSandbox!==true)return fail(409,'google_play_existing_live_badge');
  try{
   const inspection=inspectSandbox({subscriber:(await fetchSubscriber(userId))?.subscriber,userId,division,now:now()});
   if(inspection.state==='absent')return fail(409,'google_play_no_active_receipt');
   if(!inspection.proof||inspection.proof.isSandbox!==true)return fail(409,inspection.code||'google_play_no_verified_receipt');
   const order=await readOrder(inspection.proof);
   if(order?.ok!==true||order.orderId!==inspection.proof.providerPaymentId||order.productIdentifier!==inspection.proof.productIdentifier)return fail(503,'google_play_test_order_unverified');
   if((inspection.state==='active'&&order.paymentStatus!=='paid')||(inspection.state==='refunded'&&order.paymentStatus!=='refunded'))return fail(409,'google_play_test_order_state_mismatch');
   const p=inspection.proof;
   return {status:200,body:{success:true,provider:'google_play',sandboxTestOnly:true,badge:{...p,active:inspection.state==='active',status:inspection.state,paymentStatus:order.paymentStatus,activatedAt:p.purchasedAt,amount:0,qaOnly:true,sandboxTestOnly:true,verifiedBy:'google-play-release-sandbox-read-only'}}};
  }catch{return fail(503,'google_play_test_provider_unavailable');}
 }
 async function overlay({userId,badges={}}){
  if(!enabled(userId))return badges;
  const result={...badges};
  await Promise.all(divisions.map(async division=>{
   if(isEntitlementActive(badges[division],now()))return;
   const read=await sync({userId,division,currentBadge:badges[division]||{}});
   if(read.status===200)result[division]=read.body.badge;
  }));
  return result;
 }
 return {enabled,readiness,sync,overlay};
}
module.exports={createReleaseTestService,releaseTestEnabled};

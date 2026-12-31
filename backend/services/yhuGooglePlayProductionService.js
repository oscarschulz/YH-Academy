'use strict';
const {inspect,decide}=require('./yhuGooglePlayProductionReceipt');
const {hasApprovedBadgeDivision}=require('./yhuBadgeEligibility');
const {timingSafeEqual,createHash}=require('node:crypto');
const divisions=new Set(['academy','federation']);
const str=v=>typeof v==='string'?v.trim():'';
const validUid=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v)&&!v.startsWith('$RCAnonymousID:');
// Match the canonical server-authenticated account ID, never an arbitrary alias.
// Legacy live users have no auth_uid; both persisted canonical identity fields
// must agree. A populated conflicting auth_uid is always rejected.
function canonicalMember(member,userId){
  return !!(member&&member.user_id===userId&&(member.auth_uid===userId||
   ((member.auth_uid===null||member.auth_uid===undefined||member.auth_uid==='')&&member.firebase_uid===userId&&member.source_document_id===userId))&&
   member.is_deleted!==true&&member.account_status==='active'&&member.raw_data?.billingQaOnly!==true);
 }
const fail=(status,code)=>({status,body:{success:false,code,message:'Google Play purchase status not verified. Do not purchase again.'}});
// Intentionally default-off, including in preview and any isolated QA database.
function googlePlayProductionReady(env){
 const url=str(env.YHU_GOOGLE_PLAY_PRODUCTION_DATABASE_URL);
 return env.YHU_GOOGLE_PLAY_PRODUCTION_ENABLED==='true'&&env.YHU_GOOGLE_PLAY_PRODUCTION_LEDGER_READY==='true'&&env.YHU_GOOGLE_PLAY_PRODUCTION_RTDN_READY==='true'&&env.YHU_DEPLOYMENT_STAGE==='production'&&
  str(env.VERCEL_ENV||'production')==='production'&&url==='https://mxswibewphdpceelrweq.supabase.co'&&url===str(env.YHU_SUPABASE_URL)&&!!str(env.REVENUECAT_SECRET_API_KEY)&&str(env.YHU_REVENUECAT_WEBHOOK_SECRET).length>=32;
}
async function fetchProductionSubscriber(uid,env=process.env,request=fetch){
 if(!googlePlayProductionReady(env)||!validUid(uid))throw Error('Production verification disabled');
 const secret=str(env.REVENUECAT_SECRET_API_KEY);
 // Public client SDK keys cannot be used for production backend verification.
 if(/^(goog_|appl_|test_|amzn_|stripe_)/.test(secret))throw Error('Secret key required');
 const response=await request('https://api.revenuecat.com/v1/subscribers/'+encodeURIComponent(uid),{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),headers:{Authorization:'Bearer '+secret,Accept:'application/json'}});
 if(!response.ok)throw Error('Subscriber lookup unavailable');
 return response.json();
}
function createGooglePlayProductionService({env=process.env,fetchSubscriber=uid=>fetchProductionSubscriber(uid,env),repository,now=Date.now}){
 async function readiness({userId,division}) {
  if(!googlePlayProductionReady(env)||!repository||!validUid(userId)||!divisions.has(division)||/^(goog_|appl_|test_|amzn_|stripe_)/.test(str(env.REVENUECAT_SECRET_API_KEY)))return false;
  try {
   if(await repository.ready()!==true)return false;
   const member=await repository.readMember(userId);
   return !!(canonicalMember(member,userId)&&hasApprovedBadgeDivision(member,division));
  } catch { return false; }
 }
 async function sync({userId,division}){
  if(!googlePlayProductionReady(env)||!repository||!validUid(userId)||!divisions.has(division))return fail(503,'google_play_production_disabled');
  try{
   // Check the durable schema/gates before any store lookup. The RPC itself also
   // revalidates exact owner, approval, environment and expected badge version.
   if(await repository.ready()!==true)return fail(503,'google_play_atomic_store_not_ready');
   const member=await repository.readMember(userId);
   if(!canonicalMember(member,userId))return fail(403,'google_play_account_ineligible');
   const current=await repository.readBadge(userId,division),baseline=current?.mapped||member.raw_data?.verificationBadges?.[division]||{};
   const response=await fetchSubscriber(userId);const observedAt=now();
   const inspection=inspect({subscriber:response?.subscriber,userId,division,now:observedAt});
   if(!inspection.proof){
    if(inspection.state==='absent'&&!require('./yhuSubscriptionAccess').isEntitlementActive(baseline,observedAt))return fail(409,'google_play_no_active_receipt');
    return fail(409,inspection.code||'google_play_no_verified_receipt');
   }
   const existing=await repository.readReceipt(inspection.proof.receiptHash);
   if(existing && (existing.division!==division||existing.product_identifier!==inspection.proof.productIdentifier||existing.billing_plan!==inspection.proof.billingPlan||existing.is_sandbox!==false))return fail(409,'google_play_receipt_metadata_mismatch');
   const decision=decide({inspection,userId,eligible:hasApprovedBadgeDivision(member,division),currentBadge:baseline,claim:{checked:true,receiptHash:inspection.proof.receiptHash,isSandbox:false,ownerId:existing?.owner_id??null},now:observedAt});
   if(decision.action==='no_write')return fail(409,decision.code);
   // Exact duplicate lifecycle delivery: use canonical evidence only. No-op
   // never suppresses a changed paid term, cancellation flag or terminal status.
   const p=inspection.proof,b=current?.mapped;
   const sameDate=(a,z)=>a==null||a===''?z==null||z==='':Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(z);
   const alreadySynced=decision.action==='atomic_sync'&&existing?.owner_id===userId&&existing.last_status===inspection.state&&existing.last_store_transaction_id===p.providerPaymentId&&b?.active===(inspection.state==='active')&&b.status===inspection.state&&b.provider==='google_play'&&b.receiptHash===p.receiptHash&&b.providerPaymentId===p.providerPaymentId&&b.billingPlan===p.billingPlan&&sameDate(b.expiresAt,p.expiresAt)&&!!b.cancelAtPeriodEnd===!!p.cancelAtPeriodEnd;
   if(alreadySynced&&!repository.orderLedgerRequired)return {status:200,body:{success:true,provider:'google_play',badge:decision.badge}};
   const outcome=await repository.atomicApply({userId,division,proof:inspection.proof,state:inspection.state,observedAt:new Date(observedAt).toISOString(),expectedUpdatedAt:current?.updated_at??null});
   if(outcome?.ok!==true||!outcome.badge)return fail(409,outcome?.code||'google_play_atomic_sync_unverified');
   return {status:200,body:{success:true,provider:'google_play',badge:outcome.badge}};
  }catch{return fail(503,'google_play_provider_or_store_unavailable');}
 }
 async function reconcileHistorical({userId,division,transactionId,productIdentifier}) {
  if(!googlePlayProductionReady(env)||!repository||!validUid(userId)||!divisions.has(division)||!/^GPA\.\d{4}-\d{4}-\d{4}-\d{5}(?:\.\.\d+)?$/.test(transactionId))return false;
  const prefix=division==='academy'?'yha':'yhf';
  const plan=productIdentifier.endsWith('.monthly')?'monthly':productIdentifier.endsWith('.lifetime')?'lifetime':null;
  if(!plan||productIdentifier!=='com.younghustlersuniverse.'+prefix+'.'+plan||(plan==='lifetime'&&transactionId.includes('..')))return false;
  const chain=plan==='monthly'?transactionId.split('..')[0]:transactionId;
  const receiptHash=createHash('sha256').update('yhu-google-play-production:'+chain).digest('hex');
  try {
   if(await repository.ready()!==true)return false;
   const claim=await repository.readReceipt(receiptHash);
   if(!claim||claim.owner_id!==userId||claim.division!==division||claim.product_identifier!==productIdentifier||claim.billing_plan!==plan||claim.is_sandbox!==false)return false;
   if(claim.last_store_transaction_id===transactionId)return true; // canonical sync handles current order
   if(typeof repository.applyHistoricalOrder!=='function')return false;
   const result=await repository.applyHistoricalOrder({userId,division,proof:{provider:'google_play',isSandbox:false,division,productIdentifier,billingPlan:plan,providerPaymentId:transactionId,receiptHash}});
   return result?.ok===true;
  } catch {return false;}
 }
 return {sync,readiness,reconcileHistorical};
}
function verifyWebhookAuthorization(header,secret){
 if(typeof header!=='string'||typeof secret!=='string'||secret.length<32)return false;
 const a=Buffer.from(header),b=Buffer.from('Bearer '+secret);return a.length===b.length&&timingSafeEqual(a,b);
}
// Event is a signal, not purchase proof. Always re-fetch authoritative store data.
function webhookSignal({authorization,body,env=process.env}){
 if(!googlePlayProductionReady(env))return {ok:false,status:503};
 if(!verifyWebhookAuthorization(authorization,env.YHU_REVENUECAT_WEBHOOK_SECRET))return {ok:false,status:401};
 const event=body?.event;
 if(!event||typeof event.id!=='string'||!event.id||event.environment!=='PRODUCTION'||event.store!=='PLAY_STORE'||event.app_id!=='apped1ecb13bd')return {ok:false,status:400};
 const known=new Set(['INITIAL_PURCHASE','RENEWAL','CANCELLATION','UNCANCELLATION','EXPIRATION','BILLING_ISSUE','SUBSCRIPTION_EXTENDED','NON_RENEWING_PURCHASE','SUBSCRIPTION_PAUSED','PRODUCT_CHANGE','REFUND_REVERSED']);
 if(!known.has(event.type)||!validUid(event.app_user_id))return {ok:false,status:409,code:'manual_review_required'};
 const m=/^com\.younghustlersuniverse\.(yha|yhf)\.(monthly|lifetime)(?::monthly)?$/.exec(str(event.product_id));
 if(!m)return {ok:false,status:409,code:'unrecognized_product'};
 const signal={ok:true,userId:event.app_user_id,division:m[1]==='yha'?'academy':'federation',eventId:event.id};
 // Only exact, valid Play order IDs are signals. All monetary data is fetched from Google.
 if(typeof event.transaction_id==='string'&&/^GPA\.\d{4}-\d{4}-\d{4}-\d{5}(?:\.\.\d+)?$/.test(event.transaction_id)){signal.transactionId=event.transaction_id;signal.productIdentifier='com.younghustlersuniverse.'+m[1]+'.'+m[2];}
 return signal;
}
function createGooglePlayLifecycleHandler({env=process.env,service}){
 return async function reconcileGooglePlayLifecycle(req,res){
  res.set('Cache-Control','no-store');
  // An authenticated RevenueCat TEST delivery is a transport-only handshake.
  // It must never trigger a subscriber lookup, receipt claim or payment write,
  // and can be verified with the production billing kill switch OFF.
  if(req.body?.event?.type==='TEST') {
   if(env.YHU_DEPLOYMENT_STAGE!=='production'||str(env.VERCEL_ENV||'production')!=='production'||str(env.YHU_SUPABASE_URL)!=='https://mxswibewphdpceelrweq.supabase.co')return res.status(503).json({success:false});
   if(!verifyWebhookAuthorization(req.headers?.authorization,env.YHU_REVENUECAT_WEBHOOK_SECRET))return res.status(401).json({success:false});
   return res.status(200).json({success:true,testOnly:true,billingEnabled:false});
  }
  const signal=webhookSignal({authorization:req.headers?.authorization,body:req.body,env});
  if(!signal.ok)return res.status(signal.status).json({success:false,code:signal.code||'google_play_signal_rejected'});
  try{
   const outcome=await service.sync({userId:signal.userId,division:signal.division});
   // Never acknowledge a failed reconciliation; provider retries must remain available.
   // No receipt, amount, entitlement or identity is trusted from the notification itself.
   if(outcome?.status!==200||outcome.body?.success!==true)return res.status(503).json({success:false,code:'google_play_reconciliation_pending'});
   if(signal.transactionId && (typeof service.reconcileHistorical!=='function'||!await service.reconcileHistorical({userId:signal.userId,division:signal.division,transactionId:signal.transactionId,productIdentifier:signal.productIdentifier})))return res.status(503).json({success:false,code:'google_play_order_reconciliation_pending'});
   return res.status(200).json({success:true});
  }catch{return res.status(503).json({success:false,code:'google_play_reconciliation_pending'});}
 };
}
module.exports={canonicalMember,googlePlayProductionReady,fetchProductionSubscriber,createGooglePlayProductionService,webhookSignal,createGooglePlayLifecycleHandler};
'use strict';

const {getGooglePlayBadgeReceipt, hasGooglePlayBadgeReceipt, verifyGooglePlaySandboxOwnership} = require('./yhuGooglePlayBadgeReceipt');
const {isEntitlementActive} = require('./yhuSubscriptionAccess');
const {createHash} = require('node:crypto');
const str = value => typeof value === 'string' ? value.trim() : '';
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const allowedDivisions = new Set(['academy','federation']);
const hashReceipt = value => createHash('sha256').update('yhu-google-play-sandbox:'+value).digest('hex');
// The Google Play renewal suffix changes; the original GPA chain has one owner.
function monthlyClaimIdentity(proof) {
  const id=proof.providerPaymentId;
  if(proof.billingPlan!=='monthly')return {key:id,legacy:[]};
  const m=/^(GPA\.\d{4}-\d{4}-\d{4}-\d{5})(?:\.\.(\d+))?$/.exec(id);
  if(!m)return {key:id,legacy:[]};
  const n=m[2]===undefined?-1:Number(m[2]);
  if(!Number.isSafeInteger(n)||n>24)return null;
  return {key:m[1],legacy:Array.from({length:n+1},(_,i)=>m[1]+'..'+i)};
}

function googlePlaySandboxAllowed(env, userId) {
  const ids = str(env.YHU_GOOGLE_PLAY_QA_USER_IDS).split(',').map(str).filter(Boolean);
  const hosted = [env.VERCEL_ENV,env.RAILWAY_ENVIRONMENT_NAME,env.YHU_DEPLOYMENT_STAGE].map(v=>str(v).toLowerCase());
  return env.YHU_GOOGLE_PLAY_QA_ENABLED === 'true' &&
    env.YHU_GOOGLE_PLAY_QA_LICENSE_TESTER_CONFIRMED === 'true' &&
    env.YHU_DEPLOYMENT_STAGE === 'qa' &&
    !hosted.some(v=>v === 'production' || v === 'prod') &&
    /^goog_[A-Za-z0-9]+$/.test(str(env.YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY)) &&
    str(env.YHU_GOOGLE_PLAY_QA_DATABASE_URL) === 'https://blsdlhrmfwpftotflaan.supabase.co' &&
    str(env.YHU_SUPABASE_URL) === str(env.YHU_GOOGLE_PLAY_QA_DATABASE_URL) &&
    !!str(userId) && !userId.startsWith('$RCAnonymousID:') &&
    ids.length > 0 && ids.length <= 5 && ids.includes(userId);
}
// RevenueCat v1 documents GET/CustomerInfo with the app-specific public SDK key.
 // The endpoint may initialize an empty customer; only a pre-approved QA ID is queried.
 async function fetchGooglePlaySandboxSubscriber(userId, env=process.env, request=fetch) {
   if (!googlePlaySandboxAllowed(env,userId)) throw Error('Google Play QA provider not configured');
   const response=await request('https://api.revenuecat.com/v1/subscribers/'+encodeURIComponent(userId),{
     method:'GET', redirect:'error', signal:AbortSignal.timeout(12000),
     headers:{Authorization:'Bearer '+str(env.YHU_GOOGLE_PLAY_QA_ANDROID_PUBLIC_KEY),Accept:'application/json'}
   });
   if(!response.ok) throw Error('Google Play QA provider unavailable');
   return response.json();
 }
 function failure(code, status=409) {
  return {status, body:{success:false,code,message:code==='revenuecat_entitlement_inactive'
    ? 'No existing sandbox purchase was found'
    : 'Sandbox purchase could not be verified. Do not purchase again.'}};
}
function sandboxBadge(proof, division) {
  return {division,code:division==='academy'?'YHA':'YHF',active:true,status:'active',
    provider:'google_play',paymentMethod:'google_play_billing',billingPlan:proof.billingPlan,
    expiresAt:proof.expiresAt,lifetimeAccess:proof.billingPlan==='lifetime',
    isSandbox:true,qaOnly:true,verifiedBy:'google-play-sandbox'};
}
function divisionHistory(subscriber, division) {
  const prefix='com.younghustlersuniverse.'+(division==='academy'?'yha':'yhf')+'.';
  const rows = [
    ...Object.entries(subscriber.subscriptions).flatMap(([sku,row])=>sku.startsWith(prefix)?[row]:[]),
    ...Object.entries(subscriber.non_subscriptions).flatMap(([sku,rows])=>sku.startsWith(prefix)&&Array.isArray(rows)?rows:[])
  ];
  return rows;
}

// An expired verified monthly chain is a known inactive sandbox subscription.
// Never interpret missing, malformed, refunded, pending, foreign or unclaimed
// history as a safe new-checkout state.
function expiredMonthlyProof(subscriber,division,now){
  const prefix='com.younghustlersuniverse.'+(division==='academy'?'yha':'yhf')+'.';
  const sku=prefix+'monthly';
  const subscriptions=Object.entries(subscriber.subscriptions).filter(([key])=>key.startsWith(prefix));
  const purchases=Object.keys(subscriber.non_subscriptions).filter(key=>key.startsWith(prefix));
  if(subscriptions.length!==1||purchases.length)return null;
  const [key,row]=subscriptions[0],entitlement=subscriber.entitlements[division==='academy'?'yha_access':'yhf_access'];
  if(![sku,sku+':monthly'].includes(key)||!object(row)||row.store!=='play_store'||row.is_sandbox!==true||
    row.refunded_at||row.revoked_at||row.is_pending||str(row.product_plan_identifier||entitlement?.product_plan_identifier)!=='monthly')return null;
  if(entitlement&&![sku,sku+':monthly'].includes(entitlement.product_identifier))return null;
  const tx=str(row.store_transaction_id)||str(row.id);
  if(!/^GPA\.\d{4}-\d{4}-\d{4}-\d{5}(?:\.\.\d+)?$/.test(tx))return null;
  const purchase=Date.parse(str(row.purchase_date)),expiry=Date.parse(str(row.expires_date));
  const dates=[purchase,expiry];
  for(const date of [row.grace_period_expires_date,entitlement?.expires_date,entitlement?.grace_period_expires_date]){
    if(date!==null&&date!==undefined&&date!=='')dates.push(Date.parse(str(date)));
  }
  if(dates.some(n=>!Number.isFinite(n))||purchase>=expiry||dates.some(n=>n>now))return null;
  return {providerPaymentId:tx,productIdentifier:sku,billingPlan:'monthly',isSandbox:true};
}

function createGooglePlaySandboxService({env=process.env,fetchSubscriber,claims,now=Date.now}) {
  const enabled = id=>googlePlaySandboxAllowed(env,id);
  async function ready(id) {
    if (!enabled(id)) return false;
    try { return await claims.ready() === true; } catch { return false; }
  }
  async function sync({userId,division,eligible,currentBadge={},claim=true}) {
    if (!allowedDivisions.has(division) || !await ready(userId)) return failure('google_play_verification_not_ready',503);
    if (isEntitlementActive(currentBadge,now())) return {status:200,body:{success:true,badge:currentBadge,alreadyActive:true}};
    if (eligible!==true) return failure('google_play_membership_approval_required',403);
    let subscriber;
    try { subscriber=(await fetchSubscriber(userId))?.subscriber; } catch { return failure('google_play_provider_unavailable',503); }
    if (!object(subscriber) || !object(subscriber.entitlements) || !object(subscriber.subscriptions) || !object(subscriber.non_subscriptions))
      return failure('google_play_provider_unverified',503);
    if (subscriber.original_app_user_id!==userId) return failure('google_play_owner_mismatch');
    // A test account must have no live or non-Google purchase history in this division.
    if (divisionHistory(subscriber,division).some(row=>str(row?.store).toLowerCase()!=='play_store' || row.is_sandbox!==true)) return failure('google_play_sandbox_receipt_unverified');
    const proof=getGooglePlayBadgeReceipt(subscriber,division,now());
    if (!proof) {
      const expired=expiredMonthlyProof(subscriber,division,now());
      const chain=expired&&monthlyClaimIdentity(expired);
      if(chain){
        try{
          const rows=await Promise.all([chain.key,...chain.legacy].map(async id=>{
            const key=hashReceipt(id);return {key,row:await claims.read(key)};
          }));
          const existing=rows.filter(entry=>entry.row);
          if(existing.some(({key,row})=>row.owner_id!==userId||row.receipt_hash!==key||row.is_sandbox!==true||
            row.division!==division||row.product_identifier!==expired.productIdentifier||row.billing_plan!=='monthly'))
            return failure('google_play_receipt_ownership_unverified');
          if(existing.length)return failure('revenuecat_entitlement_inactive');
        }catch{return failure('google_play_receipt_ownership_unverified',503);}
      }
      const code=divisionHistory(subscriber,division).length || hasGooglePlayBadgeReceipt(subscriber,division) || Object.keys(subscriber.entitlements).includes(division==='academy'?'yha_access':'yhf_access')
        ? 'google_play_sandbox_receipt_unverified':'revenuecat_entitlement_inactive';
      return failure(code);
    }
    if (!proof.isSandbox || !['monthly','lifetime'].includes(proof.billingPlan)) return failure('google_play_sandbox_receipt_unverified');
    const identity=monthlyClaimIdentity(proof);
    if (!identity) return failure('google_play_receipt_ownership_unverified');
    const record={receipt_hash:hashReceipt(identity.key),owner_id:userId,
      division,product_identifier:proof.productIdentifier,billing_plan:proof.billingPlan,is_sandbox:true};
    // Atomic insert-if-absent; existing ownership is immutable. Read again after
    // insert so even concurrent restores cannot claim the receipt twice.
    let owner;
    const matches=(row,key)=>row.receipt_hash===key && row.is_sandbox===true &&
      row.division===division && row.product_identifier===proof.productIdentifier && row.billing_plan===proof.billingPlan;
    try {
      // Read legacy exact renewal claims to prevent reassignment. GET never claims.
      const legacy=await Promise.all(identity.legacy.map(async id=>{
        const key=hashReceipt(id);return {key,row:await claims.read(key)};
      }));
      for(const {key,row} of legacy)if(row&&(!matches(row,key)||row.owner_id!==userId))
        return failure(row.owner_id!==userId?'google_play_owner_mismatch':'google_play_receipt_ownership_unverified');
      owner=await claims.read(record.receipt_hash);
      if(owner&&(!matches(owner,record.receipt_hash)||owner.owner_id!==userId))
        return failure(owner.owner_id!==userId?'google_play_owner_mismatch':'google_play_receipt_ownership_unverified');
      if(!owner&&claim)owner=await claims.claim(record);
      if(!owner&&!claim)owner=legacy.find(entry=>entry.row)?.row;
    } catch { return failure('google_play_receipt_ownership_unverified',503); }
    if(!owner)return failure('google_play_receipt_ownership_unverified');
    if(![record.receipt_hash,...identity.legacy.map(hashReceipt)].includes(owner.receipt_hash)||!matches(owner,owner.receipt_hash))
      return failure('google_play_receipt_ownership_unverified');
    const verified=verifyGooglePlaySandboxOwnership({subscriber,authenticatedUserId:userId,division,
      ownedReceipt:{checked:true,providerPaymentId:proof.providerPaymentId,isSandbox:true,ownerId:owner.owner_id},now:now()});
    if (!verified.ok || !verified.existingOwner) return failure(verified.code||'google_play_owner_mismatch');
    // No writes to real membership, payment ledger, referrals, or profile.
    return {status:200,body:{success:true,badge:sandboxBadge(proof,division),qaOnly:true}};
  }
  return {enabled,ready,sync};
}
module.exports={googlePlaySandboxAllowed,createGooglePlaySandboxService,fetchGooglePlaySandboxSubscriber,hashReceipt};

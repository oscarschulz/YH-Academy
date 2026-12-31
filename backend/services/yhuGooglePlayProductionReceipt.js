'use strict';
// Production candidate: verify RevenueCat's server-side subscriber response only.
// No client receipt, sandbox purchase, or unverified identifier can grant entitlement.
const {createHash}=require('node:crypto');
const {isEntitlementActive}=require('./yhuSubscriptionAccess');
const skuPrefix={academy:'yha',federation:'yhf'};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=v=>typeof v==='string'?v.trim():'';
const ms=v=>Date.parse(str(v));
const order=/^(GPA\.\d{4}-\d{4}-\d{4}-\d{5})(?:\.\.(\d+))?$/;
const invalid=code=>({state:'unverified',code});
const isStore=row=>row?.store==='play_store';
const hash=(chain,sandbox)=>createHash('sha256').update((sandbox?'yhu-google-play-sandbox:':'yhu-google-play-production:')+chain).digest('hex');
function inspectForEnvironment({subscriber,userId,division,now=Date.now()},expectedSandbox){
 const prefix=skuPrefix[division];
 if(!prefix||!str(userId)||userId.startsWith('$RCAnonymousID:')||!obj(subscriber)||subscriber.original_app_user_id!==userId)return invalid('owner_or_division_mismatch');
 if(!obj(subscriber.subscriptions)||!obj(subscriber.non_subscriptions)||!obj(subscriber.entitlements))return invalid('provider_response_invalid');
 const base=`com.younghustlersuniverse.${prefix}.`,monthly=base+'monthly',lifetime=base+'lifetime';
 const ent=subscriber.entitlements[prefix+'_access'];
 const monthlyRows=Object.entries(subscriber.subscriptions).filter(([key,row])=>(key===monthly||key===monthly+':monthly')&&isStore(row));
 const lifetimeRows=Array.isArray(subscriber.non_subscriptions[lifetime])?subscriber.non_subscriptions[lifetime].filter(isStore):[];
 if(monthlyRows.length>1)return invalid('ambiguous_monthly_receipt');
 const all=[...monthlyRows.map(([,row])=>row),...lifetimeRows];
 if(!all.length)return {state:'absent'};
 if(all.some(row=>row.is_sandbox!==expectedSandbox))return invalid('sandbox_or_unknown_environment');
 if(all.some(row=>!order.test(str(row.store_transaction_id))||!Number.isFinite(ms(row.purchase_date))||ms(row.purchase_date)>now))return invalid('invalid_store_receipt');
 // Only use the exact entitlement to activate; historical receipts are used to
 // establish terminal status, never to silently switch a different provider.
 const isMonthly=[monthly,monthly+':monthly'].includes(ent?.product_identifier);
 const isLifetime=ent?.product_identifier===lifetime;
 let row,billingPlan,productIdentifier;
 if(isLifetime&&lifetimeRows.length){row=lifetimeRows.slice().sort((a,b)=>ms(b.purchase_date)-ms(a.purchase_date))[0];billingPlan='lifetime';productIdentifier=lifetime;}
 else if(isMonthly&&monthlyRows.length){row=monthlyRows[0][1];billingPlan='monthly';productIdentifier=monthly;}
 else if(!ent&&all.length===1){row=all[0];billingPlan=monthlyRows.length?'monthly':'lifetime';productIdentifier=billingPlan==='monthly'?monthly:lifetime;}
 else return invalid('entitlement_receipt_mismatch');
 if(row.is_pending||row.pending===true)return invalid('pending_receipt');
 if(billingPlan==='monthly'&&str(row.product_plan_identifier||ent?.product_plan_identifier)!=='monthly')return invalid('wrong_base_plan');
 const match=order.exec(row.store_transaction_id); if(billingPlan==='lifetime'&&match[2]!==undefined)return invalid('invalid_lifetime_transaction');
 const chain=billingPlan==='monthly'?match[1]:row.store_transaction_id;
 const rawExpiry=billingPlan==='monthly'?[row.expires_date,row.grace_period_expires_date,ent?.expires_date,ent?.grace_period_expires_date].filter(v=>v!==undefined&&v!==null&&v!==''):[];
 if(billingPlan==='monthly'&&(!str(row.expires_date)||rawExpiry.some(v=>!Number.isFinite(ms(v)))))return invalid('invalid_expiration');
 const expiry=billingPlan==='monthly'?Math.max(...rawExpiry.map(ms)):null;
 if(expiry!==null&&expiry<=ms(row.purchase_date))return invalid('invalid_period');
 const terminal=row.refunded_at?'refunded':row.revoked_at?'revoked':expiry!==null&&expiry<=now?'expired':!ent?'unverified':'active';
 if(terminal==='unverified')return invalid('entitlement_missing');
 return {state:terminal,proof:{division,code:prefix.toUpperCase(),productIdentifier,billingPlan,provider:'google_play',paymentMethod:'google_play_billing',isSandbox:expectedSandbox,receiptHash:hash(chain,expectedSandbox),providerPaymentId:row.store_transaction_id,purchasedAt:new Date(ms(row.purchase_date)).toISOString(),expiresAt:expiry===null?null:new Date(expiry).toISOString(),lifetimeAccess:billingPlan==='lifetime',cancelAtPeriodEnd:!!row.unsubscribe_detected_at&&terminal==='active'}};
}
// Pure decision only. The caller MUST atomically claim or verify ownership and
// apply the state in the durable store, with the exact expected version.
function decide({inspection,userId,eligible,currentBadge={},claim,now=Date.now()}){
 if(!inspection||!inspection.proof||inspection.state==='unverified'||inspection.state==='absent')return {action:'no_write',code:inspection?.code||'no_verified_receipt'};
 const p=inspection.proof;
 if(p.isSandbox!==false)return {action:'no_write',code:'sandbox_receipt_rejected'};
 if(!claim||claim.checked!==true||claim.receiptHash!==p.receiptHash||claim.isSandbox!==false)return {action:'no_write',code:'ownership_unverified'};
 if(claim.ownerId!==null&&claim.ownerId!==userId)return {action:'no_write',code:'owner_mismatch'};
 if(isEntitlementActive(currentBadge,now)&&currentBadge.provider!=='google_play')return {action:'no_write',code:'existing_other_provider'};
 if(inspection.state!=='active'){
  if(claim.ownerId!==userId||currentBadge.provider!=='google_play'||currentBadge.receiptHash!==p.receiptHash)return {action:'no_write',code:'unrelated_terminal_receipt'};
  return {action:'atomic_sync',expectedVersion:currentBadge.version??null,badge:{...p,active:false,status:inspection.state}};
 }
 if(eligible!==true)return {action:'no_write',code:'membership_approval_required'};
 if(currentBadge.provider==='google_play'&&currentBadge.receiptHash===p.receiptHash&&currentBadge.expiresAt&&p.expiresAt&&ms(currentBadge.expiresAt)>ms(p.expiresAt))return {action:'no_write',code:'stale_active_snapshot'};
 return {action:claim.ownerId===null?'atomic_claim_and_sync':'atomic_sync',expectedVersion:currentBadge.version??null,badge:{...p,active:true,status:'active'}};
}
const inspect=args=>inspectForEnvironment(args,false);
const inspectSandbox=args=>inspectForEnvironment(args,true);
module.exports={inspect,inspectSandbox,decide};
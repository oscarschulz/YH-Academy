'use strict';
// Profile and settings must resolve the same canonical badge records. Preserve
// existing Firestore-only records during migration, and never trust client data.
const divisions=new Set(['academy','federation']);
const {isEntitlementActive,hasEntitlementExpired}=require('./yhuSubscriptionAccess');
function mergeVerifiedBadgeStatuses(userData={},records=[]){
 const source=userData.verificationBadges&&typeof userData.verificationBadges==='object'?userData.verificationBadges:{};
 const result={...source};
 for(const badge of Array.isArray(records)?records:[]){
  const division=typeof badge?.division==='string'?badge.division.trim().toLowerCase():'';
  if(!divisions.has(division))continue;
  // Canonical record wins, including inactive/refunded/expired state.
  result[division]={...(result[division]&&typeof result[division]==='object'?result[division]:{}),...badge,sourceDatabase:'supabase'};
 }
 return result;
}
async function loadVerifiedBadgeStatuses({userId,userData={},listRecords,onError=()=>{},timeoutMs=2500}){
 if(typeof userId!=='string'||!userId.trim())return mergeVerifiedBadgeStatuses(userData);
 try{
  let timer;
  const records=await Promise.race([Promise.resolve().then(()=>listRecords(userId)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('badge read timeout')),timeoutMs);})]).finally(()=>clearTimeout(timer));
  if(!Array.isArray(records))throw Error('badge records unavailable');
  return mergeVerifiedBadgeStatuses(userData,records.filter(row=>!row.userId||row.userId===userId));
 }catch(error){onError(error);return mergeVerifiedBadgeStatuses(userData);}
}
function badgeDisplayState(badge={},now=Date.now()){
 const active=isEntitlementActive(badge,now);
 const raw=String(badge.status||'none').trim().toLowerCase();
 return {active,status:active?'active':hasEntitlementExpired(badge,now)?'expired':['active','verified'].includes(raw)?'inactive':raw};
}
module.exports={mergeVerifiedBadgeStatuses,loadVerifiedBadgeStatuses,badgeDisplayState};
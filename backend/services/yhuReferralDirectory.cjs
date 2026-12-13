'use strict';
const {createHmac}=require('node:crypto');
const codeOf=v=>typeof v==='string'?v.trim().toUpperCase().replace(/[^A-Z0-9_-]+/g,'').slice(0,48):'';
const uidOf=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v)?v:'';
const down=()=>Object.assign(Error('YHU referral attribution temporarily unavailable'),{code:'YHU_REFERRAL_ATTRIBUTION_UNAVAILABLE'});
function createYhuReferralDirectory({driver,accounts,lookupLegacyCanonical,key}={}){
 if(typeof driver?.query!=='function'||typeof accounts?.users?.where!=='function'||
    typeof lookupLegacyCanonical!=='function'||!Buffer.isBuffer(key)||key.length!==32)throw down();
 const digest=v=>createHmac('sha256',key).update('yhu-referral-directory-v1\0'+v).digest('hex');
 async function find(code){
  const normalized=codeOf(code);
  if(!normalized)return {normalized,legacy:[],current:[]};
  const [legacy,current]=await Promise.all([
    driver.query('select uid from yhu_auth_new_private.legacy_referral_directory where code_digest=$1 order by uid limit 2',[digest(normalized)]),
    accounts.users.where('universeReferral.code','==',normalized).limit(2).get()
  ]);
  if(!Array.isArray(legacy?.rows)||!Array.isArray(current?.docs))throw down();
  if(legacy.rows.some(r=>!uidOf(r.uid)||r.uid.startsWith('yhus-')))throw down();
  return {normalized,legacy:legacy.rows,current:current.docs};
 }
 async function unavailableCode(value){
  const match=await find(value);
  if(!match.normalized)throw down();
  return match.legacy.length+match.current.length>0;
 }
 async function resolve(value){
  const {normalized,legacy,current}=await find(value);
  if(legacy.length+current.length>1)throw down(); // Never attribute a collision by order.
  if(!legacy.length&&!current.length)return null;
  const doc=current[0];
  const id=uidOf(doc?.id||legacy[0]?.uid);
  const row=doc?doc.data():await lookupLegacyCanonical(id);
  if(!id||!row)throw down();
  if(codeOf(row.universeReferral?.code)!==normalized)throw down(); // Refuse a stale directory entry.
  if(row.accountStatus!=='active'||row.isVerified!==true||row.accountDeleted===true||row.universeReferral?.status!=='active')return null;
  return {id,uid:id,code:normalized,email:String(row.email||'').trim().toLowerCase(),
    name:String(row.fullName||row.displayName||row.username||'YH Member').trim(),username:String(row.username||'').trim()};
 }
 return Object.freeze({resolve,unavailableCode});
}
module.exports={createYhuReferralDirectory};

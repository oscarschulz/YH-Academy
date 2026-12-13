'use strict';
const {identityTag}=require('./yhuLegacyReservationPlan.cjs');
const validation=/^yhus-[a-z0-9-]{3,80}$/;
const unavailable=()=>Object.assign(Error('Private signup registry unavailable'),{code:'YHU_IDENTITY_RESERVATION_UNAVAILABLE'});
function createYhuPrivateAuthorityRegistry({driver,key,verifyLegacyUid,allowNewClaim}){
 if(!Buffer.isBuffer(key)||key.length!==32||typeof driver?.query!=='function'||typeof verifyLegacyUid!=='function'||typeof allowNewClaim!=='function')
   throw Error('Private authority registry is not configured');
 const secret=Buffer.from(key);
 async function byAlias(kind,value){
   const digest=identityTag(kind,value,secret);
   if(!digest)return null;
   const {rows}=await driver.query('select owner from yhu_auth_identity_private.alias where kind=$1 and digest=$2 and key_version=1',[kind,digest]);
   if(rows.length>1||rows.some(r=>!['firebase','supabase'].includes(r.owner)))throw unavailable();
   return rows[0]?.owner??null;
 }
 async function byUid(uid){
   if(typeof uid!=='string'||uid.length>128)return null;
   if(!validation.test(uid))return await verifyLegacyUid(uid)?'firebase':null;
   const {rows}=await driver.query('select 1 from yhu_auth_new_private.accounts where uid=$1',[uid]);
   return rows.length===1?'supabase':null;
 }
 async function claim(tx,{uid,email,username}){
   if(!validation.test(uid)||typeof tx?.query!=='function')throw unavailable();
   const {rows:[gate]}=await tx.query('select ready,source_generation from yhu_auth_identity_private.control where singleton for share');
   if(gate?.ready!==true||!gate.source_generation||!await allowNewClaim({uid,email,username,generation:gate.source_generation},tx))throw unavailable();
   for(const [field,v] of [['email',email],['username',username]]){
    const k=identityTag(field,v,secret);if(!k)throw unavailable();
    const {rows}=await tx.query("insert into yhu_auth_identity_private.alias(kind,digest,owner) values($1,$2,'supabase') on conflict do nothing returning owner",[field,k]);
    if(rows.length!==1)throw Object.assign(Error('Identity already reserved'),{code:'YHU_IDENTITY_RESERVED',field});
   }
 }
 return Object.freeze({byAlias,byUid,claim});
}
module.exports={createYhuPrivateAuthorityRegistry};

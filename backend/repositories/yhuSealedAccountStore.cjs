'use strict';
const {createCipheriv,createDecipheriv,createHmac,hkdfSync,randomBytes,randomUUID}=require('node:crypto');
const {identityTag}=require('../services/yhuLegacyReservationPlan.cjs');
const TABLE='yhu_auth_new_private.accounts';
const idx=Object.freeze({email:'email_idx',username:'username_idx',verificationCode:'otp_idx','universeReferral.code':'refcode_idx','referredBy.referrerUid':'referrer_idx'});
const fields=Object.keys(idx);
const valueFor=(data,field)=>field.split('.').reduce((v,k)=>v?.[k],data);
const validKey=x=>Buffer.isBuffer(x)&&x.length===32;
function createYhuSealedAccountStore(driver,{encryptionKey,registryKey,claim,createUid=()=>('yhus-'+randomUUID())}={}){
 if(typeof driver?.query!=='function'||typeof driver?.transaction!=='function'||!validKey(encryptionKey)||!validKey(registryKey)||encryptionKey.equals(registryKey)||typeof claim!=='function')
   throw Error('Private YHU credential store is not configured');
 const enc=Buffer.from(encryptionKey);const aliases=Buffer.from(registryKey);
 const aux=Buffer.from(hkdfSync('sha256',enc,Buffer.from('YHU-new-auth-v1'),Buffer.from('auxiliary-index'),32));
 const invalid=()=>Object.assign(Error('YHU private auth store unavailable'),{code:'YHU_AUTH_STORE_UNAVAILABLE'});
 const uidOkay=x=>typeof x==='string'&&/^yhus-[a-z0-9-]{3,80}$/.test(x);
 const tag=(field,value)=>{
  if(typeof value!=='string'||!value.length)return null;
  if(field==='email'||field==='username')return identityTag(field,value,aliases);
  if(!Object.hasOwn(idx,field))throw invalid();
  return createHmac('sha256',aux).update(field+'\0'+value,'utf8').digest('hex');
 };
 const columns=(data)=>fields.map(f=>tag(f,valueFor(data,f)));
 function seal(uid,data){
   const nonce=randomBytes(12),c=createCipheriv('aes-256-gcm',enc,nonce);
   c.setAAD(Buffer.from('yhu-auth-body-v1\0'+uid));
   const body=Buffer.concat([c.update(JSON.stringify(data),'utf8'),c.final()]);
   return Buffer.concat([nonce,c.getAuthTag(),body]).toString('base64url');
 }
 function unseal(uid,payload){
  try{
   if(typeof payload!=='string'||payload.length<38||payload.length>4000000)throw invalid();
   const b=Buffer.from(payload,'base64url');const d=createDecipheriv('aes-256-gcm',enc,b.subarray(0,12));
   d.setAAD(Buffer.from('yhu-auth-body-v1\0'+uid));d.setAuthTag(b.subarray(12,28));
   const x=JSON.parse(Buffer.concat([d.update(b.subarray(28)),d.final()]).toString('utf8'));
   if(!x||typeof x!=='object'||Array.isArray(x)||Object.hasOwn(x,'id'))throw invalid();
   return x;
  }catch{throw invalid();}
 }
 const instance=Symbol('yhu-sealed-store');
 function wrap(row){return {id:row.uid,exists:true,data:()=>unseal(row.uid,row.sealed_body)};}
 async function get(db,id,lock=false){
  const {rows}=await db.query('select uid,sealed_body from '+TABLE+' where uid=$1'+(lock?' for update':''),[id]);
  return rows.length?wrap(rows[0]):{id,exists:false,data:()=>undefined};
 }
 async function write(tx,id,partial,isNew){
  if(!partial||Array.isArray(partial)||typeof partial!=='object'||Object.hasOwn(partial,'id'))throw invalid();
  let body=partial;
  if(!isNew){
   const row=await get(tx,id,true);if(!row.exists)throw invalid();
   const previous=row.data();
   if(previous.accountDeleted===true||previous.accountStatus==='deleted')throw invalid();
   body={...previous,...partial};
   const old=columns(previous),next=columns(body);
   if(old[0]!==next[0]||old[1]!==next[1])throw invalid(); // rename requires its own alias transaction
  }
  const keys=columns(body);if(!keys[0]||!keys[1])throw invalid();
  if(isNew){
   await claim(tx,{uid:id,email:body.email,username:body.username});
   await tx.query('insert into '+TABLE+' (uid,sealed_body,email_idx,username_idx,otp_idx,refcode_idx,referrer_idx) values($1,$2,$3,$4,$5,$6,$7)',[id,seal(id,body),...keys]);
   if(body.referredBy!=null){
    const r=body.referredBy;
    if(typeof r.referrerUid!=='string'||!r.referrerUid.trim()||r.referrerUid===id||
       typeof r.code!=='string'||!r.code.trim())throw invalid();
    // Queue only the UID; the validated referral snapshot stays in the sealed body.
    await tx.query('insert into yhu_auth_new_private.referral_capture_outbox(uid) values($1)',[id]);
   }
  }else{
   await tx.query('update '+TABLE+' set sealed_body=$2,otp_idx=$3,refcode_idx=$4,referrer_idx=$5 where uid=$1',[id,seal(id,body),...keys.slice(2)]);
  }
 }
 function doc(id=createUid()){
  if(!uidOkay(id))throw invalid();
  return Object.freeze({[instance]:'doc',id,get:()=>get(driver,id),update:data=>driver.transaction(tx=>write(tx,id,data,false))});
 }
 function query(filters=[],limit=100){
  return Object.freeze({[instance]:'q',where(field,op,v){
    if(op!=='=='||!Object.hasOwn(idx,field)||typeof v!=='string')throw invalid();
    return query([...filters,[idx[field],tag(field,v)]],limit);
  },limit(n){if(!Number.isSafeInteger(n)||n<1||n>100)throw invalid();return query(filters,n);},
  async get(db=driver,lock=false){
    if(!filters.length)throw invalid();
    if(filters.some(([,v])=>v===null))return {empty:true,docs:[]};
    const values=filters.map(([,v])=>v);
    const sql=filters.map(([f],i)=>f+'=$'+(i+1)).join(' and ');
    const {rows}=await db.query('select uid,sealed_body from '+TABLE+' where '+sql+' order by uid limit $'+(values.length+1)+(lock?' for update':''),[...values,limit]);
    return {empty:!rows.length,docs:rows.map(wrap)};
  }});
 }
 // First phase only: revoke the sealed identity and queue downstream erasure atomically.
 // The caller must deny protected sessions for tombstoned UIDs before serving new users.
 // Do not report full deletion until all downstream cleanup is confirmed.
 async function beginAccountErasure(uid){
  if(!uidOkay(uid))throw invalid();
  return driver.transaction(async tx=>{
   const row=await get(tx,uid,true);
   if(!row.exists)return {queued:false};
   const body=row.data();
   if(body.accountDeleted!==true){
    const version=Number(body.authSessionVersion??0);
    if(!Number.isSafeInteger(version)||version<0||version>=Number.MAX_SAFE_INTEGER)throw invalid();
    const redacted={accountStatus:'deleted',accountDeleted:true,isVerified:false,authSessionVersion:version+1};
    await tx.query('update '+TABLE+' set sealed_body=$2,otp_idx=null,refcode_idx=null,referrer_idx=null where uid=$1',[uid,seal(uid,redacted)]);
   }
   await tx.query('delete from yhu_auth_new_private.referral_capture_outbox where uid=$1',[uid]);
   await tx.query('insert into yhu_auth_new_private.account_erasures(uid) values($1) on conflict(uid) do nothing',[uid]);
   return {queued:true};
  });
 }
 async function checkAccountSession(uid,version){
  if(!uidOkay(uid))throw invalid();
  const row=await get(driver,uid);
  if(!row.exists)return 'invalid';
  const body=row.data();
  if(body.accountDeleted===true||body.accountStatus==='deleted')return 'deleted';
  if(body.isVerified!==true||body.accountStatus!=='active')return 'invalid';
  const stored=Number(body.authSessionVersion??0);
  return Number.isSafeInteger(stored)&&stored>=0&&stored===version?'active':'invalid';
 }
 async function finishAccountErasure(uid){
  if(!uidOkay(uid))throw invalid();
  return driver.transaction(async tx=>{
   const row=await get(tx,uid,true);
   if(!row.exists)return false;
   if(row.data().accountDeleted!==true)throw invalid();
   const {rows:[pending]}=await tx.query('select uid from yhu_auth_new_private.account_erasures where uid=$1',[uid]);
   if(!pending)throw invalid();
   const {rows:[tags]}=await tx.query('select email_idx,username_idx from '+TABLE+' where uid=$1',[uid]);
   const {rows:removedAliases}=await tx.query("delete from yhu_auth_identity_private.alias where owner='supabase' and key_version=1 and ((kind='email' and digest=$1) or (kind='username' and digest=$2)) returning kind",[tags.email_idx,tags.username_idx]);
   if(removedAliases.length!==2)throw invalid();
   await tx.query('delete from yhu_auth_new_private.account_erasures where uid=$1',[uid]);
   await tx.query('delete from '+TABLE+' where uid=$1',[uid]);
   return true;
  });
 }
 async function pendingAccountErasures(limit=8){
  if(!Number.isSafeInteger(limit)||limit<1||limit>20)throw invalid();
  const {rows}=await driver.query('select uid from yhu_auth_new_private.account_erasures order by requested_at, uid limit $1',[limit]);
  if(rows.some(r=>!uidOkay(r.uid)))throw invalid();
  return rows.map(r=>r.uid);
 }
 async function registeredReferrals(referrerUid){
  if(typeof referrerUid!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(referrerUid))throw invalid();
  const digest=tag('referredBy.referrerUid',referrerUid);
  const results=[];
  let after='';
  for(let page=0;page<51;page++){
   const {rows}=await driver.query('select uid,sealed_body from '+TABLE+' where referrer_idx=$1 and uid>$2 order by uid limit 100',[digest,after]);
   for(const row of rows){
    const user=unseal(row.uid,row.sealed_body);
    if(user.referredBy?.referrerUid!==referrerUid)throw invalid();
    if(user.accountDeleted===true||user.accountStatus==='deleted'||user.isVerified!==true)continue;
    results.push({referredUid:row.uid,referredName:user.fullName,referredUsername:user.username,
      referralCode:user.referredBy.code,capturedAt:user.referredBy.capturedAt});
   }
   if(rows.length<100)return results;
   after=rows[rows.length-1].uid;
  }
  throw invalid(); // Don't return a numerically incomplete summary.
 }
 async function ownReferral(uid){
  if(!uidOkay(uid))throw invalid();
  const row=await get(driver,uid);
  if(!row.exists)return null;
  const user=row.data();
  if(user.accountDeleted===true||user.accountStatus==='deleted'||user.isVerified!==true)return null;
  return user.universeReferral||null;
 }
 async function pendingReferralUids(){
  const {rows}=await driver.query('select uid from yhu_auth_new_private.referral_capture_outbox order by requested_at,uid limit 20');
  if(rows.some(r=>!uidOkay(r.uid)))throw invalid();
  return rows.map(r=>r.uid);
 }
 async function acknowledgeReferral(uid,expected){
  if(!uidOkay(uid)||!expected?.code||!expected?.referrerUid)throw invalid();
  return driver.transaction(async tx=>{
   const current=await get(tx,uid,true);
   if(!current.exists)return false;
   const body=current.data();
   if(body.accountDeleted===true||body.isVerified!==true||body.accountStatus!=='active'||
      body.referredBy?.referrerUid!==expected.referrerUid||body.referredBy?.code!==expected.code)return false;
   const {rows}=await tx.query('delete from yhu_auth_new_private.referral_capture_outbox where uid=$1 returning uid',[uid]);
   return rows.length===1;
  });
 }
 return Object.freeze({users:Object.freeze({...query(),doc}),beginAccountErasure,checkAccountSession,finishAccountErasure,pendingAccountErasures,registeredReferrals,ownReferral,pendingReferralUids,acknowledgeReferral,async runTransaction(fn){
  return driver.transaction(async tx=>{
   const pending=[];
   function queue(ref,data,isNew){if(ref?.[instance]!=='doc')throw invalid();pending.push({ref,data,isNew});}
   const result=await fn({async get(ref){
    if(pending.length)throw invalid();
    if(ref?.[instance]==='doc')return get(tx,ref.id,true);
    if(ref?.[instance]==='q')return ref.get(tx,true);
    throw invalid();
   },create:(ref,data)=>queue(ref,data,true),update:(ref,data)=>queue(ref,data,false)});
   for(const p of pending)await write(tx,p.ref.id,p.data,p.isNew);
   return result;
  });
 }});
}
module.exports={createYhuSealedAccountStore};

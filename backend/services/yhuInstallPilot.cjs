'use strict';
const {prepareYhuPilot}=require('./yhuPilotRuntime.cjs');
const {createYhuAccountErasure}=require('./yhuAccountErasure.cjs');
const {cancelStripeBillingBeforeAccountRemoval}=require('./yhuAccountRecurringBilling');
function makeCanonicalAccountAdapters({users,profiles,academy,mirror}={}){
 for(const [api,method] of [[users,'getByUid'],[users,'deleteByUidAndEmail'],[profiles,'deleteByUidAndEmail'],[academy,'deleteAllCoreRecordsByUserId'],[mirror,'deleteUserMirror']]){
  if(typeof api?.[method]!=='function')throw Error('YHU account repositories missing');
 }
 const checkedUid=uid=>{
  if(typeof uid!=='string'||!/^yhus-[a-z0-9-]{3,80}$/.test(uid))throw Error('Not a private-store UID');
  return uid;
 };
 const countOk=value=>Number.isSafeInteger(value?.deleted)&&value.deleted>=0&&value.skipped!==true;
 return Object.freeze({
  async lookupLegacyCanonical(uid){
   if(typeof uid!=='string'||uid.startsWith('yhus-'))return null;
   const row=await users.getByUid(uid);
   if(!row)return null;
   const data={...row.raw_data,...row.data,...row.public_meta};
   return {accountStatus:row.is_deleted===true?'deleted':row.account_status||data.accountStatus,
    accountDeleted:row.is_deleted===true||data.accountDeleted===true,isVerified:data.isVerified===true,
    email:row.email||data.email,fullName:row.full_name||data.fullName,username:row.username||data.username,universeReferral:data.universeReferral};
  },
  async verifiedReferral(uid){
   const row=await users.getByUid(checkedUid(uid));
   if(!row||row.is_deleted===true||row.account_status!=='active')return null;
   const data={...row.raw_data,...row.data,...row.public_meta};
   const r=data.referredBy;
   return data.isVerified===true&&r?.referrerUid&&r?.code
     ? {referrerUid:r.referrerUid,code:r.code}:null;
  },
  cleanup:{
   profile:async ({uid})=>countOk(await profiles.deleteByUidAndEmail({uid:checkedUid(uid)})),
   academyRecords:async ({uid})=>countOk(await academy.deleteAllCoreRecordsByUserId(checkedUid(uid))),
   mirror:async ({uid})=>(await mirror.deleteUserMirror({uid:checkedUid(uid)}))?.ok===true,
   identity:async ({uid})=>countOk(await users.deleteByUidAndEmail({uid:checkedUid(uid)}))
  }
 });
}
async function readPilotControl(client){
 const {rows:[row]}=await client.query('select enrollment_stage,ready,legacy_writes_fenced,ever_enrolled,source_generation from yhu_auth_identity_private.control where singleton');
 return row?{enrollment:row.enrollment_stage,reconciled:row.ready===true,legacyWritesFenced:row.legacy_writes_fenced===true,
  everEnrolled:row.ever_enrolled===true,sourceGeneration:row.source_generation}:null;
}
async function installYhuPilot(app,options={}){
 const env=options.env||process.env;
 if(env.YHU_AUTH_NEW_RUNTIME!=='pilot')return {mode:'off'};
 const a=makeCanonicalAccountAdapters(options);
 const pilot=await prepareYhuPilot({...options,env,readControl:readPilotControl,lookupLegacyCanonical:a.lookupLegacyCanonical,
  verifyLegacyUid:async uid=>(await a.lookupLegacyCanonical(uid))?.accountDeleted===false});
 try{
  const stopBilling=options.stopRecurringBilling || cancelStripeBillingBeforeAccountRemoval;
  const cleanup={...a.cleanup,profile:async context=>{
   if(await stopBilling(context)!==true) return false;
   if(options.deleteVerifiedBadges) await options.deleteVerifiedBadges(context.uid);
   return a.cleanup.profile(context);
  }};
  const service=createYhuAccountErasure({accounts:pilot.erasure,cleanup,clearAuthCookie:options.clearAuthCookie,onRevoked:options.onRevoked,runPending:options.runPendingErasure});
  const bound=Object.freeze({yhuNewAuthGate:pilot.gate,yhuCheckSealedAccountSession:pilot.checkAccountSession,
   yhuSealedReferralReads:pilot.referralReads,yhuAccountErasure:service});
  if(!app?.locals||Object.keys(bound).some(key=>key in app.locals))throw Error('YHU private auth already configured');
  Object.assign(app.locals,bound);
  async function reconcileReferrals(){
   let confirmed=0,deferred=0;
   for(const uid of await pilot.referralReadback.pending()){
    try{
     const seen=await a.verifiedReferral(uid);
     if(seen&&await pilot.referralReadback.acknowledge(uid,seen))confirmed++;
     else deferred++;
    }catch{deferred++;}
   }
   return {confirmed,deferred};
  }
  let draining=false;
  const timer=options.scheduleDrain===false?null:setInterval(async ()=>{
   if(draining)return;
   draining=true;
   try{await service.drain();await reconcileReferrals();}catch{ /* Retry; avoid recording identifiers or credentials. */ }
   finally{draining=false;}
  },30000);
  timer?.unref();
  return Object.freeze({mode:'pilot',reconcileReferrals,async close(){
   if(timer)clearInterval(timer);
   for(const key of Object.keys(bound))if(app.locals[key]===bound[key])delete app.locals[key];
   await pilot.close();
  }});
 }catch(e){await pilot.close();throw e;}
}
module.exports={installYhuPilot,makeCanonicalAccountAdapters,readPilotControl};

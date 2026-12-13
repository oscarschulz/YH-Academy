'use strict';
const {createYhuPrivateAuthorityRegistry}=require('./yhuPrivateAuthorityRegistry.cjs');
const {createYhuSealedAccountStore}=require('../repositories/yhuSealedAccountStore.cjs');
const {createYhuReferralDirectory}=require('./yhuReferralDirectory.cjs');
const {primaryFirestore,createYhuNewAuthGate}=require('./yhuScopedAuthGate.cjs');
const project='mxswibewphdpceelrweq';
const host='aws-0-eu-west-3.pooler.supabase.com';
const role='yhu_signup_runtime';
const bad=()=>new Error('YHU scoped auth is unavailable');
function settings(env,ca){
 if(env.YHU_AUTH_NEW_RUNTIME!=='pilot') return null;
 if(env.NODE_TLS_REJECT_UNAUTHORIZED==='0'||!ca?.includes('-----BEGIN CERTIFICATE-----')||
    !/^[a-f0-9]{64}$/.test(env.YHU_AUTH_ALIAS_KEY_HEX||'')||! /^[a-f0-9]{64}$/.test(env.YHU_AUTH_BODY_KEY_HEX||'')||
    env.YHU_AUTH_BODY_KEY_HEX===env.YHU_AUTH_ALIAS_KEY_HEX||
    typeof env.YHU_AUTH_RUNTIME_DB_PASSWORD!=='string'||env.YHU_AUTH_RUNTIME_DB_PASSWORD.length<24)throw bad();
 const email=env.YHU_AUTH_PILOT_EMAIL||'',username=env.YHU_AUTH_PILOT_USERNAME||'';
 if(email!==email.trim().toLowerCase()||email.length>100||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||! /^[a-z0-9]{3,24}$/.test(username))throw bad();
 return {email,username,connection:{host,port:5432,database:'postgres',user:role+'.'+project,password:env.YHU_AUTH_RUNTIME_DB_PASSWORD,
   ssl:{ca,servername:host,rejectUnauthorized:true},max:3,connectionTimeoutMillis:1500,idleTimeoutMillis:8000,
   query_timeout:2500,statement_timeout:1800,lock_timeout:600,application_name:'yhu-signup-runtime'}};
}
function createDriver(pool){
 return Object.freeze({query:(sql,args)=>pool.query(sql,args),async transaction(fn){
  const client=await pool.connect();
  let discard=false;
  try{
   await client.query('BEGIN');
   const result=await fn({query:(sql,args)=>client.query(sql,args)});
   await client.query('COMMIT');
   return result;
  }catch(e){
   try{await client.query('ROLLBACK');}catch{discard=true;}
   throw e;
  }finally{client.release(discard);}
 }});
}
async function prepareYhuPilot({env=process.env,ca,makePool,handlers,referrals,verifyLegacyUid,readControl,lookupLegacyCanonical}={}){
 const c=settings(env,ca);
 if(!c)return {mode:'off'};
 if(typeof verifyLegacyUid!=='function'||typeof lookupLegacyCanonical!=='function'||typeof readControl!=='function'||!handlers||typeof referrals?.doc!=='function')throw bad();
 const pool=(makePool||((opts)=>new (require('pg').Pool)(opts)))(c.connection);
 pool.on?.('error',()=>{});
 try{
  const out=await pool.query("select current_user=$1 as role_ok, coalesce((select ssl from pg_catalog.pg_stat_ssl where pid=pg_backend_pid()),false) as tls, not rolbypassrls and not rolsuper as scoped from pg_catalog.pg_roles where rolname=current_user",[role]);
  const r=out.rows[0];
  if(r?.role_ok!==true||r.tls!==true||r.scoped!==true)throw bad();
  const driver=createDriver(pool);
  const pilot=({email,username})=>email===c.email&&username===c.username;
  const control=async(client=driver)=>{const x=await readControl(client); if(!['pilot','paused'].includes(x?.enrollment))throw bad();return x;};
  const registryKey=Buffer.from(env.YHU_AUTH_ALIAS_KEY_HEX,'hex');
  const registry=createYhuPrivateAuthorityRegistry({driver,key:registryKey,verifyLegacyUid,
    allowNewClaim:async (args,tx)=>{const x=await control(tx);return x.enrollment==='pilot'&&x.reconciled===true&&x.legacyWritesFenced===true&&x.sourceGeneration===args.generation&&pilot(args);}});
  const accounts=createYhuSealedAccountStore(driver,{encryptionKey:Buffer.from(env.YHU_AUTH_BODY_KEY_HEX,'hex'),registryKey,claim:registry.claim});
  const referralDirectory=createYhuReferralDirectory({driver,accounts,lookupLegacyCanonical,key:registryKey});
  const gate=createYhuNewAuthGate({handlers,primary:primaryFirestore({accounts,referrals,referralDirectory}),registry,readControl:control,allowPilotSignup:pilot});
  return Object.freeze({mode:'pilot',gate,erasure:Object.freeze({beginAccountErasure:accounts.beginAccountErasure,finishAccountErasure:accounts.finishAccountErasure,
    pendingAccountErasures:accounts.pendingAccountErasures}),
    referralReadback:Object.freeze({pending:accounts.pendingReferralUids,acknowledge:accounts.acknowledgeReferral}),checkAccountSession:accounts.checkAccountSession,referralReads:Object.freeze({own:accounts.ownReferral,list:accounts.registeredReferrals}),close:()=>pool.end()});
 }catch{
  try{await pool.end();}catch{}
  throw bad();
 }
}
module.exports={prepareYhuPilot,createDriver};

'use strict';
const { createHash } = require('node:crypto');
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY = /^[a-f0-9]{64}$/;
const IDLE_MS = 180 * 86400000;
const FRESH_SECONDS = 300;
const TABLE = 'yhu_native_sessions';
const digest = (id, key) => createHash('sha256').update(id + ':' + key).digest('hex');
const version = value => Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : 0;
const credentials = body => ID.test(String(body?.id || '')) && KEY.test(String(body?.key || ''));
function publicClaims(user) {
  const id = String(user?.id || '').trim();
  if (!id || id === 'local-superdev') return null;
  const out = { id, firebaseUid: id, authSessionVersion: version(user.authSessionVersion) };
  for (const key of ['email','name','username','displayName','avatar']) {
    if (typeof user[key] === 'string' && user[key].length <= 1200) out[key] = user[key];
  }
  return out;
}
function createRepo(db) {
  async function result(query) {
    const {data,error} = await query;
    if (error) throw Error('Native session store unavailable');
    return data;
  }
  return {
    insert: row => result(db.from(TABLE).insert(row)),
    get: (id, hash, now) => result(db.from(TABLE).select('id,uid,account_id,auth_session_version,refresh_hash,previous_hash,expires_at').eq('id',id).eq('refresh_hash',hash).gt('expires_at',now).maybeSingle()),
    rotate: (id, hash, next, now, expires) => result(db.from(TABLE).update({refresh_hash:next,previous_hash:hash,expires_at:expires,updated_at:now}).eq('id',id).eq('refresh_hash',hash).gt('expires_at',now).select('id').maybeSingle()),
    recover: (id, previous, next, now, expires) => result(db.from(TABLE).update({expires_at:expires,updated_at:now}).eq('id',id).eq('refresh_hash',next).eq('previous_hash',previous).gt('expires_at',now).select('id').maybeSingle()),
    revoke: (id, hash) => result(db.from(TABLE).delete().eq('id',id).eq('refresh_hash',hash))
  };
}
function createHandlers({repo,auth,sign,profile=async(uid)=>({id:uid,accountId:uid}),now=Date.now,accessExpiry='30d'}) {
  const timestamp = () => new Date(now()).toISOString();
  const expires = () => new Date(now()+IDLE_MS).toISOString();
  const reply = (res,status,code,extra={}) => res.status(status).json({success:status===200,code,...extra});
  const noCache = res => res.setHeader('Cache-Control','no-store');
  const safe = fn => async (req,res) => {
    noCache(res);
    try { await fn(req,res); } catch (_) {
      if (!res.headersSent) reply(res,503,'native_session_unavailable');
    }
  };
  // Enrollment requires a recently authenticated account, not just an old bearer token.
  const enroll = safe(async (req,res) => {
    const {id,key} = req.body || {};
    const claims = publicClaims(req.user);
    const issued = Number(req.user?.iat);
    const age = Math.floor(now()/1000)-issued;
    if (!credentials(req.body) || !claims || !req.header('Authorization')) return reply(res,400,'native_session_invalid');
    if (!Number.isFinite(issued) || age < -10 || age > FRESH_SECONDS) return reply(res,409,'native_session_sign_in_required');
    const account=await profile(claims.id);
    if(!account||account.id!==claims.id||!account.accountId)return reply(res,401,'native_session_invalid');
    const hash=digest(id,key);
    try { await repo.insert({id,uid:claims.id,account_id:account.accountId,auth_session_version:claims.authSessionVersion,refresh_hash:hash,expires_at:expires(),updated_at:timestamp()}); }
    catch (error) {
      const existing=await repo.get(id,hash,timestamp());
      if (!existing || existing.uid!==claims.id || existing.account_id!==account.accountId || version(existing.auth_session_version)!==claims.authSessionVersion) throw error;
    }
    return reply(res,200,'native_session_enrolled');
  });
  const refresh = safe(async (req,res) => {
    const {id,key,nextKey} = req.body || {};
    if (!credentials(req.body) || !KEY.test(String(nextKey || '')) || key===nextKey) return reply(res,400,'native_session_invalid');
    const hash=digest(id,key);
    const nextHash=digest(id,nextKey);
    let row=await repo.get(id,hash,timestamp());
    let recovering=false;
    if (!row) {
      row=await repo.get(id,nextHash,timestamp());
      if (!row || row.previous_hash!==hash) return reply(res,401,'native_session_invalid');
      recovering=true;
    }
    const claims=publicClaims({id:row?.uid,authSessionVersion:row?.auth_session_version});
    if (!row || !claims) return reply(res,401,'native_session_invalid');
    // Reuse the existing account/disabled/deleted/password-version checks. The
    // short internal JWT is never sent to the device or recorded in logs.
    const oldHeader=req.headers.authorization;
    req.headers.authorization='Bearer '+sign(claims,'60s');
    let authorized=false;
    try { await auth(req,res,()=>{authorized=true;}); }
    finally { if (oldHeader===undefined) delete req.headers.authorization; else req.headers.authorization=oldHeader; }
    if (!authorized || res.headersSent) return;
    if (req.user?.id!==claims.id || version(req.user.authSessionVersion)!==claims.authSessionVersion) return reply(res,401,'native_session_invalid');
    const current=await profile(claims.id);
    if (!current || current.id!==claims.id || !current.accountId || current.accountId!==row.account_id) return reply(res,401,'native_session_invalid');
    const accessClaims=publicClaims({...current,id:claims.id,authSessionVersion:claims.authSessionVersion});
    if (!accessClaims) return reply(res,401,'native_session_invalid');
    const changed=recovering ? await repo.recover(id,hash,nextHash,timestamp(),expires()) : await repo.rotate(id,hash,nextHash,timestamp(),expires());
    if (!changed) return reply(res,401,'native_session_invalid');
    // Access token remains finite and follows existing account security policy.
    return reply(res,200,'native_session_renewed',{token:sign(accessClaims,accessExpiry)});
  });
  const revoke = safe(async (req,res) => {
    if (!credentials(req.body)) return reply(res,400,'native_session_invalid');
    await repo.revoke(req.body.id,digest(req.body.id,req.body.key));
    return reply(res,200,'native_session_revoked');
  });
  return {enroll,refresh,revoke};
}
function makeHandlers(auth) {
  const { yhuSupabaseAdmin } = require('../config/supabaseAdmin');
  const jwt=require('jsonwebtoken');
  const {getByUid}=require('../backend/repositories/yhuUsersSupabaseRepo');
  const profile=async uid=>{
    const row=await getByUid(uid);
    if(!row)return null;
    const data={...row.raw_data,...row.data,...row.public_meta};
    const name=row.full_name||row.display_name||data.fullName||data.name||'';
    const avatar=data.avatar||data.profilePhoto||data.photoURL||'';
    return {id:uid,accountId:row.id,email:row.email||data.email||'',username:row.username||data.username||'',name,displayName:row.display_name||name,
      avatar:typeof avatar==='string'&&!avatar.startsWith('data:image/')&&avatar.length<=1200?avatar:''};
  };
  return createHandlers({repo:createRepo(yhuSupabaseAdmin),auth,profile,accessExpiry:process.env.AUTH_SESSION_EXPIRES_IN||'30d',sign:(claims,expiresIn)=>jwt.sign(claims,process.env.JWT_SECRET,{expiresIn})});
}
module.exports={makeHandlers,createHandlers,createRepo,digest,IDLE_MS};

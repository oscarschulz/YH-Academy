'use strict';
const test=require('node:test'), assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {createHandlers,digest,IDLE_MS}=require('../controllers/nativeSessionControllers');
const ID='a6a0a81f-aac9-4c27-a2c1-53eb45ef88ba', K='a'.repeat(64), N='b'.repeat(64), X='c'.repeat(64), Y='d'.repeat(64);
function fixture(){
  let row=null, now=Date.now(), accountVersion=3, available=true, deleted=false;
  const repo={
    insert: async r=>{if(row) throw Error('duplicate');row={...r};},
    get: async(id,hash,stamp)=>row?.id===id&&row.refresh_hash===hash&&row.expires_at>stamp?{...row}:null,
    rotate: async(id,hash,next,stamp,expires)=>{if(row?.id!==id||row.refresh_hash!==hash||row.expires_at<=stamp)return null;Object.assign(row,{refresh_hash:next,previous_hash:hash,expires_at:expires});return {id};},
    recover: async(id,prev,next,stamp,expires)=>{if(row?.id!==id||row.refresh_hash!==next||row.previous_hash!==prev||row.expires_at<=stamp)return null;row.expires_at=expires;return {id};},
    revoke: async(id,hash)=>{if(row?.id===id&&row.refresh_hash===hash)row=null;}
  };
  const sign=(claims,expiresIn)=>JSON.stringify({claims,expiresIn});
  const auth=async(req,res,next)=>{
    if(!available)return res.status(503).json({});
    if(deleted)return res.status(410).json({});
    const {claims}=JSON.parse(req.headers.authorization.slice(7));
    if(claims.authSessionVersion!==accountVersion)return res.status(401).json({});
    req.user=claims;next();
  };
  const handlers=createHandlers({repo,auth,sign,now:()=>now,accessExpiry:'2d'});
  async function call(method,body,extra={}){
    const req={body,headers:{authorization:'Bearer fresh'},header(name){return this.headers[name.toLowerCase()];},user:{id:'qa-user',iat:Math.floor(now/1000),authSessionVersion:3},...extra};
    const res={code:0,payload:null,headersSent:false,setHeader(){},status(code){this.code=code;return this;},json(value){this.payload=value;this.headersSent=true;return this;}};
    await handlers[method](req,res);return res;
  }
  return {call, row:()=>row, advance:ms=>now+=ms, invalidate:()=>accountVersion++, unavailable:()=>available=false, remove:()=>deleted=true};
}
test('fresh authenticated enrollment hashes credential, idempotent retry',async()=>{
  const f=fixture();assert.equal((await f.call('enroll',{id:ID,key:K})).code,200);
  assert.equal(f.row().refresh_hash,digest(ID,K));assert.ok(!JSON.stringify(f.row()).includes(K));
  assert.equal((await f.call('enroll',{id:ID,key:K})).code,200);
});
test('old, unauthenticated, malformed and dev credentials rejected',async()=>{
  const f=fixture();assert.equal((await f.call('enroll',{id:ID,key:K},{user:{id:'qa-user',iat:0}})).code,409);
  assert.equal((await f.call('enroll',{id:ID,key:K},{headers:{}})).code,400);
  assert.equal((await f.call('enroll',{id:ID,key:'bad'})).code,400);
  assert.equal((await f.call('enroll',{id:ID,key:K},{user:{id:'local-superdev',iat:Math.floor(Date.now()/1000)}})).code,400);
  assert.equal(f.row(),null);
});
test('rotation gives finite configured access token, rejects old-key replay',async()=>{
  const f=fixture();await f.call('enroll',{id:ID,key:K});
  const response=await f.call('refresh',{id:ID,key:K,nextKey:N});assert.equal(response.code,200);
  assert.equal(JSON.parse(response.payload.token).expiresIn,'2d');
  assert.equal(JSON.parse(response.payload.token).claims.id,'qa-user');
  assert.equal(f.row().refresh_hash,digest(ID,N));
  assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:X})).code,401);
  assert.equal((await f.call('refresh',{id:ID,key:X,nextKey:N})).code,401);
});
test('network loss recovery requires both exact previous and current secret',async()=>{
  const f=fixture();await f.call('enroll',{id:ID,key:K});
  await f.call('refresh',{id:ID,key:K,nextKey:N});
  assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,200);
  assert.equal((await f.call('refresh',{id:ID,key:N,nextKey:X})).code,200);
  assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,401);
});
test('old access expired but enrolled session renews and rolls idle date',async()=>{
  const f=fixture();await f.call('enroll',{id:ID,key:K});
  const expiry=f.row().expires_at;f.advance(60*86400000);
  assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,200);
  assert.ok(f.row().expires_at>expiry);
});
test('expiry, password revocation, disabled/deleted user and logout reject renewal',async()=>{
  let f=fixture();await f.call('enroll',{id:ID,key:K});f.advance(IDLE_MS+1000);assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,401);
  f=fixture();await f.call('enroll',{id:ID,key:K});f.invalidate();assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,401);
  f=fixture();await f.call('enroll',{id:ID,key:K});f.remove();assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,410);
  f=fixture();await f.call('enroll',{id:ID,key:K});await f.call('revoke',{id:ID,key:K});assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,401);
});
test('temporary auth authority outage preserves refresh credential',async()=>{
  const f=fixture();await f.call('enroll',{id:ID,key:K});f.unavailable();
  assert.equal((await f.call('refresh',{id:ID,key:K,nextKey:N})).code,503);assert.equal(f.row().refresh_hash,digest(ID,K));
});
test('concurrent rotating requests cannot both consume same secret',async()=>{
  const f=fixture();await f.call('enroll',{id:ID,key:K});
  const results=await Promise.all([f.call('refresh',{id:ID,key:K,nextKey:N}),f.call('refresh',{id:ID,key:K,nextKey:X})]);
  assert.deepEqual(results.map(r=>r.code).sort(),[200,401]);
});
const source=fs.readFileSync(path.join(__dirname,'../mobile-src/js/yh-native-persistent.js'),'utf8');
const token=(id='qa-user',age=60*86400,left=-10)=>'e30.'+Buffer.from(JSON.stringify({id,iat:Math.floor(Date.now()/1000)-age,exp:Math.floor(Date.now()/1000)+left})).toString('base64url')+'.signature';
function browser({platform='ios',state='ready',renewal='renewed',initial=token()}={}){
  const next=token('qa-user',0,86400*30), calls=[];
  const storage=()=>{const data=new Map([['yh_token',initial],['token',initial]]);return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};};
  const localStorage=storage(),sessionStorage=storage();
  const plugin={
    status:async()=>({status:state}),
    renew:async()=>{calls.push('renew');return {status:renewal,token:next};},
    enroll:async()=>{calls.push('enroll');return {status:'ready'};},
    revoke:async()=>{calls.push('revoke');return {status:'revoked'};}
  };
  const window={Capacitor:{getPlatform:()=>platform,Plugins:{YHUPersistentSession:plugin}},location:{href:'capacitor://localhost/'},fetch:async(url,options)=>{calls.push({url,auth:new Headers(options?.headers).get('Authorization')});return {ok:true};}};
  vm.runInNewContext(source,{window,localStorage,sessionStorage,Headers,Request,URL,atob,setTimeout,clearTimeout,Date});
  const request=(bearer=initial,path='/api/universe/profile')=>window.fetch(path,{headers:{Authorization:'Bearer '+bearer}});
  return {window,localStorage,sessionStorage,request,calls,next,initial};
}
test('iOS renews expired login before profile fetch and persists new token',async()=>{
  const b=browser();await b.request();assert.equal(b.localStorage.getItem('yh_token'),b.next);assert.equal(b.sessionStorage.getItem('token'),b.next);
  assert.equal(b.calls[0],'renew');assert.equal(b.calls[1].auth,'Bearer '+b.next);
  await b.request();assert.equal(b.calls.at(-1).auth,'Bearer '+b.next);
});
test('offline expired session does not issue request with expired token',async()=>{
  const b=browser({renewal:'transient'});await assert.rejects(b.request(),/temporarily unavailable/);
  assert.equal(b.localStorage.getItem('yh_token'),b.initial);assert.deepEqual(b.calls,['renew']);
});
test('existing valid login enrolls in background only when fresh',async()=>{
  const b=browser({state:'missing',initial:token('qa-user',0,86400*30)});await b.request();await new Promise(r=>setImmediate(r));assert.ok(b.calls.includes('enroll'));
  const old=browser({state:'missing',initial:token('qa-user',86400,86400*29)});await old.request();await new Promise(r=>setImmediate(r));assert.ok(!old.calls.includes('enroll'));
});
test('logout revokes native session and does not change web',async()=>{
  const b=browser();await b.window.fetch('/api/logout',{method:'POST'});assert.equal(b.calls[0],'revoke');
  const web=browser({platform:'web'});await web.request();assert.ok(!web.calls.includes('renew'));assert.equal(web.localStorage.getItem('yh_token'),web.initial);
});
test('external URL not intercepted and simultaneous native requests reuse renewal',async()=>{
  const b=browser();await b.request(b.initial,'https://example.org/api/profile');assert.equal(b.calls[0].url,'https://example.org/api/profile');
  await Promise.all([b.request(),b.request()]);assert.equal(b.calls.filter(x=>x==='renew').length,1);
});

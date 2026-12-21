(function () {
  'use strict';
  if (window.Capacitor?.getPlatform?.() !== 'ios') return;
  const plugin=window.Capacitor.Plugins?.YHUPersistentSession;
  if (!plugin) return;
  const fetchBase=window.fetch.bind(window);
  const ORIGIN='https://www.younghustlersuniverse.com';
  const DAY=86400;
  let epoch=0, revoked=false, task=null, checkedToken='', checkedUntil=0, lastRotation=null;
  const now=()=>Math.floor(Date.now()/1000);
  function payload(token) {
    try {
      const encoded=token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      const value=JSON.parse(atob(encoded.padEnd(Math.ceil(encoded.length/4)*4,'=')));
      return typeof value.id==='string' && Number.isFinite(value.exp) && Number.isFinite(value.iat) ? value : null;
    } catch (_) { return null; }
  }
  function stored() {
    try { return String(sessionStorage.getItem('yh_token')||localStorage.getItem('yh_token')||sessionStorage.getItem('token')||localStorage.getItem('token')||'').trim(); }
    catch (_) { return ''; }
  }
  function replaceToken(oldToken,newToken) {
    if (stored()!==oldToken) return false;
    for (const store of [localStorage,sessionStorage]) {
      store.setItem('yh_token',newToken);
      store.setItem('token',newToken);
    }
    return true;
  }
  const timeoutResult=(promise,ms)=>new Promise(resolve=>{
    let ended=false;
    const finish=value=>{if(!ended){ended=true;clearTimeout(timer);resolve(value);}};
    const timer=setTimeout(()=>finish({status:'transient'}),ms);
    Promise.resolve(promise).then(finish,()=>finish({status:'transient'}));
  });
  async function operate(token,claims,started) {
    let result;
    const status=await plugin.status({uid:claims.id});
    if (started!==epoch || revoked || stored()!==token) return {status:'cancelled'};
    if (status.status==='missing') {
      // Require fresh sign-in for long-lived enrollment rather than converting
      // an old bearer credential into a long-lived one.
      if (now()-claims.iat>300) return {status:'missing'};
      result=await plugin.enroll({uid:claims.id,token});
    } else if (status.status==='ready'||status.status==='pending') {
      // Renew once per day while active, ahead of the finite access token's expiry.
      if (claims.iat>now()-DAY && claims.exp>now()+7*DAY && status.status==='ready') return {status:'ready'};
      result=await plugin.renew({uid:claims.id});
    } else {
      return {status:'transient'};
    }
    if (started!==epoch || revoked || stored()!==token) return {status:'cancelled'};
    if (result.status==='renewed') {
      const next=payload(result.token||'');
      if (!next || next.id!==claims.id || next.exp<=now() || !replaceToken(token,result.token)) return {status:'cancelled'};
      lastRotation={oldToken:token,newToken:result.token};
      checkedToken=result.token; checkedUntil=now()+60;
      return {status:'renewed',token:result.token};
    }
    return result;
  }
  async function prepare(token) {
    const claims=payload(token);
    if (!claims || stored()!==token) return token;
    if (revoked) return token;
    const remaining=claims.exp-now();
    if (checkedToken===token && checkedUntil>now() && remaining>0) return token;
    if (!task || task.token!==token) {
      const started=epoch;
      const entry={token,promise:null};
      entry.promise=operate(token,claims,started).catch(()=>({status:'transient'})).then(result=>{
        if (task===entry) task=null;
        if (started===epoch && !revoked && stored()===token) {
          checkedToken=token;
          checkedUntil=now()+(result.status==='transient'?15:60);
        }
        return result;
      });
      task=entry;
    }
    // Never hold the UI for a routine refresh while its current token is valid.
    // Once nearly expired, wait briefly to update before issuing the API request.
    if (remaining>60) return token;
    const result=await timeoutResult(task.promise,10000);
    if (result.status==='renewed') return result.token;
    if (result.status==='cancelled'||revoked) throw new Error('Session changed');
    if (result.status==='transient' && remaining<=0) throw new TypeError('Session renewal temporarily unavailable');
    return token;
  }
  function forget() {
    epoch++; revoked=true; task=null; checkedToken=''; checkedUntil=0; lastRotation=null;
    return timeoutResult(Promise.resolve().then(()=>plugin.revoke()),3000);
  }
  function resumeAfterLogin() {
    epoch++; revoked=false; task=null; checkedToken=''; checkedUntil=0; lastRotation=null;
  }
  function appApiPath(input) {
    try {
      const raw=typeof input==='string'?input:input instanceof URL?input.href:input.url;
      const u=new URL(raw,window.location.href);
      if (u.origin===ORIGIN || (u.protocol==='capacitor:' && u.hostname==='localhost')) {
        return u.pathname.startsWith('/api/')?u.pathname:'';
      }
    } catch (_) {}
    return '';
  }
  window.fetch=async function(input,options) {
    const path=appApiPath(input);
    if (!path) return fetchBase(input,options);
    if (path==='/api/logout') {
      await forget();
      return fetchBase(input,options);
    }
    // Login itself uses the unchanged shared web backend. Re-enable enrollment
    // only after the caller stores a newly authenticated token.
    if (path==='/api/login'||path==='/api/verify-otp') {
      const response=await fetchBase(input,options);
      if(response.ok) resumeAfterLogin();
      return response;
    }
    const headers=new Headers(options?.headers || (typeof Request!=='undefined' && input instanceof Request ? input.headers : undefined));
    const bearer=headers.get('Authorization');
    if (!bearer || !bearer.startsWith('Bearer ')) return fetchBase(input,options);
    let token=bearer.slice(7).trim();
    if (lastRotation?.oldToken===token && lastRotation.newToken===stored()) {
      token=lastRotation.newToken;
      headers.set('Authorization','Bearer '+token);
    }
    if (token!==stored()) return fetchBase(input,options);
    const started=epoch;
    const next=await prepare(token);
    if (started!==epoch||revoked) throw new Error('Session changed');
    if (next!==token) headers.set('Authorization','Bearer '+next);
    return fetchBase(input,{...options,headers});
  };
  window.YHUPersistentSession={forget,resumeAfterLogin,prepare};
})();

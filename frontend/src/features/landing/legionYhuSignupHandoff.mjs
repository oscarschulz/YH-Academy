const fragment='#rr_yhu_signup=';
const storageKey='yhu.legion.signup.v1';
const ttl=24*60*60*1000;
const tokenShape=x=>typeof x==='string'&&x.length<=800&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(x);

function load(browser,now){
  try {
    const record=JSON.parse(browser.sessionStorage.getItem(storageKey)||'null');
    if(record&&tokenShape(record.token)&&Number.isSafeInteger(record.at)&&now>=record.at&&now-record.at<ttl) return record.token;
    browser.sessionStorage.removeItem(storageKey);
  } catch { /* Storage is optional; never block YHU registration. */ }
  return '';
}

export function captureYhuLegionSignup(browser,enabled,now=Date.now()){
  const {location,history}=browser;
  if(location.pathname!=='/'||!location.hash.startsWith(fragment))return;
  const token=location.hash.slice(fragment.length);
  try { history.replaceState(history.state,'',location.pathname+location.search); } catch {}
  if(enabled!==true||!tokenShape(token)||load(browser,now))return;
  try { browser.sessionStorage.setItem(storageKey,JSON.stringify({token,at:now})); } catch {}
}

export function yhuLegionSignupPayload(browser,enabled,now=Date.now()){
  if(enabled!==true)return {};
  const token=load(browser,now);
  return token?{legionYhuSignupHandoff:token}:{};
}

export function clearYhuLegionSignup(browser){
  try { browser.sessionStorage.removeItem(storageKey); } catch {}
}

'use strict';
const test=require('node:test'), assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..'),stage=path.join(root,'yhu-mobile.fixture');
const files=new Map();
const source=fs.readFileSync(path.join(root,'YHUApp/YHUApp/prepare-mobile-polish.cjs'),'utf8');
const real=(target)=>path.join(root,path.relative(stage,target));
const mockFs={readFileSync(target,encoding){return files.has(target)?files.get(target):fs.readFileSync(real(target),encoding);},writeFileSync(target,value){files.set(target,value);}};
const focus=source.slice(0,source.indexOf("const phone ="))+source.slice(source.indexOf('// All app toasts use the full available'),source.indexOf('// iPhone Support modal uses'));
vm.runInNewContext(focus,{require:name=>name==='node:fs'?mockFs:require(name),process:{argv:['node','stage',stage]}});
const transformed=name=>files.get(path.join(stage,'frontend/src',name));
const jsx=transformed('app/YhuToast.jsx'),css=transformed('app/YhuToast.css'),badge=transformed('features/settings/BadgeCheckoutSelection.css'),settings=transformed('features/settings/SettingsWorkspace.jsx');
const fitSource=jsx.match(/const fit = \(\) => \{[\s\S]*?\n    \}/)?.[0];
assert.ok(fitSource,'Extracted real staged fit function');
test('entire shared toast uses a full-width grid track and content-sized card',()=>{
 assert.match(css,/grid-template-columns: minmax\(0, 1fr\)/);assert.match(css,/inline-size: max-content/);assert.match(css,/max-inline-size: min\(100%, 40rem\)/);assert.match(css,/\.yhu-toast-copy \{[\s\S]*?overflow: visible/);
 assert.doesNotMatch(css,/text-overflow:\s*ellipsis/);assert.ok(jsx.includes("trim().replace(/[.]+$/, '')"));
});
function fit(width,letters,style={}){
 const copy={style,clientWidth:width,get scrollWidth(){return this.style.whiteSpace==='normal'?width:Math.ceil(letters*parseFloat(this.style.fontSize||14)*.62);}};
 vm.runInNewContext(fitSource+'\nfit()', {copy});return copy.style;
}
test('short message stays full size on narrow viewport',()=>{const x=fit(245,18);assert.equal(x.whiteSpace,'nowrap');assert.equal(x.fontSize,'14px');});
test('medium message shrinks only until it fits, with a readable lower bound',()=>{const x=fit(245,31);assert.equal(x.whiteSpace,'nowrap');assert.ok(parseFloat(x.fontSize)>=12&&parseFloat(x.fontSize)<14);});
test('long and unbroken text wraps rather than truncates; resize resets previous wrapping',()=>{const x=fit(180,120);assert.equal(x.whiteSpace,'normal');assert.equal(x.overflowWrap,'anywhere');assert.equal(x.fontSize,'14px');const y=fit(340,18,x);assert.equal(y.whiteSpace,'nowrap');assert.equal(y.overflowWrap,'normal');});
test('native purchase modal matches Account Settings height, bounded by safe areas and scrollable',()=>{
 assert.match(settings,/data-yhu-native-badge-checkout=\{(?:nativeStoreBadge|nativeIosBadge) \? "true" : undefined\}/);
 assert.match(badge,/padding-block: max\(8px, env\(safe-area-inset-top, 0px\)\) max\(8px, env\(safe-area-inset-bottom, 0px\)\)/);
 assert.match(badge,/height: var\(--yhu-native-settings-height, auto\); min-height: 0; max-height: 100%/);assert.match(settings,/ref=\{nativeSettingsCardRef\}/);assert.match(settings,/settingsCard\.getBoundingClientRect\(\)\.height/);assert.match(settings,/ResizeObserver\(measure\)/);assert.match(settings,/"--yhu-native-settings-height": nativeSettingsHeight \+ "px"/);assert.match(badge,/overflow-y: auto/);
 assert.match(settings,/Continue with Apple/);assert.match(settings,/Restore Purchases/);assert.match(settings,/Apple Standard EULA/);
});
test('native badge hero uses a compact title row and an independent full-width summary without changing checkout content',()=>{
 const start=settings.indexOf('className="yh-badge-avail-hero"');
 const end=settings.indexOf('className="yh-badge-payment-head"',start);
 assert.ok(start>=0&&end>start);
 const hero=settings.slice(start,end);
 const shared=fs.readFileSync(path.join(root,'frontend/src/styles/global/style.css'),'utf8');
 assert.match(hero,/className="yh-badge-avail-title"[\s\S]*?badgePlan\.name[\s\S]*?<\/h3>\s*<\/div>\s*<p className="yh-badge-avail-summary">\s*\{badgePlan\.summary\}/);
 assert.equal((hero.match(/badgePlan\.summary/g)||[]).length,1);
 assert.match(shared,/grid-template-columns: 48px minmax\(0, 1fr\)/);
 assert.match(shared,/\.yh-badge-avail-summary \{[\s\S]*?grid-column: 1 \/ -1/);
 assert.match(shared,/padding-inline-end: 0/);
 assert.match(shared,/overflow-wrap: anywhere/);
 assert.doesNotMatch(shared,/\.yh-badge-avail-summary \{[^}]*?(?:text-overflow|line-clamp|display:\s*none)/);
 assert.match(settings,/Monthly Subscription/);assert.match(settings,/Lifetime Access/);
});
if(process.argv.includes('--serve')){
 const global=fs.readFileSync(path.join(root,'frontend/src/styles/global/style.css'),'utf8').replace(/\r\n/g,'\n');const begin=global.indexOf('/* =========================================================\n   DASHBOARD VERIFIED BADGE AVAILMENT MODAL');const end=global.indexOf('/* =========================================================\n   DASHBOARD VERIFIED BADGE PAYMENT METHOD STEP',begin);assert.ok(begin>=0&&end>begin);
 const badgeBase=global.slice(begin,end);
 const variants=[{w:320,h:568},{w:375,h:667},{w:390,h:844},{w:430,h:932},{w:810,h:1080}];
 const fixture=(v)=>'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0; height:100%; background:#141414; color:white; font:16px Arial; --yhu-web-surface:#151515;--yhu-web-edge:#777;--yhu-web-text:white;--yhu-web-success:#8cdaac;--yhu-web-gold-edge:linear-gradient(#ba9348,#ba9348);--yhu-web-shadow:none;--yhu-web-body-font:Arial;--yhu-web-overlay:#0009;}'+badgeBase+badge+css+'</style></head><body><div class="yh-badge-avail-modal is-open" data-yhu-native-badge-checkout="true"><div class="yh-badge-avail-backdrop"></div><div class="yh-badge-avail-card"><h2>Federation Verified Badge</h2><h3>Choose billing option</h3>'+Array.from({length:3},(_,i)=>'<div style="padding:28px;border:1px solid #bc964c;border-radius:12px;margin:10px 0"><h3>'+['Monthly Subscription','One-Time Access','Lifetime Access'][i]+'</h3><p>One payment for permanent access.</p><b>$28.12</b></div>').join('')+'<h3>App Store Purchase</h3><p>The displayed price will be charged to your Apple Account.</p><p>Terms · Privacy · Apple Standard EULA</p><button>Cancel</button><button>Continue with Apple</button><button id="restore">Restore Purchases</button></div></div><div class="yhu-toast-layer"><div class="yhu-toast-card" data-tone="success"><span class="yhu-toast-mark">✓</span><span class="yhu-toast-copy">Settings refreshed</span></div></div><script>window.addEventListener("load",()=>{const copy=document.querySelector(".yhu-toast-copy");'+fitSource+';const card=document.querySelector(".yhu-toast-card"),modal=document.querySelector(".yh-badge-avail-modal"),panel=document.querySelector(".yh-badge-avail-card"),results=[];for(const text of ["Settings refreshed","Referral data refreshed","Subscriptions and payment settings refreshed successfully","A very long toast message for smaller iPhones with every word visible, no truncation even when wrapping","LongUnbrokenMessage".repeat(12)]){copy.textContent=text;fit();const r=card.getBoundingClientRect();results.push(copy.scrollWidth<=copy.clientWidth+1&&r.left>=0&&r.right<=innerWidth+1&&(text!=="Settings refreshed"||copy.style.whiteSpace==="nowrap"));}const p=panel.getBoundingClientRect(),m=modal.getBoundingClientRect();panel.scrollTop=panel.scrollHeight;const restore=document.getElementById("restore").getBoundingClientRect();const modalOK=p.top>=m.top+7&&p.bottom<=m.bottom-7&&restore.bottom<=p.bottom+1;parent.postMessage({viewport:innerWidth+"x"+innerHeight,toast:results.every(Boolean),modal:modalOK},"*")});</script></body></html>';
 const port=17932;
 const server=require('node:http').createServer((req,res)=>{
  res.setHeader('Content-Type','text/html; charset=utf-8');
  if(req.url.startsWith('/fixture/')){
    const n=Number(req.url.split('/').at(-1));res.end(fixture(variants[n]||variants[0]));return;
  }
  res.end('<!doctype html><title>YHU iOS toast and checkout QA</title><h1>YHU iOS layout QA</h1><div id="results">Waiting for results</div><script>const logs=[];addEventListener("message",e=>{if(e.origin!==location.origin)return;const x=e.data;if(!x||typeof x.viewport!=="string"||typeof x.toast!=="boolean"||typeof x.modal!=="boolean")return;logs.push(x.viewport+" toast "+(x.toast?"PASS":"FAIL")+" modal "+(x.modal?"PASS":"FAIL"));document.getElementById("results").innerText=logs.join("\\n")});</script>'+variants.map((v,i)=>'<iframe title="'+v.w+'x'+v.h+'" style="width:'+v.w+'px;height:'+v.h+'px;border:1px solid #888;" src="/fixture/'+i+'"></iframe>').join(''));
 });
 server.listen(port,'127.0.0.1',()=>console.log('QA fixture: http://127.0.0.1:'+port));
}

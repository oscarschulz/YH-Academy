'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const repo=path.resolve(__dirname,'..');
const stage=process.env.YHU_LAYOUT_NATIVE_STAGE;
const webCss=fs.readFileSync(path.join(repo,'frontend/src/styles/global/style.css'),'utf8');
const componentCss=fs.readFileSync(path.join(repo,'frontend/src/features/settings/BadgeCheckoutSelection.css'),'utf8');
const appearance=fs.readFileSync(path.join(repo,'frontend/src/app/WebAppearance.css'),'utf8').replace(/url\("\/fonts\/yhu\/([^"]+)"\)/g,(_,name)=>'url("data:font/ttf;base64,'+fs.readFileSync(path.join(repo,'frontend/web-public/fonts/yhu',name)).toString('base64')+'")');
const asset=code=>'data:image/png;base64,'+fs.readFileSync(path.join(repo,'frontend/public/images',code.toLowerCase()+' badge.png')).toString('base64');
const meta=fs.readFileSync(path.join(repo,'frontend/src/features/settings/settingsUtils.js'),'utf8');
const badges=[['Academy','YHA','For approved Academy members who want the YHA verification symbol on their public YH Universe profile, plus Learn From access inside the Academy AI Coach.'],['Federation','YHF','For approved Federation members who want the YHF verification symbol on their public YH Universe profile, plus access to the private Telegram group @younghustlersteam.']];
for(const [, ,summary] of badges)assert.ok(meta.includes(summary),'exact text lost');
for(const dir of [repo,stage].filter(Boolean)){
 const jsx=fs.readFileSync(path.join(dir,'frontend/src/features/settings/SettingsWorkspace.jsx'),'utf8');
 assert.match(jsx,/className="yh-badge-avail-title">[\s\S]*?Optional Verification Add-on[\s\S]*?badgePlan\.name[\s\S]*?<\/div>\s*<p className="yh-badge-avail-summary">\s*\{badgePlan\.summary\}/);
 assert.match(jsx,/Choose billing option/);assert.match(jsx,/Restore/i);
}
function markup([name,code,summary],theme,native,height){
 const options=['Monthly Subscription','One-Time Access','Lifetime Access'].map((label,j)=>'<button class="yh-badge-payment-option" '+(j===0?'aria-pressed="true"':'aria-pressed="false"')+'><span class="yh-badge-payment-option-main"><strong>'+label+'</strong><small>'+['Recurring monthly billing.','One payment for 30 days access.','One payment for permanent access.'][j]+'</small></span><span class="yh-badge-payment-status">$'+(code==='YHA'?['2.81','2.81','28.12'][j]:['28.12','28.12','281.20'][j])+'</span></button>').join('');
 const fg=theme==='dark'?'#f5f5f5':'#1a1a1a',muted=theme==='dark'?'#d4d4d4':'#333',surface=theme==='dark'?'#161616':'#fff';
 return '<!doctype html><html data-yhu-appearance="'+theme+'"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{--yhu-web-text:'+fg+';--yhu-web-muted:'+muted+';--yhu-web-surface:'+surface+';--yhu-web-edge:#a2823c;--yhu-web-overlay:#0008;--neon-blue:#ccc}</style></head><body><div class="yh-badge-avail-modal is-open"'+(native?' data-yhu-native-badge-checkout="true" style="--yhu-native-settings-height:'+height+'px"':'')+'><div class="yh-badge-avail-backdrop"></div><div class="yh-badge-avail-card"><div class="yh-badge-avail-hero"><div class="yh-badge-avail-icon-wrap"><img src="'+asset(code)+'" alt=""></div><div class="yh-badge-avail-title"><p class="yh-badge-avail-kicker">Optional Verification Add-on</p><h3>'+name+' Verification Badge</h3></div><p class="yh-badge-avail-summary">'+summary+'</p></div><div class="yh-badge-payment-head"><h4>Choose billing option</h4></div><div class="yh-badge-payment-options">'+options+'</div><div class="yh-badge-payment-head"><h4>Choose payment method</h4></div><div class="yh-badge-avail-actions"><button class="btn-primary">Continue</button><button class="btn-secondary" id="restore">Restore purchases</button></div></div></div></body></html>';
}
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.YHU_EDGE_PATH||undefined,args:['--disable-gpu']});
 let count=0;
 try{
  const page=await browser.newPage();await page.route('**/*',r=>r.abort());
  for(const native of [false,true])for(const theme of ['dark','bright'])for(const width of [320,360,390,430,768,1024])for(const badge of badges){
   const height=width<500?760:900;
   await page.setViewportSize({width,height});
   await page.setContent(markup(badge,theme,native,height-40));
   await page.addStyleTag({content:native&&stage?fs.readFileSync(path.join(stage,'frontend/src/styles/global/style.css'),'utf8'):webCss});
   await page.addStyleTag({content:native&&stage?fs.readFileSync(path.join(stage,'frontend/src/features/settings/BadgeCheckoutSelection.css'),'utf8'):componentCss});
   await page.addStyleTag({content:appearance});
   await page.evaluate(()=>document.fonts.ready);
   const metrics=await page.evaluate(()=>{
    const $=s=>document.querySelector(s),rect=s=>{const r=$(s).getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom,r:r.right}};
    const card=$('.yh-badge-avail-card'),summary=$('.yh-badge-avail-summary'),hero=rect('.yh-badge-avail-hero');
    const kicker=rect('.yh-badge-avail-kicker'),title=rect('.yh-badge-avail-title h3'),body=rect('.yh-badge-avail-summary'),label=rect('.yh-badge-payment-head h4'),price=rect('.yh-badge-payment-status'),option=rect('.yh-badge-payment-option');
    card.scrollTop=card.scrollHeight;
    const restore=rect('#restore'),scrolledCard=card.getBoundingClientRect();
    return {hero,kicker,title,body,label,price,option,summaryOverflow:summary.scrollWidth>summary.clientWidth+2,cardOverflow:card.scrollWidth>card.clientWidth+2,restoreReached:restore.b<=scrolledCard.bottom+2&&restore.y>=scrolledCard.top-2,cardHeight:scrolledCard.height};
   });
   const tag=[native?'native':'web',badge[1],theme,width].join('/');
   assert.ok(metrics.kicker.y<=metrics.title.y&&metrics.title.b<=metrics.body.y+2&&metrics.body.b<=metrics.label.y+2,tag+' text hierarchy');
   assert.ok(!metrics.summaryOverflow&&!metrics.cardOverflow,tag+' horizontal overflow');
   assert.ok(metrics.restoreReached,tag+' restore reachable');
   if(width<=520){assert.ok(metrics.body.w>=metrics.hero.w-3,tag+' full-width description');assert.ok(metrics.body.h<200,tag+' excessive description height');assert.ok(metrics.price.x>metrics.option.x+metrics.option.w*.50,tag+' price at right');}
   if(native&&width<=430)assert.ok(metrics.cardHeight<=height-24&&metrics.cardHeight>=height-50,tag+' native settings-height preservation');
   if(process.env.YHU_LAYOUT_OUTPUT&&width===390&&theme==='dark'){
    await page.evaluate(()=>{document.querySelector('.yh-badge-avail-card').scrollTop=0});
    await page.screenshot({path:path.join(process.env.YHU_LAYOUT_OUTPUT,(native?'native':'web')+'-'+badge[1]+'.png')});
   }
   count++;
  }
  console.log('PASS '+count+' browser-verified responsive layout combinations');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});

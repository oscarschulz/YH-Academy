'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm')
const root = path.resolve(__dirname, '..')
const stage = path.join(root, 'yhu-mobile.fixture')
const postcss = require('node:module').createRequire(path.join(process.env.YHU_STAGE_POSTCSS_ROOT || root,'frontend/package.json'))('postcss')
const read = file => fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n')
const source = read('YHUApp/YHUApp/prepare-ipad-header.cjs')
const files = new Map()
const mockFs = {
 readFileSync(file) { return files.has(file) ? files.get(file) : read(path.relative(stage,file)) },
 writeFileSync(file, content) { files.set(file,content) }
}
vm.runInNewContext(source,{require:name=>name==='node:fs'?mockFs:name==='node:module'?{createRequire:()=>()=>postcss}:require(name),process:{argv:['node','stage',stage]}})
const transformed = name => files.get(path.join(stage,'frontend/src',name))
const dashboard = transformed('features/dashboard/DashboardPage.jsx')
const css = transformed('features/messages/UniversalInboxAcademyStyle.css')
const expression = dashboard.match(/data-yhu-communication-workspace=\{([\s\S]*?)\}/)[1]
function marker(key,ipad) {return vm.runInNewContext(expression,{activeWorkspace:{key},document:{documentElement:{hasAttribute:name=>name==='data-yhu-ipad'&&ipad}}})}
test('iPad Universal Inbox activates its real parent layout while phone, web and other workspaces stay unchanged',()=>{
  assert.equal(marker('universal-inbox',true),'messages')
  assert.equal(marker('universal-inbox',false),undefined)
  assert.equal(marker('business-chats',true),'business-chats')
  assert.equal(marker('business-chats',false),'business-chats')
  assert.equal(marker('settings',true),undefined)
  assert.equal(marker(undefined,true),undefined)
})
test('iPad-only communication frame is sized before its flex children and preserves list/thread switching',()=>{
  const tree=postcss.parse(css),rules=[]
  tree.walkRules(rule=>{if(rule.selector.includes('html[data-yhu-ipad]'))rules.push(rule)})
  const main=rules.find(rule=>rule.selector.includes('main.yh-dashboard-react-main[data-yhu-communication-workspace="messages"]'))
  assert.ok(main)
  assert.ok(main.nodes.some(d=>d.prop==='display'&&d.value==='flex'))
  assert.ok(main.nodes.some(d=>d.prop==='flex'&&d.value==='1 1 0'))
  assert.ok(rules.some(rule=>rule.selector.includes('[data-yh-dm-thread-open="true"] .yh-dashboard-dm-inbox')&&rule.nodes.some(d=>d.prop==='display'&&d.value==='none')))
  assert.ok(rules.some(rule=>rule.selector.includes('[data-yh-dm-thread-open="false"] .yh-dashboard-dm-thread')&&rule.nodes.some(d=>d.prop==='display'&&d.value==='none')))
})
if (process.env.YHU_LAYOUT_BROWSER) {
 test('render iPad list, room, composer and back in Bright/Dark portrait and landscape',async()=>{
  const {chromium}=require('playwright'),browser=await chromium.launch({executablePath:process.env.YHU_LAYOUT_BROWSER,headless:true,args:['--disable-gpu']})
  try {
   const header=transformed('features/dashboard/DashboardHeader.css')
   const layers=read('frontend/src/styles/global/style.css')+read('frontend/src/styles/global/dashboard-mobile.css')+read('frontend/src/index.css')+header+read('frontend/src/app/MemberWorkspaces.css')+read('frontend/src/features/messages/MessageBubbleLayout.css')+css
   for (const [width,height] of [[810,1080],[1080,810],[1024,1366],[1366,1024]]) {
    const page=await browser.newPage({viewport:{width,height}})
    for (const mode of ['bright','dark']) {
     await page.setContent('<html data-yhu-ipad data-yhu-appearance="'+mode+'"><head><style>'+layers+'</style></head><body data-yh-view="hub" data-yh-page="dashboard" data-yh-unified-workspace="messages"><div class="yhu-dashboard-header-layout"><header class="yhu-dashboard-global-header">UNIVERSE</header><main class="yh-dashboard-react-main" data-yhu-communication-workspace="'+marker('universal-inbox',true)+'"><section id="yh-dashboard-messages-workspace" class="yh-dashboard-system-workspace" data-yhu-universal-inbox="true" data-yh-dm-thread-open="false"><div class="yh-dashboard-system-workspace-content"><section class="yh-dashboard-dm-shell"><div class="yh-dashboard-dm-layout"><aside class="yh-dashboard-dm-inbox"><header class="yhu-inbox-heading"><h2>Universal Inbox</h2></header><div class="yh-dashboard-dm-room-list"><button id="open">QA room</button></div></aside><section class="yh-dashboard-dm-thread"><div class="yh-dashboard-dm-active"><header class="yh-dashboard-dm-thread-head"><button class="yh-dashboard-dm-mobile-back" id="back">Back</button><strong>QA room</strong></header><div class="yh-dashboard-dm-message-list">QA message</div><form class="yh-dashboard-dm-composer"><textarea></textarea><button type="submit">Send</button></form></div></section></div></section></div></section></main></div><script>(()=>{const scope=document.querySelector("#yh-dashboard-messages-workspace");const openRoom=document.getElementById("open");openRoom.onclick=()=>scope.dataset.yhDmThreadOpen="true";document.getElementById("back").onclick=()=>scope.dataset.yhDmThreadOpen="false"})()</script></body></html>')
     const readLayout=()=>page.evaluate(()=>{const q=s=>document.querySelector(s),visible=s=>{const e=q(s),r=e.getBoundingClientRect();return getComputedStyle(e).display!=='none'&&r.height>0&&r.width>0};return{height:q('.yh-dashboard-dm-layout').getBoundingClientRect().height,mainHeight:q('main').getBoundingClientRect().height,inbox:visible('.yh-dashboard-dm-inbox'),thread:visible('.yh-dashboard-dm-thread'),back:visible('#back'),composer:q('.yh-dashboard-dm-composer').getBoundingClientRect().bottom,head:q('.yhu-inbox-heading').getBoundingClientRect().height,viewport:innerHeight}})
     let r=await readLayout();assert.ok(r.height>height*.6&&r.inbox&&!r.thread&&r.head>20,JSON.stringify({width,height,mode,stage:'list',r}))
     await page.locator('#open').click();r=await readLayout();assert.ok(!r.inbox&&r.thread&&r.back&&r.composer>height*.6&&r.composer<=height+1,JSON.stringify({width,height,mode,stage:'thread',r}))
     await page.locator('#back').click();r=await readLayout();assert.ok(r.inbox&&!r.thread,JSON.stringify({width,height,mode,stage:'back',r}))
     console.log('PASS',width+'x'+height,mode,'list / thread / composer / back')
    }
    await page.close()
   }
  } finally {await browser.close()}
 })
}


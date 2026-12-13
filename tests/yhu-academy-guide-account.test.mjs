
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { ACADEMY_NAVIGATION } from '../frontend/src/features/academy/academyNavigation.js'
import { PLAZA_TABS, FEDERATION_TABS } from '../frontend/src/app/memberDivisionNavigation.js'

const server = readFileSync(new URL('../academyControllers.js', import.meta.url), 'utf8')
const helpers = server.slice(server.indexOf('/* PATCH: Universe division tutorial persistence v2 */'), server.indexOf('/* END PATCH: Universe division tutorial persistence v2 */'))
const web = readFileSync(new URL('../frontend/src/features/tutorials/yh-division-tutorials.js', import.meta.url), 'utf8')
const guides = web.slice(web.indexOf('const ACADEMY_GUIDES = Object.freeze'), web.indexOf('function scheduleCurrentEntry('))

function accounts() {
  const rows = new Map(['first','second','pending'].map(uid => [uid,{
    data_hash:'0',data:{hasAcademyAccess:uid!=='pending',hasPlazaAccess:uid==='first'||uid==='second',hasFederationAccess:uid==='first'}
  }]))
  const legacy = new Map([['legacy-only',{hasAcademyAccess:true}]])
  const ctx = {exports:{},sanitize:v=>String(v??'').trim(),getAcademyAuthUid:req=>req.user?.id,isLocalSuperdevIdentity:()=>false,
    getAcademyMemberProfileSupabaseSnapshot:async()=>({exists:false}),
    yhuUsersSupabaseRepo:{
      async getByUid(uid){return structuredClone(rows.get(uid))},
      async patchByUid(uid,patch,{expectedDataHash}){
        const row=rows.get(uid)
        if(row.data_hash!==expectedDataHash)throw Object.assign(Error('Conflict'),{statusCode:409})
        rows.set(uid,{data_hash:String(Number(row.data_hash)+1),data:{...row.data,...structuredClone(patch)}})
      }
    },
    firestore:{
      collection:()=>({doc:uid=>({uid,get:async()=>({exists:legacy.has(uid),data:()=>structuredClone(legacy.get(uid))})})}),
      runTransaction:async task=>task({get:ref=>ref.get(),set:(ref,patch)=>legacy.set(ref.uid,{...legacy.get(ref.uid),...structuredClone(patch)})})
    },
    console:{error(){},warn(){}}
  }
  vm.runInNewContext(helpers,ctx)
  return async(uid,guide,method='finish',division='academy')=>{
    const res={code:200,headers:{},status(code){this.code=code;return this},set(k,v){this.headers[k]=v;return this},json(data){this.body=data;return this}}
    await ctx.exports[guide===undefined?'getAcademyGuideTutorials':'completeAcademyGuideTutorial']({user:uid?{id:uid}:null,params:{guide,guideDivision:division},body:{completionMethod:method}},res)
    return JSON.parse(JSON.stringify(res))
  }
}

test('Academy guides are separate, private, and persistent for the same account',async()=>{
  const api=accounts()
  const [a,b,c]=await Promise.all([api('first','roadmap'),api('first','roadmap','skip'),api('first','community','skip')])
  assert.ok([a,b,c].every(r=>r.code===200))
  assert.equal([a,b].filter(r=>r.body.alreadyCompleted===false).length,1)
  assert.equal(a.body.entry.completedAt,b.body.entry.completedAt)
  const read=await api('first')
  assert.equal(read.headers['Cache-Control'],'private, no-store')
  assert.deepEqual(Object.keys(read.body.guides).sort(),['community','roadmap'])
  assert.deepEqual((await api('second')).body.guides,{})
  assert.equal((await api('pending','roadmap')).code,403)
  assert.equal((await api('','roadmap')).code,401)
  assert.equal((await api('first','constructor')).code,400)
  assert.equal((await api('first','voice','invalid')).code,400)
})

test('approved legacy-only Academy member can finish or skip without a mirrored row',async()=>{
  const api=accounts()
  const done=await api('legacy-only','video','skip')
  assert.equal(done.code,200)
  assert.equal((await api('legacy-only','video')).body.alreadyCompleted,true)
  assert.equal((await api('legacy-only')).body.guides.video.completionMethod,'skip')
})

function browser(api,{uid='first',workspace='academy-roadmap',division='academy',local={},unavailable=false,patronApproved=true}={}) {
  const nodes=new Map()
  const selector=k=>{if(!nodes.has(k))nodes.set(k,{textContent:'',disabled:false,focus(){}});return nodes.get(k)}
  const dialog={isConnected:true,open:false,dataset:{},setAttribute(){},addEventListener(){},querySelector:selector,querySelectorAll:()=>['skip','back','next'].map(k=>selector('[data-guide-action="'+k+'"]')),showModal(){this.open=true},close(){this.open=false}}
  const ctx={document:{body:{appendChild(){}},createElement:()=>dialog},location:{pathname:'/'+(division==='plazas'?'plaza':division)+'/'+workspace.slice(division.length+1)},
    localStorage:{getItem:k=>local[k]},console:{warn(){}},
    getCurrentDivision:()=>division,getCurrentWorkspace:()=>workspace,getAccountScope:()=>uid,
    isAcademyMissionGuideEligible:()=>true,getLocalKey:()=>'',verifyDivisionAccessApproved:async()=>true,
    tutorialStateCache:{},readLocalRecord:()=>({state:{},pending:{}}),academyDismissedScopes:new Set([uid]),DIVISION_CONFIG:{academy:{version:1}},activeDivision:'',
    API_URL:'/api/universe/tutorials',
    tutorialFetch:async(url,options)=>{
      if(unavailable)throw Error('network unavailable')
      if(url==='/api/plaza/patron-application-status')return {success:true,status:patronApproved?'approved':'pending'}
      const result=await api(uid, options.method==='PATCH'?url.split('/').at(-1):undefined,options.body?JSON.parse(options.body).completionMethod:undefined,division)
      if(result.code!==200)throw Error('request failed')
      return result.body
    }
  }
  vm.runInNewContext(guides,ctx)
  return {open:()=>ctx.openAcademyGuide(ctx.currentTabGuide()),finish:()=>ctx.completeAcademyGuide('finish'),dialog,selector,setOffline:()=>{unavailable=true},setOnline:()=>{unavailable=false}}
}

test('Roadmap shows independently, completion suppresses it in a fresh browser, and another account still sees it',async()=>{
  const api=accounts(), a=browser(api)
  assert.equal(await a.open(),true)
  assert.equal(a.selector('[data-guide-title]').textContent,'How to Use Roadmap')
  await a.finish()
  assert.equal(a.dialog.open,false)
  assert.equal(await browser(api).open(),false)
  assert.equal(await browser(api,{uid:'second'}).open(),true)
  assert.equal(await browser(api,{workspace:'academy-video'}).open(),true)
})

test('old browser completion imports into the account and failures never mark progress done',async()=>{
  const api=accounts()
  const old=browser(api,{workspace:'academy-community',local:{'yh_academy_context_guide_v1:first:community':'completed'}})
  assert.equal(await old.open(),false)
  assert.equal((await api('first')).body.guides.community.completionMethod,'legacy')
  assert.equal(await browser(api,{workspace:'academy-community'}).open(),false)
  const a=browser(api)
  assert.equal(await a.open(),true)
  a.setOffline()
  await a.finish()
  assert.equal(a.dialog.open,true)
  assert.match(a.selector('[data-guide-save-status]').textContent,/Could not save/)
  assert.equal((await api('first')).body.guides.roadmap,undefined)
  a.setOnline()
  await a.finish()
  assert.equal(await browser(api).open(),false)
})

test('profile mirror cannot overwrite a saved Academy completion',()=>{
  const repo=readFileSync(new URL('../backend/repositories/yhuUsersSupabaseRepo.js',import.meta.url),'utf8')
  const source=repo.slice(repo.indexOf('const CANONICAL_DIVISION_FIELDS ='),repo.indexOf('async function upsertFromFirestoreUser'))
  const ctx={cleanText:v=>String(v??''),hashJson:JSON.stringify}
  vm.runInNewContext(source,ctx)
  const stored={completedAt:'2026-12-13T10:00:00.000Z',completionMethod:'finish'}
  const payload={raw_data:{academyGuideTutorials:{roadmap:{completedAt:'2026-12-01T10:00:00.000Z',completionMethod:'skip'}}},public_meta:{}}
  ctx.preserveCanonicalDivisionApplications(payload,{raw_data:{academyGuideTutorials:{roadmap:stored,voice:stored}}})
  assert.deepEqual(payload.raw_data.academyGuideTutorials.roadmap,stored)
  assert.deepEqual(payload.data.academyGuideTutorials.voice,stored)
})

test('all 22 member tabs launch their own guide, then stay completed in a fresh browser',async()=>{
  const api=accounts();
  const tabSets=[
    ['academy',[...ACADEMY_NAVIGATION.map(tab=>tab.key),'academy-video']],
    ['plazas',PLAZA_TABS.map(tab=>tab[2])],
    ['federation',FEDERATION_TABS.map(tab=>'federation-'+tab.id)]
  ];
  assert.equal(tabSets.flatMap(([,tabs])=>tabs).length,22);
  for(const [division,tabs] of tabSets) {
    const labels=new Set();
    for(const workspace of tabs){
      const first=browser(api,{division,workspace});
      assert.equal(await first.open(),true,workspace);
      const title=first.selector('[data-guide-title]').textContent;
      assert.ok(title&&!labels.has(title),workspace);
      labels.add(title);
      await first.finish();
      assert.equal(first.dialog.open,false,workspace);
      assert.equal(await browser(api,{division,workspace}).open(),false,workspace);
    }
    assert.equal(Object.keys((await api('first',undefined,undefined,division)).body.guides).length,tabs.length);
  }
});

test('division access, conditional Patron Desk, and separate Directory completion',async()=>{
  const api=accounts();
  const plaza=browser(api,{division:'plazas',workspace:'plazas-directory'});
  assert.equal(await plaza.open(),true);
  await plaza.finish();
  assert.equal(await browser(api,{division:'federation',workspace:'federation-directory'}).open(),true);
  assert.equal((await api('second','connect','finish','federation')).code,403);
  assert.equal((await api('pending',undefined,undefined,'plazas')).code,403);
  assert.equal((await api('first','roadmap','finish','plazas')).code,400);
  assert.equal((await api('first',undefined,undefined,'constructor')).code,400);
  assert.equal(await browser(api,{division:'plazas',workspace:'plazas-patron-desk',patronApproved:false}).open(),false);
  assert.equal((await api('first',undefined,undefined,'plazas')).body.guides['patron-desk'],undefined);
});

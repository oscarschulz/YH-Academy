'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

function fixture(at = '2026-12-14T13:00:00.000Z') {
    let now = Date.parse(at), sequence = 0;
    let failWrite = null;
    const records = new Map();
    const divisionUsers = new Map();
    const fixtureDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [now])); }
        static now() { return now; }
    };
    function from(table) {
        assert.equal(table, 'yhu_academy_core_records');
        const predicates = [];
        let operation, ordering, max = Infinity, start = 0, end = Infinity;
        const value = (row, key) => key.startsWith('data->>') ? row.data?.[key.slice(7)] : row[key];
        const run = (single) => {
            let rows = [...records.values()].filter(row => predicates.every(fn => fn(row)));
            if (operation && failWrite?.(operation.kind, operation.row, rows)) { failWrite = null; return { data: null, error: { message: "Temporary QA write failure" } }; }
            if (operation?.kind === 'upsert') {
                const row = operation.row;
                const old = records.get(row.source_document_path);
                if (old && operation.ignore) rows = [];
                else {
                    const next = { ...old, ...structuredClone(row), id: old?.id || ++sequence };
                    records.set(row.source_document_path, next);
                    rows = [next];
                }
            }
            if (operation?.kind === 'update') {
                rows = rows.map(row => {
                    const next = { ...row, ...structuredClone(operation.patch) };
                    records.set(row.source_document_path, next);
                    return next;
                });
            }
            if (ordering) {
                const { key, ascending } = ordering;
                rows.sort((a, b) => ((value(a, key) > value(b, key)) - (value(a, key) < value(b, key))) * (ascending ? 1 : -1));
            }
            rows = rows.slice(start, Math.min(end, start + max));
            return { data: structuredClone(single ? rows[0] || null : rows), error: null };
        };
        return {
            select() { return this; },
            limit(n) { max = n; return this; },
            range(a, b) { start = a; end = b + 1; return this; },
            order(key, { ascending } = {}) { ordering = { key, ascending }; return this; },
            eq(key, v) { predicates.push(row => value(row, key) === v); return this; },
            is(key, v) { predicates.push(row => (value(row, key) ?? null) === v); return this; },
            or(filter) {
                const m = filter.match(/^data->>eventAt\.gte\.([^,]+),and\(data->>eventAt\.is\.null,created_at_source\.gte\.([^)]+)\)$/);
                assert.ok(m, 'weekly query stays bounded by source event date');
                predicates.push(row => row.data?.eventAt ? row.data.eventAt >= m[1] : row.created_at_source >= m[2]);
                return this;
            },
            upsert(row, opts) { operation = { kind: 'upsert', row, ignore: opts?.ignoreDuplicates }; return this; },
            update(patch) { operation = { kind: 'update', patch }; return this; },
            maybeSingle() { return Promise.resolve(run(true)); },
            single() { return Promise.resolve(run(true)); },
            then(ok, bad) { return Promise.resolve().then(() => run(false)).then(ok, bad); }
        };
    }
    const source = readFileSync(join(__dirname, '../backend/repositories/academySupabaseRepo.js'), 'utf8');
    const module = { exports: {} };
    runInNewContext(source, { module, Date: fixtureDate, console, Buffer, require(name) {
        if (name === 'crypto') return require(name);
        if (name.endsWith('/squadMissionRules.json')) return require('../frontend/src/features/dashboard/squadMissionRules.json');
        if (name.endsWith('/supabaseAdmin')) return { yhuSupabaseAdmin: { from } };
        if (name.endsWith('/firebaseAdmin')) return { firestore: { collection() { return {}; } } };
        if (name.endsWith('yhuUsersSupabaseRepo')) return { getByUid: async uid => divisionUsers.get(uid) || null };
        if (name.endsWith('SupabaseRepo')) return {};
        throw new Error('Unexpected fixture dependency: ' + name);
    }});
    function seed(type, uid, docId, data) {
        const path = 'fixture/' + type + '/' + uid + '/' + docId;
        records.set(path, { id: ++sequence, record_type: type, user_id: uid, data: structuredClone(data),
            source_document_id: docId, source_document_path: path,
            created_at_source: data.createdAt || new Date(now).toISOString(), updated_at: new Date(now).toISOString() });
    }
    return { repo: module.exports, records, seed, divisionUsers, failNextWrite(fn) { failWrite = fn; }, setTime(value) { now = Date.parse(value); } };
}

test('weekly leaderboard uses only current-week ledger XP, keeps all-time rank, and paginates', async () => {
    const { repo, seed, records } = fixture();
    const week = '2026-12-14T00:00:00.000Z';
    seed('academy:squad','a','a',{id:'a',ownerUserId:'a',status:'active',weeklyXp:900,totalXp:900});
    seed('academy:squad','b','b',{id:'b',ownerUserId:'b',status:'active',weeklyXp:0,totalXp:503});
    seed('academy:squad','inactive','inactive',{id:'inactive',ownerUserId:'inactive',status:'disbanded',totalXp:2000});
    seed('academy:squadXpEvent','a','historical',{squadId:'a',xp:900,eventAt:'2026-12-13T23:59:59.999Z'});
    seed('academy:squadXpEvent','a','future',{squadId:'a',xp:999,eventAt:'2026-12-14T23:00:00.000Z'});
    seed('academy:squadXpEvent','b','legacy',{squadId:'b',xp:2,createdAt:week});
    for(let i=0;i<501;i++) seed('academy:squadXpEvent','b','current-'+i,{squadId:'b',xp:1,eventAt:week});
    const size = records.size;
    const weekly = await repo.listAcademySquadLeaderboardV1('weekly', 1, 'a');
    assert.equal(weekly.leaderboard[0].squadId, 'b');
    assert.equal(weekly.leaderboard[0].xp, 503);
    assert.equal(weekly.currentSquadPosition.xp, 0);
    assert.equal(await repo.getAcademySquadWeeklyXpV1({id:'b',ownerUserId:'b'}),503);
    const all = await repo.listAcademySquadLeaderboardV1('all_time');
    assert.equal(all.leaderboard[0].squadId, 'a');
    assert.equal(all.leaderboard[0].xp, 900);
    assert.equal(records.size, size, 'reading ranking is not a write');
});

test('two disposable members can create, join and complete a mission; XP is not duplicated or carried into next week', async () => {
    const { repo, setTime } = fixture();
    const owner='qa-squad-owner', member='qa-squad-member';
    const created = await repo.createAcademySquadV1(owner,{name:'Disposable squad'});
    assert.equal(created.membership.role,'owner');
    const joined = await repo.joinAcademySquadByInviteV1(member,created.squad.inviteCode);
    assert.equal(joined.squad.memberCount,2);
    assert.equal((await repo.getCurrentAcademySquadV1(member)).membership.role,'member');
    await assert.rejects(repo.joinAcademySquadByInviteV1(member,created.squad.inviteCode),{statusCode:409});
    const input={title:'Synthetic daily check-ins',target:2,missionType:'daily_checkins',rewardXp:35};
    await assert.rejects(repo.createAcademySquadMissionV1(member,input),{statusCode:403});
    const mission = await repo.createAcademySquadMissionV1(owner,input);
    const verifiedReward = mission.mission.rewardXp;
    assert.equal(verifiedReward,20,'the server sets the reward for verified check-ins');
    const first={missionType:'daily_checkins',eventType:'daily_checkin',sourceId:'checkin-1'};
    const second={...first,sourceId:'checkin-2'};
    assert.equal((await repo.recordAcademySquadMissionContributionV1(owner,first)).missions[0].progress,1);
    assert.equal((await repo.recordAcademySquadMissionContributionV1(owner,first)).duplicate,true);
    const achieved=await repo.recordAcademySquadMissionContributionV1(member,second);
    assert.equal(achieved.missions[0].completed,true);
    assert.equal(achieved.missions[0].reward.awarded,verifiedReward);
    const later = await repo.createAcademySquadMissionV1(owner,{...input,title:'Next synthetic mission'});
    const replay = await repo.recordAcademySquadMissionContributionV1(member,second);
    assert.equal(replay.created,false);
    assert.equal(replay.duplicate,true);
    assert.equal((await repo.getAcademySquadMissionByIdV1(created.squad,later.mission.id)).progress,0);
    const fresh=await repo.getAcademySquadMissionByIdV1(created.squad,mission.mission.id);
    assert.equal(fresh.status,'completed');
    const week=await repo.listAcademySquadLeaderboardV1('weekly',10,created.squad.id);
    assert.equal(week.currentSquadPosition.xp,verifiedReward);
    assert.equal((await repo.listAcademySquadContributorsV1(member,'weekly')).contributors[0].xp,verifiedReward);
    setTime('2026-12-21T00:00:00.000Z');
    assert.equal((await repo.listAcademySquadLeaderboardV1('weekly')).leaderboard[0].xp,0);
    assert.equal((await repo.listAcademySquadLeaderboardV1('all_time')).leaderboard[0].xp,verifiedReward);
    assert.equal((await repo.listAcademySquadContributorsV1(member,'weekly')).contributors.length,0);
});

test('solo mission progression only records approved completions and ignores a replay', async () => {
    const { repo, records } = fixture();
    const mission={id:'qa-solo-mission',status:'completed',title:'Synthetic solo mission',completedAt:'2026-12-14T01:00:00.000Z'};
    const before=await repo.recordAcademySoloMissionCompletionV1('qa-solo',mission);
    assert.equal(before.created,false);
    const completed={...mission,verificationDecision:'approved',verifiedAt:'2026-12-14T01:00:00.000Z'};
    assert.equal((await repo.recordAcademySoloMissionCompletionV1('qa-solo',completed)).created,true);
    assert.equal((await repo.recordAcademySoloMissionCompletionV1('qa-solo',completed)).created,false);
    assert.equal([...records.values()].filter(row=>row.record_type==='academySoloEvents').length,1);
});

test('Squad mission targets have a floor and leaders cannot set XP on create or edit', async () => {
    const {repo, seed} = fixture();
    const owner = 'reward-qa';
    const {squad} = await repo.createAcademySquadV1(owner, {name:'Reward QA Squad'});
    const rules = require('../frontend/src/features/dashboard/squadMissionRules.json');
    for (const [missionType, rule] of Object.entries(rules).filter(([,rule])=>!rule.division)) {
        const input = {title:'Synthetic mission',missionType,target:rule.minimumTarget,rewardXp:50000};
        await assert.rejects(repo.createAcademySquadMissionV1(owner,{...input,target:rule.minimumTarget-1}),{statusCode:400});
        const {mission} = await repo.createAcademySquadMissionV1(owner,input);
        assert.equal(mission.rewardXp,rule.rewardXp);
        const edited = await repo.updateAcademySquadMissionV1(owner,mission.id,{target:10000,rewardXp:50000});
        assert.equal(edited.mission.rewardXp,rule.rewardXp);
        await assert.rejects(repo.updateAcademySquadMissionV1(owner,mission.id,{missionType:'custom'}),{statusCode:400});
    }
    await assert.rejects(repo.createAcademySquadMissionV1(owner,{title:'Custom does not count',missionType:'custom',target:1,rewardXp:500}),{statusCode:400});
    seed('academy:squadMission',owner,'legacy-active',{id:'legacy-active',squadId:squad.id,status:'active',missionType:'academy_missions',progress:0,target:1,rewardXp:999});
    const legacy = await repo.getAcademySquadMissionByIdV1(squad,'legacy-active');
    assert.equal(legacy.target,5);
    assert.equal(legacy.rewardXp,100);
    seed('academy:squadMission',owner,'legacy-completed',{id:'legacy-completed',squadId:squad.id,status:'completed',missionType:'academy_missions',progress:20,target:20,rewardXp:250});
    const history = await repo.getAcademySquadMissionByIdV1(squad,'legacy-completed');
    assert.equal(history.target,20);
    assert.equal(history.rewardXp,250);
});

test('optional verified division milestones award fixed Squad XP once and require division approval', async () => {
    const { repo, records, divisionUsers } = fixture();
    const owner = 'cross-division-owner';
    const pending = 'cross-division-pending';
    const { squad } = await repo.createAcademySquadV1(owner,{name:'Cross Division QA'});
    await repo.joinAcademySquadByInviteV1(pending,squad.inviteCode);
    const plaza = {title:'Verified Plaza milestone',missionType:'plaza_opportunities',target:2,rewardXp:700};
    const fed = {...plaza,title:'Verified Federation milestone',missionType:'federation_deal_rooms'};
    await assert.rejects(repo.createAcademySquadMissionV1(owner,plaza),{statusCode:403});
    divisionUsers.set(owner,{data:{plazaApplication:{status:'Approved'},federationApplication:{status:'Approved'}}});
    const listing=await repo.listAcademySquadMissionsV1(owner);
    assert.equal(listing.approvedMissionDivisions.join(','),'plaza,federation');
    const p=(await repo.createAcademySquadMissionV1(owner,plaza)).mission;
    const f=(await repo.createAcademySquadMissionV1(owner,fed)).mission;
    const evt = {missionType:'plaza_opportunities',eventType:'plaza_opportunity_approved',sourceId:'opportunity-one',verifiedDivisionEvent:true,amount:999};
    assert.equal((await repo.recordAcademySquadMissionContributionV1(owner,{...evt,verifiedDivisionEvent:false})).reason,'unverified_division_event');
    assert.equal((await repo.recordAcademySquadMissionContributionV1(pending,evt)).reason,'division_access_required');
    assert.equal((await repo.recordAcademySquadMissionContributionV1(owner,evt)).missions[0].progress,1);
    assert.equal((await repo.recordAcademySquadMissionContributionV1(owner,evt)).duplicate,true);
    const one=await repo.recordAcademySquadMissionContributionV1(owner,{...evt,sourceId:'opportunity-two'});
    assert.equal(one.missions[0].reward.awarded,50);
    const newOwner='other-squad-owner';
    divisionUsers.set(newOwner,{data:{hasPlazaAccess:true}});
    const alternate=(await repo.createAcademySquadV1(newOwner,{name:'Other QA Squad'})).squad;
    const other=(await repo.createAcademySquadMissionV1(newOwner,plaza)).mission;
    assert.equal((await repo.recordAcademySquadMissionContributionV1(newOwner,evt)).created,false);
    assert.equal((await repo.getAcademySquadMissionByIdV1(alternate,other.id)).progress,0);
    const fedEvt={...evt,missionType:'federation_deal_rooms',eventType:'federation_deal_room_approved',sourceId:'room-one'};
    assert.equal((await repo.recordAcademySquadMissionContributionV1(owner,fedEvt)).missions[0].progress,1);
    assert.equal((await repo.recordAcademySquadMissionContributionV1(owner,{...fedEvt,sourceId:'room-two'})).missions[0].reward.awarded,60);
    assert.equal((await repo.getAcademySquadMissionByIdV1(squad,p.id)).rewardXp,50);
    assert.equal((await repo.getAcademySquadMissionByIdV1(squad,f.id)).rewardXp,60);
    assert.equal((await repo.listAcademySquadLeaderboardV1('weekly',10,squad.id)).currentSquadPosition.xp,110);
    assert.equal([...records.values()].some(row => /reputation|influence/i.test(row.record_type)),false);
});

test('actual admin routes forward only persisted verified outcomes to the correct owner', async () => {
    const source = readFileSync(join(__dirname, '../routes/admin-auth-routes.js'), 'utf8');
    const requests = [];
    const routes = new Map();
    let plazaCreated = true, federationSync = true;
    const approvedAt = '2026-12-18T11:20:00.000Z';
    let room = {adminStatus:'pending_admin_review', creatorUid:'room-creator'};
    const context = {
        apiRouter:{post(path, _, handler){routes.set(path,handler)}},
        requireAdminSession(){},
        cleanText:value=>String(value||'').trim(),
        console,
        recordVerifiedDivisionSquadMission:async event=>{requests.push(event)},
        adminPlazaSupabaseWriteRepo:{
            updatePlazaListingStatus:async()=>({id:'opportunity-real',ownerUid:'not-the-ledger-owner',reputationAward:{created:plazaCreated,duplicate:!plazaCreated,eventKey:'reputation-key',occurredAt:approvedAt,ownerUserId:'verified-owner'}}),
        },
        getAdminFederationEditableRecord:async()=>({
            snapshot:{exists:true,data:()=>({...room})},
            mirrorData:{},
            ref:{set:async data=>{room={...room,...data}},get:async()=>({data:()=>({...room})})},
        }),
        Timestamp:{now:()=>new Date()},
        mapAdminFederationDealRoomDoc:snap=>snap.data(),
        syncAdminFederationDealRoomToSupabaseRecord:async()=>federationSync ? {} : null,
    };
    for (const path of ['/api/admin/plazas/:listingId/status','/api/admin/federation/deal-rooms/:roomId/status']) {
        const start=source.indexOf("apiRouter.post('"+path+"'");
        const end=source.indexOf('\n});',start)+4;
        assert.ok(start>=0&&end>start);
        runInNewContext(source.slice(start,end),context);
    }
    async function run(path, params, body, expectedStatus=200) {
        const res={statusCode:200,status(n){this.statusCode=n;return this},json(value){this.value=value;return this}};
        await routes.get(path)({params,body,adminSession:{username:'qa-admin'}},res);
        assert.equal(res.statusCode,expectedStatus);
        assert.equal(res.value.success,expectedStatus===200);
        return res.value;
    }
    const plazaRoute='/api/admin/plazas/:listingId/status', fedRoute='/api/admin/federation/deal-rooms/:roomId/status';
    await run(plazaRoute,{listingId:'opportunity-real'},{status:'active',ownerUid:'from-client'});
    plazaCreated=false;
    await run(plazaRoute,{listingId:'opportunity-real'},{status:'active'});
    await run(fedRoute,{roomId:'room-real'},{status:'approved',ownerUid:'from-client'});
    await run(fedRoute,{roomId:'room-real'},{status:'approved'});
    room={adminStatus:'pending_admin_review',creatorUid:'owner-failed-sync'};
    federationSync=false;
    const rejectedSync=await run(fedRoute,{roomId:'room-unsaved'},{status:'approved'},503);
    assert.match(rejectedSync.message,/Canonical Federation approval could not be confirmed/);
    const unsavedEventAt=room.squadXpApprovalAt || room.squadXpApprovedAt;
    assert.equal(room.squadXpDeliveryRequestedAtV1,unsavedEventAt);
    federationSync=true;
    await run(fedRoute,{roomId:'room-unsaved'},{status:'approved'});
    assert.equal(room.squadXpDeliveryRequestedAtV1,unsavedEventAt);
    for (const priorStatus of ['closed','rejected']) {
        room={adminStatus:priorStatus,creatorUid:'old-room-creator'};
        await run(fedRoute,{roomId:'old-room'},{status:'pending_admin_review'});
        await run(fedRoute,{roomId:'old-room'},{status:'approved'});
        assert.equal(room.squadXpFirstApprovalIneligibleV1,true);
        assert.equal(room.squadXpDeliveryRequestedAtV1,undefined);
    }
    assert.deepEqual(requests.map(({missionType,sourceId,ownerUid})=>[missionType,sourceId,ownerUid]),[
        ['plaza_opportunities','opportunity-real','verified-owner'],
        ['plaza_opportunities','opportunity-real','verified-owner'],
        ['federation_deal_rooms','room-real','room-creator'],
        ['federation_deal_rooms','room-real','room-creator'],
        ['federation_deal_rooms','room-unsaved','owner-failed-sync'],
    ]);
    assert.equal(requests[0].eventAt, approvedAt);
    assert.equal(requests[1].eventAt, approvedAt);
    assert.equal(requests[2].eventAt, requests[3].eventAt);
    assert.equal(requests[4].eventAt, unsavedEventAt);
});


function chain() {
 let now='2026-12-18T11:20:00.000Z';
 const {repo,divisionUsers,setTime}=fixture(now);
 const Clock = class extends Date { constructor(...args) { super(...(args.length ? args : [now])); } };
 const academy=readFileSync(join(__dirname,'../academyControllers.js'),'utf8');
 const admin=readFileSync(join(__dirname,'../routes/admin-auth-routes.js'),'utf8');
 const clean=x=>String(x||'').trim();
 const owner='qa-member-isolated';
 const exports={}; let fail=0; let failedWrites=0;
 const completed=new Map(); const hookResults=[]; const routes=new Map(); const listings=new Map(); const rooms=new Map();
 const db={...repo,async recordAcademySquadMissionContributionV1(...args){
   if(fail){fail--;failedWrites++;throw Error('simulated temporary XP storage failure');}
   return repo.recordAcademySquadMissionContributionV1(...args);
 }};
 const wrapStart=academy.indexOf('function buildAcademySquadMissionNotificationIdV1(');
 const wrapEnd=academy.indexOf('async function awardAcademySquadXpV1(',wrapStart);
 const readStart=academy.indexOf('exports.getAcademySquadLeaderboard =');
 const readEnd=academy.indexOf('exports.getMyAcademySquadContributors =',readStart);
 assert.ok(wrapStart>=0&&wrapEnd>wrapStart&&readStart>=0&&readEnd>readStart);
 const sandbox={exports,academyFirestoreRepo:db,sanitize:clean,console:{warn(){},error(){}},
   realtimeFirestoreRepo:{async createNotification(input){
     const created=!completed.has(input.notificationId);
     if(created)completed.set(input.notificationId,input);
     return {created};
   }},
   getAcademyAuthUid:req=>req.user.uid,requireApprovedAcademyMembership:async()=>true};
 runInNewContext(academy.slice(wrapStart,wrapEnd)+'\n'+academy.slice(readStart,readEnd),sandbox);
 const plaza='/api/admin/plazas/:listingId/status', federation='/api/admin/federation/deal-rooms/:roomId/status';
 const ctx={apiRouter:{post(path,_,fn){routes.set(path,fn)}},requireAdminSession(){},cleanText:clean,console,Date:Clock,
   async recordVerifiedDivisionSquadMission(event){hookResults.push(await exports.recordVerifiedDivisionSquadMission(event));},
   adminPlazaSupabaseWriteRepo:{async updatePlazaListingStatus(id,body){
      const existing=listings.get(id); const eligible=body.status==='active'&&!existing;
      if(eligible)listings.set(id,{status:'active',occurredAt:now});
      const saved=listings.get(id);
      return {id,ownerUid:'ignore-client-owner',reputationAward:body.status==='active' && saved ? {
        created:eligible,duplicate:!eligible,eventKey:'plaza:'+id,occurredAt:saved.occurredAt,ownerUserId:owner
      } : null};
   }},
   async getAdminFederationEditableRecord(_,id){const key=typeof id==='string'?id:_;
      const old=rooms.get(key)||{adminStatus:'pending_admin_review',creatorUid:owner};
      return {snapshot:{exists:true,data:()=>({...old})},mirrorData:{},ref:{
        set:async patch=>rooms.set(key,{...old,...patch}), get:async()=>({data:()=>({...rooms.get(key)})})}};
   },Timestamp:{now:()=>new Date()},mapAdminFederationDealRoomDoc:snap=>snap.data(),
   async syncAdminFederationDealRoomToSupabaseRecord(){return{};}};
 for(const p of [plaza,federation]) {
   const a=admin.indexOf("apiRouter.post('"+p+"'"),b=admin.indexOf('\n});',a)+4;
   assert.ok(a>=0&&b>a);runInNewContext(admin.slice(a,b),ctx);
 }
 const response=()=>({code:200,status(n){this.code=n;return this},json(body){this.body=body;return this}});
 async function approve(path,id,status){
   const res=response();
   await routes.get(path)({params:path===plaza?{listingId:id}:{roomId:id},body:{status,ownerUid:'ignore-client-owner'},adminSession:{username:'qa-admin'}},res);
   assert.equal(res.code,200);assert.equal(res.body.success,true);
 }
 async function readRank(period='weekly'){
   const res=response();await exports.getAcademySquadLeaderboard({user:{uid:owner},query:{period}},res);
   assert.equal(res.code,200);assert.equal(res.body.success,true);return res.body;
 }
 async function setup(){
  divisionUsers.set(owner,{data:{plazaApplication:{status:'Approved'},federationApplication:{status:'Approved'}}});
  const {squad}=await repo.createAcademySquadV1(owner,{name:'Isolated QA Squad'});
  for(const [missionType,title] of [['plaza_opportunities','Isolated Plaza Opportunity'],['federation_deal_rooms','Isolated Fed Deal']]) {
    await repo.createAcademySquadMissionV1(owner,{missionType,title,target:2,rewardXp:999});
  }
  return squad;
 }
 return {plaza,federation,approve,readRank,setup,setTime(value){now=value;setTime(value)},hookResults,completed,
   failNext(count=1){fail=count;},get failures(){return failedWrites}};
}

test('ISOLATED CHAIN: admin approvals -> controller -> actual Squad ledger -> ranking response',async()=>{
 const q=chain(),squad=await q.setup();
 const xp=async()=> (await q.readRank()).currentSquadPosition.xp;
 assert.equal(await xp(),0);
 await q.approve(q.plaza,'p1','active');
 assert.equal(await xp(),0);
 await q.approve(q.plaza,'p1','active');
 assert.equal(await xp(),0);
 await q.approve(q.plaza,'p2','active');
 assert.equal(await xp(),50);
 await q.approve(q.federation,'f1','approved');
 assert.equal(await xp(),50);
 await q.approve(q.federation,'f1','approved');
 assert.equal(await xp(),50);
 await q.approve(q.federation,'f2','approved');
 const ranked=await q.readRank();
 assert.equal(ranked.currentSquadPosition.xp,110);
 assert.equal(ranked.leaderboard.find(r=>r.squadId===squad.id).xp,110);
 assert.equal(q.completed.size,2);
 await Promise.all([q.approve(q.plaza,'p2','active'),q.approve(q.federation,'f2','approved')]);
 assert.equal(q.completed.size,2);
 assert.equal(q.hookResults.at(-1).completionDelivery.newNotificationCount,0);
 q.setTime('2026-12-21T00:00:01.000Z');
 assert.equal(await xp(),0);
 assert.equal((await q.readRank('all_time')).currentSquadPosition.xp,110);
});

test('ISOLATED FAILURE PROBE: repeat approval after temporary XP-store failure',async()=>{
 const q=chain();await q.setup();
 q.failNext(2);
 await q.approve(q.plaza,'temporary-p1','active');
 assert.equal(q.failures,2);
 assert.equal(q.hookResults[0].reason,'squad_mission_progress_failed');
 await q.approve(q.plaza,'temporary-p1','active');
 await q.approve(q.plaza,'temporary-p2','active');
 const xp=(await q.readRank()).currentSquadPosition.xp;
 assert.equal(xp,50,'two persisted approvals should still count if one XP write temporarily fails');
});
test('ISOLATED FAILURE PROBE: Federation repeat approval after temporary XP-store failure',async()=>{
 const q=chain();await q.setup();
 q.failNext(2);
 await q.approve(q.federation,'temporary-f1','approved');
 assert.equal(q.failures,2);
 assert.equal(q.hookResults[0].reason,'squad_mission_progress_failed');
 await q.approve(q.federation,'temporary-f1','approved');
 await q.approve(q.federation,'temporary-f2','approved');
 const xp=(await q.readRank()).currentSquadPosition.xp;
 assert.equal(xp,60,'two persisted approvals should still count if one XP write temporarily fails');
});

test('one temporary storage failure recovers on the original Admin request',async()=>{
 const q=chain();await q.setup();
 await q.approve(q.plaza,'auto-first','active');
 q.failNext();
 await q.approve(q.plaza,'auto-second','active');
 assert.equal(q.failures,1);
 assert.equal((await q.readRank()).currentSquadPosition.xp,50);
 assert.equal(q.completed.size,1);
});

for (const phase of ['progress', 'reward', 'aggregate']) {
 test('ISOLATED: recover '+phase+' after a saved contribution',async()=>{
    const {repo,divisionUsers,records,failNextWrite,setTime}=fixture('2026-12-20T23:59:50.000Z');
    const uid='isolated-recovery-member';
    divisionUsers.set(uid,{data:{plazaApplication:{status:'Approved'}}});
    const {squad}=await repo.createAcademySquadV1(uid,{name:'Recovery QA'});
    await repo.createAcademySquadMissionV1(uid,{title:'QA Opportunity Target',missionType:'plaza_opportunities',target:2});
    const evt=id=>({missionType:'plaza_opportunities',eventType:'plaza_opportunity_approved',sourceId:id,verifiedDivisionEvent:true,amount:1});
    await repo.recordAcademySquadMissionContributionV1(uid,evt('first'));
    failNextWrite((kind,row,rows)=>phase==='progress' ? kind==='update'&&rows.some(r=>r.record_type==='academy:squadMission') :
      phase==='reward' ? kind==='upsert'&&row.record_type==='academy:squadXpEvent' :
      kind==='update'&&rows.some(r=>r.record_type==='academy:squad'));
    await assert.rejects(repo.recordAcademySquadMissionContributionV1(uid,evt('second')));
    const priorWeek=(await repo.listAcademySquadLeaderboardV1('weekly',10,squad.id)).currentSquadPosition.xp;
    assert.equal(priorWeek, phase === 'aggregate' ? 50 : 0);
    setTime('2026-12-21T00:00:01.000Z');
    const attempts=await Promise.all([repo.recordAcademySquadMissionContributionV1(uid,evt('second')),repo.recordAcademySquadMissionContributionV1(uid,evt('second'))]);
    const all=(await repo.listAcademySquadLeaderboardV1('all_time',10,squad.id)).currentSquadPosition.xp;
    const weekly=(await repo.listAcademySquadLeaderboardV1('weekly',10,squad.id)).currentSquadPosition.xp;
    const ledger=[...records.values()].filter(r=>r.record_type==='academy:squadXpEvent');
    setTime('2026-12-21T00:00:01.000Z');
    const next=(await repo.listAcademySquadLeaderboardV1('weekly',10,squad.id)).currentSquadPosition.xp;
    assert.equal(attempts.every(result=>result.duplicate),true);
    assert.deepEqual([all,weekly,next,ledger.length],[50,0,0,1]);
    assert.equal(ledger[0].data.eventAt,'2026-12-20T23:59:50.000Z');
    setTime('2026-12-20T23:59:59.000Z');
    assert.equal((await repo.listAcademySquadLeaderboardV1('weekly',10,squad.id)).currentSquadPosition.xp,50);
 });
}

test('late verification retry cannot count toward a mission created after the approval',async()=>{
 const {repo,divisionUsers,setTime}=fixture('2026-12-18T10:00:00.000Z');
 const uid='late-approval-member';
 divisionUsers.set(uid,{data:{plazaApplication:{status:'Approved'}}});
 const {squad}=await repo.createAcademySquadV1(uid,{name:'Late Approval QA'});
 setTime('2026-12-18T11:00:00.000Z');
 await repo.createAcademySquadMissionV1(uid,{title:'New Opportunity Mission',missionType:'plaza_opportunities',target:2});
 const evt=(sourceId,eventAt)=>({missionType:'plaza_opportunities',eventType:'plaza_opportunity_approved',sourceId,eventAt,verifiedDivisionEvent:true});
 const late=await repo.recordAcademySquadMissionContributionV1(uid,evt('older-approval','2026-12-18T10:30:00.000Z'));
 assert.equal(late.reason,'no_matching_active_squad_mission');
 const valid=await repo.recordAcademySquadMissionContributionV1(uid,evt('new-approval','2026-12-18T11:00:00.000Z'));
 assert.equal(valid.missions[0].progress,1);
 assert.equal((await repo.listAcademySquadLeaderboardV1('all_time',10,squad.id)).currentSquadPosition.xp,0);
});

test('an approval predating Squad membership does not move to a new Squad',async()=>{
 const {repo,divisionUsers}=fixture('2026-12-18T10:00:00.000Z');
 const uid='new-squad-member';
 divisionUsers.set(uid,{data:{federationApplication:{status:'Approved'}}});
 await repo.createAcademySquadV1(uid,{name:'New Squad QA'});
 const old=await repo.recordAcademySquadMissionContributionV1(uid,{missionType:'federation_deal_rooms',
   eventType:'federation_deal_room_approved',sourceId:'old-squad-event',eventAt:'2026-12-17T09:00:00.000Z',verifiedDivisionEvent:true});
 assert.equal(old.reason,'division_event_precedes_squad_membership');
});

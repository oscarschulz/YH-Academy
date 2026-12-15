'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

function fixture(at = '2026-12-14T13:00:00.000Z') {
    let now = Date.parse(at), sequence = 0;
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
    return { repo: module.exports, records, seed, divisionUsers, setTime(value) { now = Date.parse(value); } };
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
    let room = {adminStatus:'pending_admin_review', creatorUid:'room-creator'};
    const context = {
        apiRouter:{post(path, _, handler){routes.set(path,handler)}},
        requireAdminSession(){},
        cleanText:value=>String(value||'').trim(),
        console,
        recordVerifiedDivisionSquadMission:async event=>{requests.push(event)},
        adminPlazaSupabaseWriteRepo:{
            updatePlazaListingStatus:async()=>({id:'opportunity-real',ownerUid:'not-the-ledger-owner',reputationAward:{created:plazaCreated,ownerUserId:'verified-owner'}}),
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
    async function run(path, params, body) {
        const res={statusCode:200,status(n){this.statusCode=n;return this},json(value){this.value=value;return this}};
        await routes.get(path)({params,body,adminSession:{username:'qa-admin'}},res);
        assert.equal(res.statusCode,200);
        assert.equal(res.value.success,true);
    }
    const plazaRoute='/api/admin/plazas/:listingId/status', fedRoute='/api/admin/federation/deal-rooms/:roomId/status';
    await run(plazaRoute,{listingId:'opportunity-real'},{status:'active',ownerUid:'from-client'});
    plazaCreated=false;
    await run(plazaRoute,{listingId:'opportunity-real'},{status:'active'});
    await run(fedRoute,{roomId:'room-real'},{status:'approved',ownerUid:'from-client'});
    await run(fedRoute,{roomId:'room-real'},{status:'approved'});
    room={adminStatus:'pending_admin_review',creatorUid:'owner-failed-sync'};
    federationSync=false;
    await run(fedRoute,{roomId:'room-unsaved'},{status:'approved'});
    assert.deepEqual(requests.map(({missionType,sourceId,ownerUid})=>[missionType,sourceId,ownerUid]),[
        ['plaza_opportunities','opportunity-real','verified-owner'],
        ['federation_deal_rooms','room-real','room-creator'],
    ]);
});

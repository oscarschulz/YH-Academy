const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (p) => fs.readFileSync(path.join(__dirname,'..',p),'utf8');
function load(file, deps) {
    const module = { exports: {} };
    vm.runInNewContext(read(file), {
        module, exports: module.exports, console: { error() {}, warn() {} },
        require(name) {
            if (Object.hasOwn(deps, name)) return deps[name];
            if (name === 'node:crypto') return require(name);
            throw Error('Unmocked dependency ' + name);
        }
    }, { filename: file });
    return module.exports;
}
function recorder(patronStatus = 'approved') {
    const notices = new Map();
    const actual = load('backend/services/plazaInteractionNotifications.js', {
        '../repositories/realtimeSupabaseRepo': { async createNotification(n) {
            if (!notices.has(n.notificationId)) notices.set(n.notificationId, n);
        } },
        '../repositories/plazaPatronSupabaseRepo': { async getApplicationForUser({id}) {
            return id === 'patron' ? {userId: id, status: patronStatus} : {userId:'someone-else',status:patronStatus};
        } }
    });
    return { actual, notices };
}
function response() {
    return { code: 200, status(n) { this.code=n; return this; }, json(o) { this.result=o; return this; } };
}
const users = { owner: {id:'owner',firebaseUid:'owner-alias'}, patron:{id:'patron'}, stranger:{id:'stranger'} };
const request = (user,status, expectedUpdatedAt='v1') => ({user,params:{id:'req'},body:{status,expectedUpdatedAt}});
const injection = '../backend/services/plazaInteractionNotifications';

test('actual Plaza request advance endpoint writes one durable notice only after authorized update', async () => {
    const { actual, notices } = recorder();
    let save = true;
    const controller = load('controllers/plazaBridgeRequestsSupabaseLiteControllers.js', {
        [injection]: actual,
        '../backend/services/plazaDirectoryRecipient': {
            resolvePlazaDirectoryRecipient() { throw Error('Status updates do not resolve Directory listings'); }
        },
        '../backend/repositories/plazaBridgeRequestsSupabaseRepo': {
            async getRequestById() { return {id:'req',authorId:'owner',patronUserId:'patron',status:'Submitted'}; },
            async updateRequest(id,payload,options) {
                assert.equal(options.expectedUpdatedAt,'v1');
                if (!save) throw Object.assign(Error('Conflict'),{status:409});
                return {id,...payload};
            },
            toViewerRequest(r) { return r; }
        }
    });
    assert.equal((await controller.advanceRequestStatus(request(users.stranger,'Under Review'),response())).code,403);
    assert.equal(notices.size,0);
    save=false;
    assert.equal((await controller.advanceRequestStatus(request(users.patron,'Under Review'),response())).code,409);
    assert.equal(notices.size,0);
    save=true;
    for (let i=0;i<2;i++) assert.equal((await controller.advanceRequestStatus(request(users.patron,'Under Review'),response())).code,200);
    assert.equal(notices.size,1);
    const [n]=notices.values();
    assert.equal(n.userId,'owner');
    assert.equal(n.target,'plaza-requests');
    assert.equal(n.targetId,'req');
});
test('actual routed status handler suppresses unchanged statuses and targets canonical owner', async () => {
    const { actual, notices } = recorder();
    const controller = load('controllers/plazaPatronSupabaseLiteControllers.js', {
        [injection]: actual,
        '../backend/repositories/plazaPatronSupabaseRepo': { async getApplicationForUser() {return {status:'approved'};} },
        '../backend/repositories/plazaDirectoryRegionsSupabaseRepo':{},
        '../backend/repositories/plazaBridgeRequestsSupabaseRepo': {
            async getRequestById() { return {authorId:'owner',patronUserId:'patron',status:'Submitted'}; },
            async updateRequest(id,payload) { return {id,...payload}; },
        },
        '../backend/repositories/plazaMeetupsSupabaseRepo':{},
        '../backend/repositories/paymentLedgerRepo':{},
    });
    assert.equal((await controller.updatePatronRoutedRequestStatus(request(users.patron,'submitted'),response())).code,200);
    assert.equal(notices.size,0);
    assert.equal((await controller.updatePatronRoutedRequestStatus(request(users.stranger,'Matched'),response())).code,403);
    assert.equal(notices.size,0);
    assert.equal((await controller.updatePatronRoutedRequestStatus(request(users.patron,'Matched'),response())).code,200);
    assert.equal([...notices.values()][0].userId,'owner');
});
test('actual meetup review endpoint checks assigned Patron and alerts only the host', async () => {
    const { actual, notices } = recorder();
    const controller = load('controllers/plazaMeetupsSupabaseLiteControllers.js',{
        [injection]:actual,
        '../backend/repositories/plazaPatronSupabaseRepo': { async getApplicationForUser() { return {status:'approved'}; } },
        '../backend/repositories/plazaDirectoryRegionsSupabaseRepo':{},
        '../backend/repositories/plazaMeetupsSupabaseRepo':{
            async getMeetupById() { return {id:'req',hostId:'owner',patronStatus:'none',updatedAt:'v1',raw:{officialPatronUserId:'patron'}}; },
            async updatePatronMeetupStatus(id,status) { return {id,patronStatus:status}; },
            toPublicMeetup(m) { return m; }
        }
    });
    assert.equal((await controller.updatePatronMeetupStatus(request(users.stranger,'approved'),response())).code,403);
    assert.equal(notices.size,0);
    assert.equal((await controller.updatePatronMeetupStatus(request(users.patron,'approved'),response())).code,200);
    const [n] = notices.values();
    assert.equal(n.userId,'owner');
    assert.equal(n.target,'plaza-meetups');
});
test('notice policy suppresses sender aliases and unverified or unapproved assignments', async () => {
    const { actual, notices } = recorder();
    const base = {id:'req',version:'1',state:'active'};
    await actual.notifyPlazaInteraction({...base,kind:'request-status',recipient:'owner-alias',actor:users.owner});
    await actual.notifyPlazaInteraction({...base,kind:'patron-assignment',recipient:'stranger'});
    assert.equal(notices.size,0);
    const declined=recorder('pending_review');
    await declined.actual.notifyPlazaInteraction({...base,kind:'patron-assignment',recipient:'patron'});
    assert.equal(declined.notices.size,0);
    await actual.notifyPlazaInteraction({...base,kind:'patron-assignment',recipient:'patron'});
    const [n] = notices.values();
    assert.equal(n.userId,'patron');
    assert.equal(n.target,'plaza-patron-desk');
});

test('actual admin routing publishes status plus verified assignment once, only after saving', async () => {
    const { actual, notices } = recorder();
    let current = {id:'row',owner_user_id:'owner',status:'Submitted',updated_at_source:'v1',
        data:{status:'Submitted',authorId:'spoofed-data-author'}};
    let failWrite = true;
    const query = {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return {data:current}; },
        update(patch) { this.patch=patch; return this; },
        async single() {
            if (failWrite) return {error:{message:'write failed'}};
            current={...current,...this.patch};
            return {data:current};
        }
    };
    const admin = load('backend/repositories/adminPlazaSupabaseWriteRepo.js',{
        '../services/plazaInteractionNotifications':actual,
        '../../config/supabaseAdmin':{yhuSupabaseAdmin:{from:() => query}},
        './adminPlazaSupabaseRepo':{async buildAdminPlazaRoutingDeskSnapshot(){return {requests:[{id:'req'}]};}},
        './plazaEventLedgerSupabaseRepo':{},
        './userNotificationsSupabaseRepo':{},
    });
    const action = {status:'Matched',patronUserId:'patron'};
    await assert.rejects(admin.routePlazaRequest('req',action));
    assert.equal(notices.size,0);
    failWrite=false;
    await admin.routePlazaRequest('req',action);
    await admin.routePlazaRequest('req',action);
    const byTarget = [...notices.values()].map((n)=>[n.target,n.userId]);
    assert.deepEqual(byTarget,[['plaza-requests','owner'],['plaza-patron-desk','patron']]);
});

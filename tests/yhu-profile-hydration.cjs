const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../academyControllers'), 'utf8');

function fixture({ get, mirror, stored, counts, social, badges } = {}) {
    const snapshots = [];
    const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this; },
        json(json) { this.payload = json; return this; }
    };
    const context = {
        exports: {},
        console: { warn() {}, error() {} },
        // Run the controller's real fallback timer at small synthetic intervals.
        setTimeout: (fn, ms) => setTimeout(fn, ms / 100),
        clearTimeout,
        getAcademyAuthUid: req => req.user?.id,
        firestore: { collection() { return { doc() { return { get }; } }; } },
        academyMemberProfileSupabaseRepo: {
            getProfileSnapshotByUid(uid) {
                snapshots.push(uid);
                return mirror?.(uid);
            }
        },
        academyFirestoreRepo: { getCurrentProfile: stored || (() => ({})) },
        academyCommunityRepo: {
            getMemberSocialCounts: counts || (() => ({})),
            getMemberProfile: social || (() => ({ recent_posts: [] }))
        },
        buildAcademyProfileResponse: (uid, user, profile) => ({ uid, ...user, ...profile }),
        googlePlayProductionReady: () => true,
        process:{env:{}},
        loadVerifiedBadgeStatuses: require('../backend/services/yhuVerifiedBadgeStatus').loadVerifiedBadgeStatuses,
        verifiedBadgeSupabaseRepo: { listVerifiedBadgesForUser: badges || (async () => []) },
        buildYHVerificationBadges: user => user.verificationBadges || {},
        applyAcademySocialStatsToProfileResponse: (profile, extra) => Object.assign(profile, extra || {})
    };
    const helpers = source.slice(source.indexOf('function withUniverseProfileTimeout('), source.indexOf('function buildPublicLandingEventLocation('));
    const controller = source.slice(source.indexOf('exports.getCurrentProfile = '), source.indexOf('exports.updateCurrentProfile = '));
    vm.runInNewContext(helpers + controller, context);
    return { response: res, reads: snapshots, run: (user = { id: 'fixture-user' }) => context.exports.getCurrentProfile({ user }, res) };
}

test('returns real core profile when full social detail hangs and marks posts unavailable', async () => {
    const starts = [];
    const { run, response, reads } = fixture({
        get: () => ({ exists: true, data: () => ({ fullName: 'Fixture User' }) }),
        stored: () => { starts.push('stored'); return { bio: 'Fixture bio' }; },
        counts: () => { starts.push('counts'); return { followersCount: 3 }; },
        social: () => { starts.push('social'); return new Promise(() => {}); }
    });
    await run();
    assert.equal(response.statusCode, 200);
    assert.equal(response.payload.profile.fullName, 'Fixture User');
    assert.equal(response.payload.profile.bio, 'Fixture bio');
    assert.equal(response.payload.profile.followersCount, 3);
    assert.equal(response.payload.profile.recentPostsAvailable, false);
    assert.deepEqual(starts, ['stored', 'counts', 'social']);
    assert.deepEqual(reads, []);
});

test('rejecting or stalling primary store uses exact authenticated-UID mirror', async () => {
    for (const get of [() => Promise.reject(new Error('primary down')), () => new Promise(() => {})]) {
        const { run, response, reads } = fixture({ get, mirror: uid => ({ exists: true, data: () => ({ avatar: uid + '.png' }) }) });
        await run();
        assert.equal(response.statusCode, 200);
        assert.equal(response.payload.profile.avatar, 'fixture-user.png');
        assert.equal(response.payload.profile.recentPostsAvailable, true);
        assert.deepEqual(reads, ['fixture-user']);
    }
});

test('unknown account on broken primary does not fabricate a profile; unauthenticated is rejected', async () => {
    const { run, response, reads } = fixture({ get: () => Promise.reject(new Error('primary down')), mirror: () => null });
    await run();
    assert.equal(response.statusCode, 500);
    assert.equal(response.payload.success, false);
    await run(null);
    assert.equal(response.statusCode, 401);
    assert.deepEqual(reads, ['fixture-user']);
});

test('profile endpoint reads canonical badge for authenticated account', async () => {
    const seen=[];
    const {run,response}=fixture({get:()=>({exists:true,data:()=>({verificationBadges:{academy:{active:false,status:'inactive'}}})}),badges:async uid=>{seen.push(uid);return [{userId:uid,division:'academy',active:true,status:'active',provider:'google_play'}];}});
    await run(); assert.equal(response.statusCode,200);assert.equal(response.payload.profile.verificationBadges.academy.active,true);assert.deepEqual(seen,['fixture-user']);
});
'use strict';

const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const source = readFileSync(require.resolve('../backend/repositories/academySupabaseRepo.js'), 'utf8');

function block(start, end) {
    const begin = source.indexOf(start);
    assert.notEqual(begin, -1);
    return source.slice(begin, source.indexOf(end, begin + start.length));
}

function fixture(existingProfile) {
    const account = { username: 'original_handle', displayName: 'Original Name', avatar: '/original.jpg', bio: 'Original bio' };
    let profile = existingProfile;
    let accountWrites = 0;
    const ctx = {
        nowIso: () => '2026-01-01T00:00:00.000Z',
        toNumber: (value, fallback) => Number(value) || fallback,
        rowData: row => row?.data || {},
        mapStoredProfileData: (data = {}) => ({ ...data, username: data.username || '', display_name: data.display_name || '', avatar: data.avatar || '' }),
        sanitizeString: value => String(value ?? '').trim(),
        normalizeProfileTagList: values => values || [],
        usersCollection: { doc: () => ({ async set(patch) { accountWrites++; Object.assign(account, patch); } }) },
        async getOne(type, uid, id) {
            assert.deepEqual([type, uid, id], ['academy:profile', 'member', 'profile']);
            return profile ? { data: profile } : null;
        },
        async upsertRecord(type, uid, id, data) {
            assert.deepEqual([type, uid, id], ['academy:profile', 'member', 'profile']);
            profile = data;
            return { data };
        }
    };
    runInNewContext([
        block('async function getCurrentProfile(', 'async function deleteCurrentProfile('),
        block(source.includes('async function saveAcademyProfileMetadata(') ? 'async function saveAcademyProfileMetadata(' : 'async function saveBehaviorProfile(', 'async function createPlannerRun(')
    ].join('\n'), ctx);
    return { ctx, account, profile: () => profile, accountWrites: () => accountWrites };
}

for (const existing of [undefined, { username: 'old_profile_handle', avatar: '/old.jpg', roadmapAnswers: { focus: 'User answer' }, version: 4, createdAt: '2025-01-01T00:00:00.000Z' }]) {
    test('Roadmap metadata never rewrites the account with ' + (existing ? 'a stale Academy profile' : 'no Academy profile'), async () => {
        const f = fixture(existing);
        const original = { ...f.account };
        const behaviorProfile = { recentCheckinCount: 1 };
        const plannerStats = { activeRoadmapId: 'roadmap-fixture' };

        const updated = await f.ctx.saveBehaviorProfile('member', behaviorProfile);
        await f.ctx.savePlannerStats('member', plannerStats);

        assert.equal(f.accountWrites(), 0);
        assert.deepEqual(f.account, original);
        assert.equal(updated.behaviorProfile.recentCheckinCount, 1);
        assert.equal(f.profile().behaviorProfile.recentCheckinCount, 1);
        assert.equal(f.profile().plannerStats.activeRoadmapId, 'roadmap-fixture');
        assert.equal(f.profile().username, existing?.username);
        assert.equal(f.profile().roadmapAnswers?.focus, existing?.roadmapAnswers.focus);
        if (existing) {
            assert.equal(f.profile().version, existing.version);
            assert.equal(f.profile().createdAt, existing.createdAt);
        }
    });
}

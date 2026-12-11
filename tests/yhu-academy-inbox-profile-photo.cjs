const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const repo = fs.readFileSync(require.resolve('../backend/repositories/realtimeSupabaseRepo'), 'utf8');
const snippet = (start, end) => repo.slice(repo.indexOf(start), repo.indexOf(end, repo.indexOf(start)));
const dm = (peer, extra = {}) => ({ room_type: 'dm', member_ids: ['me', peer], ...extra });
function setup(rows, { lookupError = false, legacy = {} } = {}) {
    let request;
    const query = {
        select(columns) { request.columns = columns; return this; },
        in(column, ids) { request.column = column; request.ids = Array.from(ids); return this; },
        abortSignal(signal) { request.signal = signal; return Promise.resolve(lookupError ? { error: { message: 'offline' } } : { data: rows }); }
    };
    const ctx = {
        Map, Set, AbortSignal, yhuSupabaseAdmin: {
            from(table) { request = { table }; return query; }
        },
        safeArray: v => Array.isArray(v) ? v : [],
        sanitizeText: (v, fallback = '') => v == null ? fallback : String(v).trim(),
        normalizeUserId: v => String(v ?? '').trim(),
        getUserDoc: async id => legacy[id] || null,
        buildUserSummary: doc => doc
    };
    vm.runInNewContext(snippet('function getDirectRoomPeerId(', 'function mapLiveRoomRow('), ctx);
    return { ctx, request: () => request };
}

test('fetches one mirror projection for exact visible DM peers, never names, group or unrelated IDs', async () => {
    const { ctx, request } = setup([
        { user_id: 'peer-a', avatar: null, profile_photo: null, photo_url: '/uploads/actual.jpg' },
        { user_id: 'peer-b', avatar: '/uploads/old.jpg', removed: true },
        { user_id: 'stray', avatar: '/uploads/stray.jpg' }
    ]);
    const rooms = [dm('peer-a'), dm('peer-a'), dm('peer-b'), dm('foreign', { member_ids: ['other', 'foreign'] }),
        { room_type: 'group', member_ids: ['me', 'group-peer'] }];
    const map = await ctx.loadAcademyDirectRoomAvatars(rooms, 'me');
    assert.deepEqual(request().ids, ['peer-a', 'peer-b']);
    assert.equal(request().column, 'user_id');
    assert.match(request().columns, /removed:data->profile_avatar_removed/);
    assert.equal(request().columns.includes('*'), false);
    assert.equal(map.get('peer-a'), '/uploads/actual.jpg');
    assert.equal(map.get('peer-b'), '');
    assert.equal(map.has('stray'), false);
});

test('profile photo beats stale realtime metadata and removal beats a previously uploaded photo', async () => {
    const { ctx } = setup([
        { user_id: 'peer-a', avatar: '/uploads/actual.jpg' },
        { user_id: 'peer-b', removed: true }
    ], { legacy: { 'peer-a': { id: 'peer-a', display_name: 'Same Name', avatar: '/images/logo.png' },
        'peer-b': { id: 'peer-b', display_name: 'Same Name', avatar: '/uploads/old.jpg' } } });
    const a = dm('peer-a'), b = dm('peer-b');
    const map = await ctx.loadAcademyDirectRoomAvatars([a, b], 'me');
    assert.equal((await ctx.enrichRoomForViewer(a, 'me', map)).avatar, '/uploads/actual.jpg');
    assert.equal((await ctx.enrichRoomForViewer(b, 'me', map)).avatarUrl, '');
});

test('optional profile lookup failure falls back to existing identity without borrowing another photo', async () => {
    const { ctx } = setup([], { lookupError: true, legacy: { peer: { id: 'peer', avatar: '/uploads/legacy.jpg' } } });
    const map = await ctx.loadAcademyDirectRoomAvatars([dm('peer')], 'me');
    assert.equal((await ctx.enrichRoomForViewer(dm('peer'), 'me', map)).avatar, '/uploads/legacy.jpg');
    assert.equal((await ctx.enrichRoomForViewer(dm('missing'), 'me', map)).avatar, '');
    assert.equal((await ctx.enrichRoomForViewer(dm('peer'), 'me')).avatar, '/uploads/legacy.jpg');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const now = '2026-10-01T12:00:00.000Z';
const A = 'qa-alice';
const B = 'qa-bob';
const C = 'qa-unrelated';

function fixture(initialRows = []) {
    const rows = structuredClone(initialRows);
    const users = new Map([[A, 'Alice QA'], [B, 'Bob QA'], [C, 'Unrelated QA']]);
    const reads = [];

    const table = {
        from(name) {
            assert.ok(['yhu_realtime_records', 'yhu_academy_member_profiles'].includes(name), name);
            const filters = [];
            let upsert, replacement, projection, removing = false, one = false;
            let start = 0, end = Infinity;
            const q = {
                select(columns) { projection = columns; return q; },
                delete() { removing = true; return q; },
                eq(k, v) { filters.push(row => row[k] === v); return q; },
                is(k, v) { filters.push(row => (row[k] ?? null) === v); return q; },
                contains(k, query) {
                    filters.push(row => Object.entries(query).every(([key, value]) => (
                        Array.isArray(value)
                            ? value.every(x => Array.isArray(row[k]?.[key]) && row[k][key].includes(x))
                            : row[k]?.[key] === value
                    )));
                    return q;
                },
                in(k, values) { filters.push(row => values.includes(row[k])); return q; },
                or(expr) {
                    assert.equal(expr, 'data->>room_scope.is.null,data->>room_scope.neq.universal');
                    filters.push(row => row.data?.room_scope !== 'universal');
                    return q;
                },
                order() { return q; },
                abortSignal() { return q; },
                limit(n) { end = n; return q; },
                range(i, j) { start = i; end = j + 1; return q; },
                single() { one = true; return q; },
                maybeSingle() { one = true; return q; },
                upsert(row) { upsert = row; return q; },
                update(row) { replacement = row; return q; },
                then(next, fail) {
                    return Promise.resolve().then(() => {
                        let matched = (name === 'yhu_realtime_records' ? rows : []).filter(row => filters.every(fn => fn(row)));
                        if (upsert) {
                            const at = rows.findIndex(row => row.source_document_path === upsert.source_document_path);
                            if (at < 0) rows.push(upsert);
                            else rows[at] = upsert;
                            matched = [upsert];
                        }
                        if (replacement) matched.forEach(row => Object.assign(row, replacement));
                        if (removing) {
                            for (const row of matched) rows.splice(rows.indexOf(row), 1);
                            matched = [];
                        }
                        if (projection?.includes('hidden_ids:data')) {
                            matched = matched.map(row => ({ source_document_id: row.source_document_id, room_id: row.room_id,
                                hidden_ids: row.data?.hidden_for_user_ids, legacy_hidden_ids: row.data?.hiddenForUserIds }));
                        }
                        if (matched.some(row => row.record_type === 'chat_message')) reads.push('history');
                        const data = matched.slice(start, end);
                        return { data: structuredClone(one ? data[0] ?? null : data), error: null };
                    }).then(next, fail);
                }
            };
            return q;
        }
    };

    function load(path, requires) {
        const context = {
            module: { exports: {} }, exports: {}, AbortSignal, console: { error() {} },
            require(id) {
                assert.ok(Object.hasOwn(requires, id), 'Unmocked require: ' + id);
                return requires[id];
            }
        };
        context.exports = context.module.exports;
        vm.runInNewContext(fs.readFileSync(require.resolve('../' + path), 'utf8'), context, { filename: path });
        return context.module.exports;
    }
    const repo = load('backend/repositories/realtimeSupabaseRepo.js', {
        crypto,
        '../../config/supabaseAdmin': { yhuSupabaseAdmin: table },
        './yhuUsersSupabaseRepo': {
            getByUid: async id => users.has(id) ? { user_id: id, full_name: users.get(id), display_name: users.get(id), account_status: 'active' } : null
        }
    });
    const controller = load('controllers/realtimeControllers.js', {
        '../backend/repositories/realtimeSupabaseRepo': repo
    });
    return { rows, reads, repo, controller };
}

function room(id, scope, data = {}) {
    return {
        record_type: 'chat_room', source_document_id: id, source_document_path: 'chatRooms/' + id,
        room_id: id, owner_user_id: A, created_at_source: now, updated_at_source: now, updated_at: now,
        data: { member_ids: [A, B], room_type: 'dm', ...(scope ? { room_scope: scope } : {}), ...data }
    };
}

function message(id, roomId) {
    return {
        record_type: 'chat_message', source_document_id: id, room_id: roomId, owner_user_id: B, created_at_source: now,
        data: { room: roomId, author_id: B, text: id, time: now }
    };
}

const ids = items => Array.from(items, row => row.id);

async function run(handler, req = {}) {
    const response = { statusCode: 200 };
    const res = {
        set() { return res; },
        status(code) { response.statusCode = code; return res; },
        json(body) { response.body = body; return res; }
    };
    await handler({ user: { id: A }, params: {}, query: {}, ...req }, res);
    return response;
}

test('Academy remains the default for legacy rooms; Universal lists only its own visible rooms', async () => {
    const { repo, controller } = fixture([
        room('legacy-academy'), room('new-academy', 'academy'), room('universal', 'universal'),
        room('hidden', 'universal', { hidden_for_user_ids: [A] })
    ]);

    assert.deepEqual(ids(await repo.getRooms(A)).sort(), ['legacy-academy', 'new-academy']);
    assert.deepEqual(ids(await repo.getRooms(A, 'universal')), ['universal']);
    assert.deepEqual(ids(await repo.getRooms(C, 'universal')), []);
    const def = await run(controller.getRooms);
    assert.equal(def.body.roomScope, 'academy');
    const uni = await run(controller.getRooms, { query: { scope: 'universal' } });
    assert.deepEqual(ids(uni.body.rooms), ['universal']);
    const invalid = await run(controller.getRooms, { query: { scope: ['academy', 'universal'] } });
    assert.equal(invalid.statusCode, 400);
});

test('same members have distinct deterministic rooms across Academy and Universal scopes', async () => {
    const { repo, rows } = fixture();
    const academy = await repo.createRoom({ userId: A, targetUserId: B, roomType: 'dm' });
    const universal = await repo.createRoom({ userId: A, targetUserId: B, roomType: 'dm', roomScope: 'universal' });
    assert.equal(academy.room.room_scope, 'academy');
    assert.equal(universal.room.room_scope, 'universal');
    assert.match(academy.room.id, /^dm_[a-f0-9]+$/);
    assert.match(universal.room.id, /^dm_universal_[a-f0-9]+$/);
    assert.notEqual(academy.room.id, universal.room.id);
    const reopen = await repo.createRoom({ userId: B, targetUserId: A, roomType: 'dm', roomScope: 'universal' });
    assert.equal(reopen.room.id, universal.room.id);
    assert.equal(reopen.reused, true);
    assert.equal(rows.length, 2);
    assert.deepEqual(ids(await repo.getRooms(B)), [academy.room.id]);
    assert.deepEqual(ids(await repo.getRooms(B, 'universal')), [universal.room.id]);
});

test('wrong-space REST history and non-members are rejected before querying messages', async () => {
    const { controller, reads } = fixture([
        room('legacy-academy'), room('universal', 'universal'),
        message('academy-history', 'legacy-academy'), message('universal-history', 'universal')
    ]);
    const history = (roomId, scope, user = A) => run(controller.getRoomMessages, {
        params: { id: roomId }, query: scope ? { scope } : {}, user: { id: user }
    });
    assert.equal((await history('legacy-academy', 'universal')).statusCode, 404);
    assert.equal((await history('universal')).statusCode, 404);
    assert.equal((await history('universal', 'universal', C)).statusCode, 403);
    assert.deepEqual(reads, []);
    assert.deepEqual(ids((await history('legacy-academy')).body.messages), ['academy-history']);
    assert.deepEqual(ids((await history('universal', 'universal')).body.messages), ['universal-history']);
});

test('Universal cannot read unregistered public Academy history; Academy keeps its legacy behavior', async () => {
    const { controller, reads } = fixture([message('academy-public-history', 'main-chat')]);
    const request = query => run(controller.getRoomMessages, { params: { id: 'main-chat' }, query });
    assert.equal((await request({ scope: 'universal' })).statusCode, 404);
    assert.deepEqual(reads, []);
    assert.deepEqual(ids((await request({})).body.messages), ['academy-public-history']);
});

test('a block in an Academy room also prevents creating a Universal conversation with that peer', async () => {
    const { repo, rows } = fixture([room('blocked-academy', undefined, { blocked_by_user_ids: [B] })]);
    for (const args of [
        { roomType: 'dm', targetUserId: B },
        { roomType: 'group', name: 'Group', memberUserIds: [B, C] }
    ]) {
        await assert.rejects(
            () => repo.createRoom({ userId: A, roomScope: 'universal', ...args }),
            error => error.statusCode === 403
        );
    }
    assert.equal(rows.length, 1);
});

test('Universal own-message edit, hide for me, and delete for everyone preserve sender and viewer boundaries', async () => {
    const roomId = 'u-actions';
    const messageId = 'own-text';
    const chat = room(roomId, 'universal', { last_message_id: messageId, last_message_text: messageId });
    const item = { ...message(messageId, roomId), id: 'message-db-id', updated_at: now };
    const { repo, controller } = fixture([{ ...chat, id: 'room-db-id' }, item]);
    await assert.rejects(() => repo.editChatMessage({ messageId, userId: A, text: 'Not mine' }), err => err.statusCode === 403);
    await assert.rejects(() => repo.deleteChatMessage({ messageId, userId: A }), err => err.statusCode === 403);
    await assert.rejects(() => repo.hideChatMessageForUser({ messageId, userId: C }), err => err.statusCode === 403 || err.statusCode === 404);
    const edit = await repo.editChatMessage({ messageId, userId: B, text: 'Edited message' });
    assert.equal(edit.message.text, 'Edited message');
    await repo.hideChatMessageForUser({ messageId, userId: B });
    assert.equal((await repo.getRooms(B,'universal'))[0].last_message_text, '');
    assert.equal((await repo.getRooms(A,'universal'))[0].last_message_text, 'Edited message');
    const history = userId => run(controller.getRoomMessages, { user:{id:userId}, params:{id:roomId}, query:{scope:'universal'} });
    assert.deepEqual(ids((await history(B)).body.messages), []);
    assert.deepEqual(ids((await history(A)).body.messages), [messageId]);
    await repo.deleteChatMessage({ messageId, userId: B });
    assert.deepEqual(ids((await history(A)).body.messages), []);
    assert.equal((await repo.getRooms(A,'universal'))[0].last_message_text, '');
});

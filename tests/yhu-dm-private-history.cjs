const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const load = name => fs.readFileSync(require.resolve('../' + name), 'utf8');

function socketFixture(allowed) {
    const source = load('server.js');
    const start = source.indexOf("    socket.on('joinRoom',");
    const end = source.indexOf("\n    });", start) + '\n    });'.length;
    const calls = [];
    let handler;
    const context = {
        console: { error() {} },
        socket: {
            user: { id: 'fixture-viewer' },
            on(name, listener) { assert.equal(name, 'joinRoom'); handler = listener; },
            join: (...args) => calls.push(['join', ...args]),
            emit: (name) => calls.push(['emit', name])
        },
        sanitizeText: value => String(value || '').trim(),
        canUserAccessRoom: (viewer, room) => { calls.push(['authorize', viewer, room]); return allowed; },
        realtimeSupabaseRepo: {
            getChatRoomForSocket: () => { calls.push(['resolve']); return true; }
        },
        loadAcademyChatHistoryFromSupabaseV2: () => { calls.push(['history']); return []; }
    };
    vm.runInNewContext(source.slice(start, end), context);
    return { calls, join: data => handler(data) };
}

test('REST-only subscription skips duplicate history after authorization', async () => {
    const { calls, join } = socketFixture(true);
    await join({ roomId: 'fixture-room', includeHistory: false });
    assert.deepEqual(calls, [
        ['authorize', 'fixture-viewer', 'fixture-room'],
        ['join', 'fixture-room']
    ]);
});

test('subscription opt-out cannot bypass room authorization', async () => {
    const { calls, join } = socketFixture(false);
    await join({ roomId: 'fixture-room', includeHistory: false });
    assert.deepEqual(calls, [
        ['authorize', 'fixture-viewer', 'fixture-room'],
        ['emit', 'socketRoomError']
    ]);
});

test('existing socket clients still receive history by default', async () => {
    for (const input of ['fixture-room', { roomId: 'fixture-room' }]) {
        const { calls, join } = socketFixture(true);
        await join(input);
        assert.deepEqual(calls, [
            ['authorize', 'fixture-viewer', 'fixture-room'],
            ['join', 'fixture-room'],
            ['resolve'],
            ['history'],
            ['emit', 'chatHistory']
        ]);
    }
});

test('authenticated REST history fetch receives only approved data and is private no-store', async () => {
    const source = load('controllers/realtimeControllers.js');
    const calls = [];
    const context = {
        exports: {},
        require: () => ({
            listChatMessages(room, viewer, limit) {
                calls.push([room, viewer, limit]);
                if (viewer !== 'fixture-viewer') throw Object.assign(new Error('Denied'), { statusCode: 403 });
                return [
                    { id: 'fixture-message', authorId: 'fixture-viewer' },
                    { id: 'legacy-own', authorId: 'linked-firebase' },
                    { id: 'someone-else', authorId: 'fixture-outside-author' },
                    { id: 'display-name-only', author: 'Same Display Name' }
                ];
            }
        }),
        console: { error() {} }
    };
    vm.runInNewContext(source, context);

    for (const [viewer, status] of [['fixture-viewer', 200], ['fixture-outsider', 403]]) {
        const res = {
            headers: {},
            statusCode: 200,
            set(name, value) { this.headers[name] = value; },
            status(code) { this.statusCode = code; return this; },
            json(payload) { this.payload = payload; }
        };
        await context.exports.getRoomMessages({ user: { id: viewer, firebaseUid: 'linked-firebase' }, params: { id: 'fixture-room' }, query: { limit: 100 } }, res);
        assert.equal(res.headers['Cache-Control'], 'private, no-store');
        assert.equal(res.statusCode, status);
        assert.equal(res.payload.messages?.[0]?.id, status === 200 ? 'fixture-message' : undefined);
        if (status === 200) {
            assert.equal(res.payload.viewerId, 'fixture-viewer');
            assert.deepEqual(Array.from(res.payload.messages, m => m.isOwnMessage), [true, true, false, false]);
        }
    }
    assert.deepEqual(calls, [
        ['fixture-room', 'fixture-viewer', 100],
        ['fixture-room', 'fixture-outsider', 100]
    ]);
});

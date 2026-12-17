
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const source = readFileSync(require.resolve('../frontend/src/features/academy/AcademyVideoWorkspace.jsx'), 'utf8');
const begin = source.indexOf('function VideoRtcSession(');
const end = source.indexOf('  function toggle(kind)', begin);
assert.ok(begin >= 0 && end > begin);
const effectSource = source.slice(begin, end) + '\n}\nVideoRtcSession';

function fixture() {
    const callbacks = new Map();
    const offers = [];
    const peers = [];
    const cleanup = [];
    let approveJoin;
    const socket = {
        id: 'guest-socket',
        connected: false,
        on(event, callback) { callbacks.set(event, callback); },
        timeout() { return this; },
        connect() { this.connected = true; callbacks.get('connect')(); },
        disconnect() { this.connected = false; },
        emit(event, data, reply) {
            if (event === 'academyVoice:join') approveJoin = reply;
            if (event === 'academyVoice:offer') offers.push(data.targetSocketId);
        }
    };
    const scope = {
        useYhuReviewedCopy: () => text => text,
        roomId: room => room.id,
        clean: value => String(value ?? '').trim(),
        useRef: current => ({ current }),
        useState: value => [value, () => {}],
        useEffect(setup) { const stop = setup(); if (stop) cleanup.push(stop); },
        getStoredAuthToken: () => '',
        io: () => socket,
        VIDEO_ICE_CONFIG: { iceServers: [] },
        RTCPeerConnection: class {
            constructor() { peers.push(this); }
            addTrack() {}
            async createOffer() { return { type: 'offer', sdp: 'test' }; }
            async setLocalDescription(offer) { this.localDescription = offer; }
            close() {}
        },
        console: { warn() {} }
    };
    runInNewContext(effectSource, scope)({
        room: { id: 'test-room' }, ensureMedia: async () => ({ getTracks: () => [] })
    });
    const flush = () => new Promise(setImmediate);
    const roster = {roomId: 'test-room', peers: [{socketId: 'host-socket', displayName: 'Host'}]};
    return {
        flush, offers, peers,
        ack(payload = roster) { approveJoin(null, {success: true, ...payload}); },
        async event(payload = roster) { await callbacks.get('academyVoice:peers')(payload); },
        disconnect() { socket.disconnect(); callbacks.get('disconnect')(); },
        reconnect() { socket.connect(); },
        close() { cleanup.reverse().forEach(stop => stop()); }
    };
}

for (const order of ['ack only', 'ack then event', 'event then ack']) {
    test('Video Lobby offers once with ' + order, async () => {
        const f = fixture();
        try {
            await f.flush();
            if (order === 'event then ack') void f.event();
            f.ack();
            if (order === 'ack then event') void f.event();
            await f.flush();
            assert.deepEqual(f.offers, ['host-socket']);
            assert.equal(f.peers.length, 1);
        } finally { f.close(); }
    });
}

test('ignores a different room, and reconnect replaces the previous peer', async () => {
    const f = fixture();
    try {
        await f.flush();
        await f.event({roomId: 'another-room', peers: [{socketId: 'ignored'}]});
        assert.deepEqual(f.offers, []);
        f.ack();
        await f.flush();
        f.disconnect();
        f.reconnect();
        f.ack();
        await f.flush();
        assert.deepEqual(f.offers, ['host-socket', 'host-socket']);
        assert.equal(f.peers.length, 2);
    } finally { f.close(); }
});

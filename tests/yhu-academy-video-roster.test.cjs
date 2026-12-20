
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

function fixture({ nativeRuntime, token = "" } = {}) {
    const callbacks = new Map();
    const socketCalls = [];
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
        getStoredAuthToken: () => token,
        window: { YHNativeRuntime: nativeRuntime },
        io: (...args) => { socketCalls.push(args); return socket; },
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
        flush, offers, peers, socketCalls,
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

test('an acknowledged video room does not depend on stale REST presence for host or connected guests', () => {
    const start = source.indexOf('function videoRoomStatus(')
    const resolve = runInNewContext(source.slice(start, begin) + '\nvideoRoomStatus', {})
    assert.equal(resolve({connected:false,isHost:true,hostPresent:true,remoteCount:1}), 'Connecting to video…')
    assert.equal(resolve({connected:true,isHost:true,hostPresent:false,remoteCount:0}), 'Room open. Waiting for participants.')
    assert.equal(resolve({connected:true,isHost:true,hostPresent:false,remoteCount:1}), 'Connected to room.')
    assert.equal(resolve({connected:true,isHost:false,hostPresent:false,remoteCount:1}), 'Connected to room.')
    assert.equal(resolve({connected:true,isHost:false,hostPresent:false,remoteCount:0}), 'Room joined. Waiting for host.')
    assert.equal(resolve({connected:true,isHost:false,hostPresent:true,remoteCount:0}), 'Room joined. Waiting for media.')
    assert.ok(source.includes('videoRoomStatus({ connected, isHost, hostPresent, remoteCount: peers.length })'))
})

test('video host starts socket setup directly once create returns the server host capability', async () => {
    const start = source.indexOf('  const createRoom =')
    const stop = source.indexOf('  return (', start)
    for (const fresh of [true, false]) {
        const calls = []
        const room = {id:'room', host_user_id:'host'}
        const create = runInNewContext(source.slice(start, stop) + '\ncreateRoom', {
            title:'QA', topic:'', clean:x=>x.trim(), roomId:r=>r.id,
            setCreateBusy:()=>{}, ensureMedia:async()=>calls.push('media'),
            apiFetch:async url=>{ calls.push(url); return fresh ? {room,viewerCanEnd:true} : {room} },
            setCreateOpen:()=>{}, setTitle:()=>{}, setTopic:()=>{}, setJoinError:()=>{},
            setActiveRoom:r=>calls.push(r.viewerCanEnd ? 'host-open' : 'incorrect'),
            loadRooms:async()=>calls.push('refresh'), joinRoom:async()=>calls.push('legacy-join'),
            stopMedia:()=>calls.push('unexpected-error'),
        })
        await create({preventDefault(){}})
        assert.deepEqual(calls, fresh ? ['media','/api/realtime/live-rooms','host-open','refresh'] : ['media','/api/realtime/live-rooms','legacy-join'])
    }
})

test('Academy Video targets production and permits polling fallback in the native app', async () => {
    const productionOrigin = 'https://www.younghustlersuniverse.com';
    const f = fixture({ token: 'fixture-token', nativeRuntime: { isNativeApp: () => true, productionOrigin } });
    try {
        await f.flush();
        assert.equal(f.socketCalls.length, 1);
        const [origin, options] = f.socketCalls[0];
        assert.equal(origin, productionOrigin);
        assert.equal(options.tryAllTransports, true);
        assert.deepEqual(Array.from(options.transports), ["websocket", "polling"]);
        assert.equal(options.auth.token, 'fixture-token');
        assert.equal(options.autoConnect, false);
        assert.equal(options.withCredentials, true);
    } finally { f.close(); }
});
test('Academy Video keeps the web and local development socket same-origin', async () => {
    for (const nativeRuntime of [undefined, {isNativeApp: () => false, productionOrigin: "https://www.younghustlersuniverse.com"}]) {
        const f = fixture({token: 'fixture-token', nativeRuntime});
        try {
            await f.flush();
            assert.equal(f.socketCalls.length, 1);
            assert.equal(f.socketCalls[0].length, 1);
            const [options] = f.socketCalls[0];
            assert.equal(options.tryAllTransports, undefined);
            assert.deepEqual(Array.from(options.transports), ["websocket", "polling"]);
            assert.equal(options.auth.token, 'fixture-token');
        } finally { f.close(); }
    }
});

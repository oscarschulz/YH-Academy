import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { ACADEMY_LIVE_ROOM_MAX_AGE_MS as DAY, scheduleAcademyRoomExpiry } from '../frontend/src/features/academy/academyLiveRoomExpiry.js'

const repo = readFileSync(new URL('../backend/repositories/realtimeSupabaseRepo.js', import.meta.url), 'utf8')
const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8')
function slice(source, a, b) {
    source = source.replace(/\r\n/g, "\n")
    const from = source.indexOf(a)
    const to = source.indexOf(b, from + a.length)
    assert.ok(from >= 0 && to > from)
    return source.slice(from, to)
}

test('the scheduled Supabase sweep ends only due live Voice and Video rooms and notifies each once', async () => {
    const ts = Date.parse('2026-12-18T08:00:00Z')
    const create = (type, suffix, age, status = 'live') => ({
        record_type:'live_room', source_document_id:type+'-'+suffix, source_document_path:'liveRooms/'+type+'-'+suffix,
        created_at_source:new Date(ts-age).toISOString(), updated_at:new Date(ts-500).toISOString(),
        data:{room_type:type,status,participant_ids:['host','guest'],participant_count:2}
    })
    const rows = ['voice','video'].flatMap(type=>[
        create(type,'due',DAY),create(type,'fresh',DAY-1),create(type,'manual',DAY,'ended')
    ])
    const events = [], evictions = []
    const value = (row,key) => key === 'data->>status' ? row.data.status : row[key]
    const yhuSupabaseAdmin = {from(table) {
        assert.equal(table,'yhu_realtime_records')
        const filters = []
        let updates, max = Infinity
        const read = () => rows.filter(row=>filters.every(f=>f(row))).slice(0,max)
        const query = {
            eq(key,v) { filters.push(row=>value(row,key)===v); return this },
            is(key,v) { return this.eq(key,v) },
            lte(key,v) { filters.push(row=>value(row,key)<=v); return this },
            order() {return this},
            limit(n) {max=n;return this},
            select() {return this},
            update(v) {updates=v;return this},
            async maybeSingle() {const row=read()[0]; if(row&&updates)Object.assign(row,updates); return {data:row??null,error:null}},
            then(resolve) {resolve({data:read().map(row=>structuredClone(row)),error:null})}
        }
        return query
    }}
    const canonical = vm.runInNewContext(
        slice(repo,'function mapLiveRoomRow(','function mapNotificationRow(') +
        '\n;({onLiveRoomExpired,sweepExpiredLiveRooms,markExpiredLiveRoomEnded,isLiveRoomJoinable,mapLiveRoomRow});',
        {TABLE:'yhu_realtime_records', yhuSupabaseAdmin, rowData:r=>r.data,
            sanitizeText:v=>String(v??'').trim(), safeArray:v=>Array.isArray(v)?v:[],
            mapTimestamp:v=>v||null, toInt:(v,d)=>Number(v??d),
            Date:class extends Date {static now(){return ts}}, console}
    )
    const manual = rows.find(r=>r.source_document_id==='voice-manual')
    const old = {...manual,data:{...manual.data,status:'live'}}
    const ctx = {
        realtimeSupabaseRepo:{...canonical,sweepExpiredLiveRooms:()=>canonical.sweepExpiredLiveRooms(ts)},
        liveRoomsCol:{where(){return this},limit(){return this},get:async()=>({docs:[]})},
        getAcademyVoiceSignalingRoom:id=>'lounge:'+id,
        io:{
            to:room=>({emit:(event,payload)=>events.push([room,event,payload.roomId,payload.reason])}),
            in:room=>({socketsLeave:target=>{assert.equal(room,target);evictions.push(target)}})
        },
        process:{env:{}}, sanitizeText:v=>String(v??'').trim(), Timestamp:{}, console,
        Date:class extends Date {constructor(...args){super(...(args.length?args:[ts]))}static now(){return ts}},
        yhLiveRoomAutoEndSweepInFlight:false
    }
    const sweep = vm.runInNewContext(slice(server,'function emitYHLiveRoomExpired(','/*\n * Canonical Plaza API gate.')+'\nautoEndExpiredYHLiveRooms',ctx)
    assert.equal(await canonical.markExpiredLiveRoomEnded(old,ts),null)
    assert.equal((await sweep('interval')).ended,2)
    assert.equal((await sweep('interval')).ended,0)
    assert.equal((await sweep('api-live-room-request')).ended,0)
    for(const type of ['voice','video']){
        const expired=rows.find(r=>r.source_document_id===type+'-due')
        const fresh=rows.find(r=>r.source_document_id===type+'-fresh')
        assert.equal(expired.data.status,'ended')
        assert.equal(expired.data.participant_count,0)
        assert.equal(expired.data.auto_end_reason,'24_hour_limit')
        assert.equal(canonical.isLiveRoomJoinable(canonical.mapLiveRoomRow(expired)),false)
        assert.equal(canonical.isLiveRoomJoinable(canonical.mapLiveRoomRow(fresh)),true)
        assert.equal(events.filter(e=>e[0]==='lounge:'+type+'-due'&&e[1]==='academyVoice:roomEnded'&&e[3]==='auto_ended_24h').length,1)
        assert.ok(evictions.includes('lounge:'+type+'-due'))
    }
    assert.equal(manual.data.status,'ended')
    assert.equal(manual.data.auto_end_reason,undefined)
})

test('client stops once at 24h, checks after returning to a backgrounded tab, and cancels on leave', () => {
    const start=Date.parse('2026-12-17T08:00:00Z')
    let current=start+DAY-1, serial=0, closed=0
    const queue=new Map(), listeners=new Set()
    const deps={now:()=>current,
        timers:{setTimeout(fn,wait){queue.set(++serial,{fn,wait});return serial},clearTimeout(id){queue.delete(id)}},
        visibility:{addEventListener(type,fn){assert.equal(type,'visibilitychange');listeners.add(fn)},removeEventListener(_,fn){listeners.delete(fn)}}
    }
    const stop=scheduleAcademyRoomExpiry(start,()=>closed++,deps)
    assert.equal([...queue.values()][0].wait,1)
    assert.equal(closed,0)
    current+=1
    const queued=[...queue.values()][0].fn
    ;[...listeners][0]()
    queued()
    assert.equal(closed,1)
    assert.equal(queue.size,0)
    assert.equal(listeners.size,0)
    stop()
    current=start
    const cancel=scheduleAcademyRoomExpiry(start,()=>closed++,deps)
    const stale=[...queue.values()][0].fn
    cancel()
    current+=DAY
    stale()
    assert.equal(closed,1)
    assert.equal(scheduleAcademyRoomExpiry(0,()=>closed++,deps),undefined)
    scheduleAcademyRoomExpiry(start,()=>closed++,deps)
    assert.equal(closed,2)
})

test('both live room views wire the expiry fallback to their existing media cleanup', () => {
    for(const kind of ['Voice','Video']){
        const source=readFileSync(new URL('../frontend/src/features/academy/Academy'+kind+'Workspace.jsx',import.meta.url),'utf8')
        assert.match(source,/scheduleAcademyRoomExpiry\(activeStartedAt, \(\) => (closeEndedRoom|handleRemoteRoomEnded)\(/)
        assert.match(source,kind==='Voice'?/cleanupRtc\(\{ emitLeave: reason/:/stopMedia\(\)\s+setActiveRoom\(null\)/)
    }
})

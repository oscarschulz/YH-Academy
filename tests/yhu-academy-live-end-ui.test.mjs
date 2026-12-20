import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { canEndAcademyLiveRoom } from '../frontend/src/features/academy/academyLiveRoomHost.js'

const session = id => [Buffer.from('{}').toString('base64url'), Buffer.from(JSON.stringify({ id })).toString('base64url'), 'fixture'].join('.')
test('End Live requires a matching active account and explicit server authorization', () => {
  for (const type of ['voice','video']) {
    const room = { room_type: type, host_user_id:'creator', viewerCanEnd:true }
    assert.equal(canEndAcademyLiveRoom(room, session('creator')), true)
    assert.equal(canEndAcademyLiveRoom(room, session('guest')), false)
    assert.equal(canEndAcademyLiveRoom({...room,viewerCanEnd:false}, session('creator')), false)
    assert.equal(canEndAcademyLiveRoom({...room,viewerCanEnd:'true'}, session('creator')), false)
    assert.equal(canEndAcademyLiveRoom({...room,host_user_id:''}, session('creator')), false)
    assert.equal(canEndAcademyLiveRoom(room, ''), false)
    assert.equal(canEndAcademyLiveRoom(room, 'malformed'), false)
    assert.equal(canEndAcademyLiveRoom({...room,host_user_id:undefined,hostUserId:'creator'}, session('creator')), true)
    assert.equal(canEndAcademyLiveRoom(null, session('creator')), false)
  }
})
test('Both lounges gate the button and recheck before confirming End Live', () => {
  for (const kind of ['Voice','Video']) {
    const jsx = readFileSync(new URL('../frontend/src/features/academy/Academy' + kind + 'Workspace.jsx', import.meta.url),'utf8')
    assert.match(jsx, /const isHost = canEndAcademyLiveRoom\(activeRoom, getStoredAuthToken\(\)\)/)
    assert.match(jsx, /if \(!canEndAcademyLiveRoom\((?:room|activeRoom), getStoredAuthToken\(\)\) \|\| !id/)
    assert.match(jsx, /\{isHost && \([\s\S]*?End Live/)
    assert.match(jsx, /Leave Room/)
  }
})

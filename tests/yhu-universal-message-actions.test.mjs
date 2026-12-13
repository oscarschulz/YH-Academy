
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import {applyUniversalMessageMutation, storeUniversalMessageMutation} from '../frontend/src/features/messages/universalMessageMutation.js'

test('message edits preserve ownership and reject an older socket event; a delete wins over late history and edits',()=>{
  const events=new Map(), msg={id:'one',authorId:'sender',text:'Original'}
  const first={id:'one',text:'First edit',editedAt:'2026-12-14T00:00:01Z'}
  const next={id:'one',text:'Latest edit',editedAt:'2026-12-14T00:00:02Z'}
  assert.equal(storeUniversalMessageMutation(events,next,'edit'),true)
  assert.equal(storeUniversalMessageMutation(events,first,'edit'),false)
  assert.equal(applyUniversalMessageMutation(msg,events.get('one')).text,'Latest edit')
  assert.equal(applyUniversalMessageMutation(msg,events.get('one')).authorId,'sender')
  const newest={...msg,text:'History edit',editedAt:'2026-12-14T00:00:03Z'}
  assert.equal(applyUniversalMessageMutation(newest,events.get('one')).text,'History edit')
  assert.equal(storeUniversalMessageMutation(events,{id:'one'},'delete-for-me'),true)
  assert.equal(storeUniversalMessageMutation(events,next,'edit'),false)
  assert.equal(applyUniversalMessageMutation(msg,events.get('one')),null)
  assert.equal(applyUniversalMessageMutation({...msg,id:'two'},events.get('two')).text,'Original')
})

test('viewer-only preview suppression keeps other members and unrelated rooms intact',async()=>{
  const repo=readFileSync(new URL('../backend/repositories/realtimeSupabaseRepo.js',import.meta.url),'utf8')
  const a=repo.indexOf('async function hideUniversalRoomPreviewsForViewer('),b=repo.indexOf('async function getRooms(',a)
  const rows=[{room_id:'d1',source_document_id:'one',hidden_ids:['sender']},{room_id:'d2',source_document_id:'two',legacy_hidden_ids:[]}]
  const rooms=[{id:'d1',last_message_id:'one',last_message_text:'Private preview'},{id:'d2',last_message_id:'two',last_message_text:'Visible preview'}]
  let reads=0
  const pipeline={select(){return this},eq(){return this},async in(column,ids){assert.equal(column,'source_document_id');assert.deepEqual([...ids],['one','two']);reads++;return {data:rows}}}
  const ctx={TABLE:'fixture',normalizeStringArray:value=>Array.isArray(value)?value:[],yhuSupabaseAdmin:{from:()=>pipeline}}
  vm.runInNewContext(repo.slice(a,b),ctx)
  const mine=await ctx.hideUniversalRoomPreviewsForViewer(rooms,'sender')
  const other=await ctx.hideUniversalRoomPreviewsForViewer(rooms,'recipient')
  assert.equal(mine[0].last_message_text,'')
  assert.equal(mine[1].last_message_text,'Visible preview')
  assert.equal(other[0].last_message_text,'Private preview')
  assert.equal(rooms[0].last_message_text,'Private preview')
  assert.equal(reads,2)
})

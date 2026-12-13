import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

function stubModule(file, dependencies) {
  const url = new URL('../' + file, import.meta.url)
  const nodeRequire = createRequire(url)
  const module = { exports: {} }
  const require = name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name]
    if (['crypto', 'node:crypto'].includes(name)) return nodeRequire(name)
    throw new Error('Unexpected fixture dependency: ' + name)
  }
  const factory = vm.runInThisContext('(function(module,exports,require,console) {' + readFileSync(url, 'utf8') + '\n})')
  factory(module, module.exports, require, { error() {}, warn() {} })
  return module.exports
}

function fixture({ blocked = false, disabled = false } = {}) {
  const rows = new Map(), requests = new Map(), notices = []
  let saved = 0, writes = 0
  const db = {
    from() {
      let insert, key, type, ids, column, category
      const read = () => rows.get(key) || null
      const q = {
        select: () => q,
        insert: row => { insert = row; return q },
        eq: (field, value) => {
          if (field === 'source_document_id') key = value
          if (field === 'record_type') type = value
          if (field === 'category') category = value
          return q
        },
        in: (col, values) => { column = col; ids = values; return q },
        order: () => q, limit: () => q, range: () => q,
        then(resolve, reject) {
          let result = [...rows.values()].filter(row => (!type || row.record_type === type) &&
            (!category || row.category === category) && (!ids || ids.includes(row[column])))
          return Promise.resolve({data:result, error:null}).then(resolve,reject)
        },
        maybeSingle: async () => ({ data: read(), error: null }),
        single: async () => {
          if (rows.has(insert.source_document_id)) return { data: null, error: { code: '23505' } }
          rows.set(insert.source_document_id, insert); saved++
          return { data: insert, error: null }
        }
      }
      return q
    }
  }
  const repo = stubModule('backend/repositories/plazaBusinessMessagesSupabaseRepo.js', {
    '../../config/supabaseAdmin': { yhuSupabaseAdmin: db },
  })
  const listings = { 'card-a': { userId:'a', name:'Alpha' }, 'card-b': { userId:'b', name:'Beta' }, 'card-c': { userId:'c', name:'Gamma', division:'federation' } }
  const directory = { getDirectoryProfileById: async id => listings[id] ? { division:'academy', ...listings[id], id } : null }
  const users = { getByUid: async id => ({ account_status: disabled && id === 'b' ? 'suspended' : '' }) }
  const protect = async (...args) => {
    if (blocked) throw Object.assign(new Error('blocked'), { statusCode:403 })
    return repo.assertBusinessDeliveryAllowed(...args)
  }
  const resolver = stubModule('backend/services/plazaDirectoryRecipient.js', {
    '../repositories/plazaDirectoryRegionsSupabaseRepo': directory,
    '../repositories/yhuUsersSupabaseRepo': users,
    '../repositories/plazaBusinessMessagesSupabaseRepo': { ...repo, assertBusinessDeliveryAllowed: protect },
  })
  const scripts = {
    '../backend/services/plazaDirectoryRecipient': resolver,
    '../backend/repositories/plazaDirectoryRegionsSupabaseRepo': directory,
    '../backend/repositories/yhuUsersSupabaseRepo': users,
    '../backend/repositories/plazaBusinessMessagesSupabaseRepo': {
      ...repo, listConversations:async () => [],
      addConversationReply: async (id, reply) => {
        const row = rows.get(id); row.data.messages.push({ ...reply, id:'real-msg' })
        return repo.mapConversationRow(row)
      }
    },
    '../backend/repositories/realtimeSupabaseRepo': { createNotification: async n => notices.push(n) },
    '../backend/services/plazaInteractionNotifications': { notifyPlazaInteraction: async n => notices.push(n) },
    '../backend/repositories/plazaBridgeRequestsSupabaseRepo': {
      listRequests: async () => ({ items:[] }),
      getRequestById: async id => [...requests.values()].find(item => item.id === id),
      createRequest: async payload => {
        const existing = requests.get(payload.clientRequestId)
        if (existing) return {created:false, duplicate:true, request:existing}
        const request = { ...payload, id:'request-' + ++writes }
        requests.set(payload.clientRequestId, request)
        return {created:true, request}
      },
      toViewerRequest: ({id,targetId,targetLabel,status}) => ({id,targetId,targetLabel,status}),
    }
  }
  const messages = stubModule('controllers/plazaBusinessMessagesSupabaseLiteControllers.js', scripts)
  const connection = stubModule('controllers/plazaBridgeRequestsSupabaseLiteControllers.js', scripts)
  async function call(fn, user, args = {}) {
    const res = { code:200, body:null, status(code){ this.code=code;return this },json(body){ this.body=body;return this } }
    await fn({ user: user ? { id:user, name:user === 'a' ? 'Alpha' : 'Beta', email:user+'@example.invalid' } : null, ...args }, res)
    return res
  }
  return { open:(user,id,body) => call(messages.createConversationFromMember,user,{params:{directoryId:id},body}),
    reply:(user,id) => call(messages.createConversationReply,user,{params:{id},body:{text:'Test message'}}),
    messageList:(user,id) => call(messages.getMessages,user,{query:{conversationId:id}}),
    request:(user,id,body) => call(connection.createRequest,user,{params:{directoryId:id},body}),
    requestList:(user,id) => call(connection.getRequests,user,{query:{requestId:id}}),
    rows, requests, notices, saved: () => saved }
}

test('Directory DM uses one round-trip-safe Plaza room, no auto-message or notification', async () => {
  const f = fixture()
  const opens = await Promise.all([f.open('a','card-b',{message:'ignore placeholder'}), f.open('a','card-b'), f.open('b','card-a')])
  assert.deepEqual(opens.map(result=>result.code).sort(),[200,200,201])
  assert.equal(f.saved(),1)
  const thread = opens[0].body.conversation
  assert.ok(opens.every(item=>item.body.conversation.id===thread.id))
  assert.equal(thread.directoryPeerName,'Beta')
  assert.deepEqual(thread.messages,[])
  assert.equal(f.notices.length,0)
  assert.equal((await f.messageList('b')).body.conversations[0].id, thread.id)
  assert.deepEqual((await f.messageList('outsider',thread.id)).body.conversations,[])
  assert.equal((await f.reply('a',thread.id)).body.reply.authorName,'Alpha')
  assert.equal((await f.open('a','card-b')).body.conversation.messages.length,1)
  assert.equal(f.notices[0].target,'plaza-directory-chat')
  assert.equal(f.notices[0].userId,'b')
})

test('Directory DM validates published listing, account, sender and screened policy', async () => {
  const f=fixture()
  assert.equal((await f.open('', 'card-b')).code,401)
  assert.equal((await f.open('a','card-a')).code,400)
  assert.equal((await f.open('a','b')).code,404)
  assert.equal((await f.open('a','card-c')).code,403)
  assert.equal((await fixture({blocked:true}).open('a','card-b')).code,403)
  assert.equal((await fixture({disabled:true}).open('a','card-b')).code,404)
  assert.equal(f.saved(),0)
})

test('Connection request goes to the resolved account, exact deep-link and one recipient notice on retry', async () => {
  const f=fixture()
  const form = { clientRequestId:'fixture-key', message:'Let us connect',targetUserId:'wrong',targetLabel:'wrong' }
  const first=await f.request('a','card-b',form)
  assert.equal(first.code,201)
  assert.equal(first.body.request.targetId,'card-b')
  assert.equal(f.requests.get('fixture-key').targetUserId,'b')
  assert.equal(f.requests.get('fixture-key').targetLabel,'Beta')
  assert.equal((await f.request('a','card-b',form)).code,200)
  assert.equal(f.notices.length,1)
  assert.equal(f.notices[0].recipient,'b')
  assert.equal((await f.requestList('b',first.body.request.id)).body.requests.length,1)
  assert.equal((await f.requestList('outsider',first.body.request.id)).body.requests.length,0)
})

test('Screened requests remain screened, and blocked and self requests are not saved', async () => {
  const f=fixture()
  const form={clientRequestId:'fixture-key', message:'Request an intro'}
  assert.equal((await f.request('a','card-a',form)).code,400)
  assert.equal((await f.request('a','card-b',{...form,message:' '})).code,400)
  assert.equal((await fixture({blocked:true}).request('a','card-b',form)).code,403)
  assert.equal((await f.request('a','card-c',form)).code,201)
  assert.equal(f.requests.get('fixture-key').sourceType,'member-screened')
  assert.equal(f.requests.get('fixture-key').targetUserId,'')
  assert.equal(f.notices.length,0)
})

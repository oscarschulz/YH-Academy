import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { feedPostIdsKey, mergeFeedCounts } from '../frontend/src/features/academy/academyFeedCounts.js'
const require = createRequire(import.meta.url)
const { Server } = require('socket.io')
const { io: client } = createRequire(new URL('../frontend/package.json', import.meta.url))('socket.io-client')
const { attachFeedCountWatch, signalFeedCountChange, normalizeFeedPostIds } = require('../backend/services/academyFeedCountEvents.js')

const source = readFileSync(new URL('../backend/repositories/academyCommunityFirestoreRepo.js', import.meta.url), 'utf8')
const handler = source.slice(source.indexOf('const FEED_ENGAGEMENT_FIELDS'), source.indexOf('async function listFeed('))

test('exact updates replace counts, including unlike/delete, without touching body or unmatched rows', () => {
  const base = [{id:'active', body:'unchanged', liked_by_me:true, like_count:5}, {id:'other', body:'same object'}]
  const next = mergeFeedCounts(base,[{postId:'active',likeCount:4,commentCount:2,shareCount:1,likedByMe:false}])
  assert.equal(next[0].like_count,4)
  assert.equal(next[0].commentCount,2)
  assert.equal(next[0].shareCount,1)
  assert.equal(next[0].liked_by_me,false)
  assert.equal(next[0].body,'unchanged')
  assert.equal(next[1],base[1])
  assert.equal(feedPostIdsKey(base,true),'active,other')
  assert.equal(mergeFeedCounts(next,[{postId:'active',likeCount:-1,commentCount:0,shareCount:0,likedByMe:false}]),next)
  assert.equal(normalizeFeedPostIds(['allowed','allowed','room with space',null]).join(','),'allowed')
})

test('actor and observer synchronize three committed interactions; visibility gates both subscriptions and counts', { timeout: 12000 }, async t => {
  const global = {post_id:'open',author_id:'actor',feed_scope:'global',hidden_for_user_ids:[]}
  const hidden = {post_id:'private',author_id:'actor',feed_scope:'niche',niche_key:'invite',hidden_for_user_ids:[]}
  let likes=0, comments=0
  const shares=[{...global,post_id:'hidden-share',source_id:'open',author_id:'blocked'}]
  const ctx = {
    normalizeFeedPostIds,
    normalizeUserId:v=>String(v||''),
    mapArray:v=>Array.isArray(v)?v:[],
    loadViewerRelationshipSetsV2:async()=>({}),
    getCommunityBlockedUserIdSetV3:async id=>new Set(id==='observer'?['blocked']:[]),
    getCommunityMemberNicheKeySetV2:async id=>new Set(id==='actor'?['invite']:[]),
    assertCommunityPostVisibleToViewerV4:async(row,id,c)=>{
      if(c.blockedUserIds.has(row.author_id) || (row.feed_scope==='niche'&&!c.joinedNicheKeys.has(row.niche_key)))
        throw Object.assign(new Error('not found'),{statusCode:404})
    },
    yhuSupabaseAdmin:{from:()=>({select(){return this},in(column,list){
      assert.equal(column,'post_id')
      return Promise.resolve({data:[global,hidden].filter(r=>list.includes(r.post_id))})
    }})},
    loadPostEngagementBatchV2:async(_,viewer)=>({likeCountByPost:new Map([['open',likes]]),
      commentCountByPost:new Map([['open',comments]]),likedPostIds:new Set(likes&&viewer==='actor'?['open']:[])}),
    listCommunityRowsPagedV2:async()=>shares,
  }
  vm.runInNewContext(handler,ctx)
  const http = createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost')
    if(url.pathname!=='/counts'){res.writeHead(404).end();return}
    const counts=await ctx.getFeedEngagementCounts('observer',url.searchParams.get('ids'))
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(counts))
  })
  const io=new Server(http)
  io.use((socket,next)=>{
    const id=socket.handshake.auth.id
    if(!['actor','observer'].includes(id))return next(new Error('Unauthorized'))
    socket.user={id}
    next()
  })
  io.on('connection',socket=>attachFeedCountWatch(socket,ctx.getFeedEngagementWatchIds))
  http.listen(0,'127.0.0.1')
  await once(http,'listening')
  const origin='http://127.0.0.1:'+http.address().port
  const actor=client(origin,{auth:{id:'actor'},transports:['websocket']})
  const observer=client(origin,{auth:{id:'observer'},transports:['websocket']})
  t.after(()=>{actor.disconnect();observer.disconnect();return io.close()})
  await Promise.all([once(actor,'connect'),once(observer,'connect')])
  const watching=once(observer,'academyFeed:countsChanged')
  observer.emit('academyFeed:watchCounts',['open','private'])
  await watching
  assert.equal(io.sockets.adapter.rooms.get('academy-feed-counts:open')?.size,1)
  assert.equal(io.sockets.adapter.rooms.has('academy-feed-counts:private'),false)
  const requested=origin+'/counts?ids=open,private'
  let view=[{id:'open',body:'keep'}]
  const run=async(change, expected)=>{
    change()
    const delivered=once(observer,'academyFeed:countsChanged')
    signalFeedCountChange(io,'open')
    assert.deepEqual(await delivered,['open'])
    const data = await fetch(requested).then(r=>r.json())
    assert.equal(data.length,1)
    view=mergeFeedCounts(view,data)
    assert.deepEqual([view[0].likeCount,view[0].commentCount,view[0].shareCount],expected)
    assert.equal(view[0].likedByMe,false)
  }
  await run(()=>{likes=1},[1,0,0])
  await run(()=>{comments=1},[1,1,0])
  await run(()=>{shares.push({...global, post_id:'share-mapped',source_id:'open'})},[1,1,1])
  // No push in this step: same read endpoint powers fallback/reconnect.
  likes=0
  const fallback = await fetch(requested).then(r=>r.json())
  assert.equal(mergeFeedCounts(view,fallback)[0].likeCount,0)
  assert.equal(mergeFeedCounts(view,fallback)[0].body,'keep')
})

test('each authenticated HTTP mutation signals only after a repository success', () => {
  const source=readFileSync(new URL('../controllers/academyCommunityControllers.js',import.meta.url),'utf8')
  for (const [label,write] of [['toggleLike','.togglePostLike('],['createComment','.createPostComment('],
    ['createPost','.createPost('],['deletePost','.deletePost('],['deleteComment','.deletePostComment(']]) {
    const start=source.indexOf('exports.'+label+' =')
    const end=source.indexOf('\nexports.',start+1)
    const part=source.slice(start,end<0?undefined:end)
    assert.ok(part.indexOf(write) >=0)
    assert.ok(part.indexOf('wakeAcademyFeedCounts(')>part.indexOf(write))
  }
})

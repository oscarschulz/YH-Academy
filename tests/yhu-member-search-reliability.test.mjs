import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const repo = read('../backend/repositories/academyCommunityFirestoreRepo.js')
const profileRepo = read('../backend/repositories/academyMemberProfileSupabaseRepo.js')
const controller = read('../controllers/academyCommunityControllers.js')
const frontend = read('../frontend/src/features/dashboard/DashboardUniverseSearch.jsx')
const between = (source, start, end) => {
  const a = source.indexOf(start)
  const b = source.indexOf(end, a + start.length)
  assert.ok(a >= 0 && b > a)
  return source.slice(a, b)
}

function directoryFixture({ failReads = [], failAccount = false } = {}) {
  const rows = [
    {id: '1', user_id: 'viewer', full_name: 'Ari Myself'},
    {id: '2', user_id: 'blocked', full_name: 'Ari Blocked'},
    {id: '3', user_id: 'deleted', full_name: 'Ari Deleted'},
    {id: '4', user_id: 'missing', full_name: 'Ari Missing'},
    {id: '5', user_id: 'suspended', full_name: 'Ari Suspended'},
    {id: '6', firebase_uid: 'good', full_name: 'Arie Member', username: '@ari-test',
      data: { searchTags: ['javascript'], profilePhoto: 'data:image/png;base64,dGVzdA==' },
      public_meta: { displayName: 'Arie Public' }, private_meta: { roleLabel: 'Designer' }},
    {id: '7', user_id: 'second', full_name: 'Arlo Visitor', avatar: '/test-avatar.webp'},
    {id: '8', user_id: 'other', full_name: 'Unrelated'}
  ]
  const calls = { profiles: [], photos: [], users: [], counts: [], posts: [] }
  const project = (row, fields) => Object.fromEntries(fields.split(',').map(field => {
    if (!field.includes(':')) return [field, row[field] ?? null]
    const [alias, json] = field.split(':')
    const [source, key] = json.split('->')
    return [alias, row[source]?.[key] ?? null]
  }))
  const account = uid => uid === 'missing' ? null : { is_deleted: uid === 'deleted', account_status: uid === 'suspended' ? 'suspended' : 'active' }
  const ctx = vm.createContext({
    sanitizeText: v => String(v ?? '').trim(), normalizeUserId: v => String(v ?? '').trim(),
    toInt: v => Number(v), mapArray: v => Array.isArray(v) ? v : [],
    setTimeout: f => f(),
    getFollowingIdsForUser: async () => ['good'],
    getCommunityBlockedUserIdSetV3: async () => new Set(['blocked']),
    getAcademyFollowerCount: async uid => { calls.counts.push(uid); return 7 },
    extractHashtagsFromText: body => Array.from(body.matchAll(/#(\w+)/g), match => match[1]),
    buildSearchPostPreview: body => body,
    yhuUsersSupabaseRepo: {
      getByUid: async uid => account(uid),
      getSearchVisibilityByUids: async ids => {
        calls.users.push(...ids)
        if (failAccount) throw new Error('lookup unavailable')
        return new Map(ids.map(uid => [uid, account(uid)]))
      }
    },
    yhuSupabaseAdmin: { from(table) {
      if (table === 'yhu_academy_feed_posts') return { select: () => ({
        eq() { return this }, order() { return this },
        limit() { calls.posts.push(table); return { data: [{author_id: 'good', body: '#design hello', author_snapshot: {displayName:'Arie'} }], error: null } }
      }) }
      if (table === 'yhu_academy_user_follows') return { select(fields) {
        assert.equal(fields, 'id,following_id')
        return { in(column, ids) {
          assert.equal(column, 'following_id')
          calls.counts.push(...ids)
          return { order(key) {
            assert.equal(key, 'id')
            return { limit() { return { data: Array.from(ids).flatMap(following_id =>
              Array.from({length:7}, (_, id) => ({id, following_id}))) } } }
          } }
        } }
      } }
      assert.equal(table, 'yhu_academy_member_profiles')
      return { select(fields) {
        assert.notEqual(fields, '*')
        return {
          limit(limit) {
            calls.profiles.push({ fields, limit })
            if (failReads.length) return { error: { code: failReads.shift(), message: 'fixture error' }}
            return { data: rows.slice(0, limit).map(row => project(row, fields)), error: null }
          },
          in(column, ids) {
            assert.equal(column, 'id')
            calls.photos.push(Array.from(ids))
            return { data: rows.filter(row => ids.includes(row.id)).map(row => project(row, fields)), error: null }
          }
        }
      }}
    }}
  })
  vm.runInContext(between(profileRepo, 'function cleanText(', 'function buildPayload(') + '\nconst academyMemberProfileSupabaseRepo = { rowToFirestoreUser };' +
    between(repo, 'function mapProfileRow(', '\nfunction ' + repo.slice(repo.indexOf('function mapProfileRow(')).split('\nfunction ')[1].split('(')[0]) +
    between(repo, 'function isDiscoverableAcademySearchAccount(', 'async function getMemberSocialCounts('), ctx)
  return { calls, run: (query, limit=24) => ctx.listAcademyMembers({viewerId:'viewer', query, limit}) }
}
const plain = value => JSON.parse(JSON.stringify(value))

test('directory preserves legacy aliases, visibility, photos, tags and following; hydrates only returned matches', async () => {
  const { calls, run } = directoryFixture()
  const members = plain(await run('ar', 1))
  assert.deepEqual(members.map(member => [member.id, member.display_name, member.avatar, member.followed_by_me, member.followers_count]), [
    ['good', 'Arie Public', 'data:image/png;base64,dGVzdA==', true, 7]
  ])
  assert.deepEqual(members[0].search_tags, ['javascript'])
  assert.equal(members[0].role_label, 'Designer')
  assert.equal(members[0].username, 'ari-test')
  assert.deepEqual(calls.photos, [['6'], ['6']])
  assert.deepEqual(calls.counts, ['good'])
  assert.equal(calls.profiles[0].limit, 300)
  assert.doesNotMatch(calls.profiles[0].fields, /avatar|photo|academy_application|data,|public_meta,/)
  assert.ok(calls.users.every(uid => uid !== 'viewer' && uid !== 'blocked'))
  assert.deepEqual(plain((await run('ar')).map(member => member.id)), ['good','second'])
})

test('tag search and empty search results keep their previous paths', async () => {
  const { calls, run } = directoryFixture()
  assert.equal((await run('javascript'))[0].id, 'good')
  assert.equal((await run('unmatched')).length, 0)
  assert.equal((await run('#design'))[0].matched_posts_count, 1)
  assert.equal(calls.posts.length, 1)
})

test('statement timeout retries once; persistent timeout maps to 503, not empty results', async () => {
  let f = directoryFixture({failReads:['57014']})
  assert.equal((await f.run('arie')).length, 1)
  assert.equal(f.calls.profiles.length, 2)
  f = directoryFixture({failReads:['57014','57014','57014']})
  await assert.rejects(f.run('arie'), {code:'ACADEMY_DIRECTORY_TIMEOUT'})
  assert.equal(f.calls.profiles.length, 2)
  f = directoryFixture({failReads:['42501']})
  await assert.rejects(f.run('arie'), /fixture error/)
  assert.equal(f.calls.profiles.length, 1)
  assert.match(controller, /ACADEMY_DIRECTORY_TIMEOUT[\s\S]{0,70}res\.status\(503\)/)
})

test('canonical lookup failure does not surface an unverified member or an incorrect empty list', async () => {
  await assert.rejects(directoryFixture({failAccount:true}).run('arie'), /lookup unavailable/)
})

async function searchFixture({ approved = false, academy = [], plaza = [], signal = new AbortController().signal } = {}, query = 'arie') {
  const calls=[]
  let cleared=false
  const ctx=vm.createContext({
    URLSearchParams, apiFetch: async (url, options) => {
      assert.equal(options.signal, signal)
      const source = url.startsWith('/api/plaza') ? 'plaza' : 'academy'
      calls.push(source)
      const members = source === 'plaza' ? plaza : academy
      if (members instanceof Error) throw members
      return {members}
    }
  })
  vm.runInContext(between(frontend,'function clean(', 'function getCurrentUserId('),ctx)
  const result=await ctx.requestSearch(query, async()=>approved, ()=>{cleared=true},signal)
  return { calls, cleared, result:plain(result) }
}
const arie={id:'arie', fullName:'Arie Test', username:'arie'}

test('unapproved accounts never request Plaza members; Academy results still appear', async () => {
  const f=await searchFixture({academy:[arie]})
  assert.deepEqual(f.calls,['academy'])
  assert.equal(f.result.members[0].id,'arie')
  assert.equal(f.result.partial,false)
})

test('approved account merges both sources and email never falls back to Academy', async () => {
  const f=await searchFixture({approved:true,academy:[arie],plaza:[arie]})
  assert.deepEqual(f.calls.sort(),['academy','plaza'])
  assert.equal(f.result.members.length,1)
  assert.deepEqual((await searchFixture({},'arie@example.com')).calls,[])
  assert.deepEqual((await searchFixture({approved:true},'arie@example.com')).calls,['plaza'])
})

test('errors are distinct from empty results, and revoked Plaza access clears the hint', async () => {
  await assert.rejects(searchFixture({academy:new Error('fixture internal error')}), /temporarily unavailable/)
  const partial=await searchFixture({approved:true,academy:new Error('fixture error'),plaza:[arie]})
  assert.equal(partial.result.partial,true)
  assert.equal(partial.result.members.length,1)
  const denial=Object.assign(new Error('Forbidden'), {status:403,data:{plazaAccessRequired:true}})
  const revoked=await searchFixture({approved:true,academy:[arie],plaza:denial})
  assert.equal(revoked.cleared,true)
  assert.equal(revoked.result.partial,false)
})


test('primary images do not fetch legacy photo copies', async () => {
  const { calls, run } = directoryFixture()
  assert.equal((await run('arlo'))[0].avatar, '/test-avatar.webp')
  assert.deepEqual(calls.photos, [['7']])
})

test('batched canonical visibility honors alias priority, excludes ambiguity and never fetches full accounts', async () => {
  const usersRepo = read('../backend/repositories/yhuUsersSupabaseRepo.js')
  const calls = []
  const accounts = [
    {user_id:'deleted', is_deleted:true},
    {firebase_uid:'deleted', is_deleted:false},
    {firebase_uid:'legacy', is_deleted:false},
    {firebase_uid:'ambiguous', is_deleted:false},
    {firebase_uid:'ambiguous', is_deleted:true},
    {source_document_id:'deep-legacy', account_status:'suspended'}
  ]
  const context = vm.createContext({
    TABLE:'yhu_users', cleanText:value => String(value || '').trim(),
    yhuSupabaseAdmin:{ from(table) {
      assert.equal(table, 'yhu_users')
      return { select(columns) {
        assert.match(columns, /^[a-z_]+,is_deleted,account_status$/)
        return { in(column, ids) {
          assert.equal(columns.split(',')[0], column)
          calls.push([column, Array.from(ids)])
          return {data:accounts.filter(row => ids.includes(row[column]))}
        } }
      } }
    } }
  })
  vm.runInContext(between(usersRepo,'async function getSearchVisibilityByUids(', 'function getCanonicalUidFromRow('),context)
  const results = await context.getSearchVisibilityByUids(['deleted','legacy','ambiguous','deep-legacy','unknown'])
  assert.equal(results.get('deleted').is_deleted,true)
  assert.equal(results.get('legacy').is_deleted,false)
  assert.equal(results.get('ambiguous'),null)
  assert.equal(results.get('deep-legacy').account_status,'suspended')
  assert.equal(results.has('unknown'),false)
  assert.deepEqual(calls[1],['firebase_uid',['legacy','ambiguous','deep-legacy','unknown']])
})

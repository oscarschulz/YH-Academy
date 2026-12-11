import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getProfilePostActions, isUsableProfileCover, mutateProfilePost } from '../frontend/src/features/profile/profilePostActions.mjs'

const own = { id: 'post/a', user_id: 'memberA', owned_by_me: true, can_edit: true, can_delete: true }
test('both avatar-cover renderers can reject portrait / unloaded images and accept new cropped covers', () => {
  assert.equal(isUsableProfileCover(600, 920), false)
  assert.equal(isUsableProfileCover(0, 0), false)
  assert.equal(isUsableProfileCover(1600, 600), true)
  assert.equal(isUsableProfileCover(620, 620), true)
})
test('only the owned post receives controls, with explicit denies respected', () => {
  assert.deepEqual(getProfilePostActions(own, 'memberA'), ['edit', 'delete'])
  assert.deepEqual(getProfilePostActions(own, 'memberB'), [])
  assert.deepEqual(getProfilePostActions({ id: 'legacy', user_id: 'memberA' }, 'memberA'), ['edit', 'delete'])
  assert.deepEqual(getProfilePostActions({ ...own, owned_by_me: false }, 'memberA'), [])
  assert.deepEqual(getProfilePostActions({ ...own, can_edit: false }, 'memberA'), ['delete'])
  assert.deepEqual(getProfilePostActions({ ...own, is_deleted: true }, 'memberA'), [])
})
test('edit sends trimmed body to encoded owner API and uses confirmed reply', async () => {
  const result = await mutateProfilePost(async (url, options) => {
    assert.equal(url, '/api/academy/feed/posts/post%2Fa')
    assert.deepEqual(options, { method: 'PATCH', body: '{"body":"hello"}' })
    return { post: { body: 'confirmed', edited_at: '2026-12-11' } }
  }, 'edit', own, 'memberA', ' hello ')
  assert.deepEqual(result, { body: 'confirmed', edited_at: '2026-12-11' })
})
test('delete completes only after confirmation response; rejected/empty/cross-owner writes do not submit', async () => {
  let calls = 0
  const request = async (url, options) => { calls++; assert.equal(url, '/api/academy/feed/posts/post%2Fa'); assert.deepEqual(options, { method: 'DELETE' }) }
  await assert.rejects(mutateProfilePost(request, 'edit', own, 'memberA', '  '), /empty/)
  await assert.rejects(mutateProfilePost(request, 'delete', own, 'memberB'), /unavailable/)
  assert.equal(calls, 0)
  assert.equal(await mutateProfilePost(request, 'delete', own, 'memberA'), null)
  assert.equal(calls, 1)
  await assert.rejects(mutateProfilePost(async () => { throw Error('API failed') }, 'delete', own, 'memberA'), /API failed/)
})

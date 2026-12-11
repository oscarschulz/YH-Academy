import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { feedAuthorRole, feedPostDisplayBody } from '../frontend/src/features/academy/academyFeedAuthor.js'

test('removes only the generic Academy Member role and preserves a real role', () => {
  assert.equal(feedAuthorRole({role_label:'Academy Member'}), '')
  assert.equal(feedAuthorRole({}), '')
  assert.equal(feedAuthorRole({roleLabel:'Instructor'}), 'Instructor')
})

test('hides the verified legacy attribution suffix without modifying post text', () => {
  const body = 'Caption\n\nShared from Fixture User (Academy Member)\n\n"Academy Member is a phrase."'
  const shared = {share: {sourcePostId:'fixture',author:{displayName:'Fixture User'}}}
  assert.equal(feedPostDisplayBody(shared, body), 'Caption\n\nShared from Fixture User\n\n"Academy Member is a phrase."')
  assert.equal(feedPostDisplayBody({}, body), body)
  assert.equal(feedPostDisplayBody({share:{sourcePostId:'fixture',author:{displayName:'Someone Else'}}}, body), body)
})

test('feed matches the profile by exact author ID and keeps the avatar optional', () => {
  const repo = readFileSync(new URL('../backend/repositories/academyCommunityFirestoreRepo.js', import.meta.url), 'utf8')
  const feed = readFileSync(new URL('../frontend/src/features/academy/AcademyCommunityWorkspace.jsx', import.meta.url), 'utf8')
  assert.match(repo, /loadPublicFeedAuthorAvatars\(authorIds\)/)
  assert.match(repo, /\.in\('user_id', ids\)/)
  assert.match(repo, /authorAvatar: authorAvatars.get\(authorId\)/)
  assert.match(repo, /typeof extras.authorAvatar === 'string' \? extras.authorAvatar : sanitizeText\(author.avatar\)/)
  assert.match(feed, /<MemberAvatar src=\{post.avatar\}/)
})

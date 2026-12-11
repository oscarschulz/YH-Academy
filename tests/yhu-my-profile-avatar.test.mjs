import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { selectProfileAvatar } from '../frontend/src/features/profile/profileAvatar.js'

test('no photo, cover only and old YH placeholders use the person icon', () => {
  for (const profile of [{}, { cover_photo: '/uploads/cover.jpg' }, { avatar: '/images/newlogojpg.jpg' },
    { avatarUrl: 'https://www.younghustlersuniverse.com/images/logo.png?v=1' }]) {
    assert.equal(selectProfileAvatar(profile, {}), '')
  }
})

test('keeps actual uploads even when the uploaded artwork is branded', () => {
  const file = '/uploads/profile/member-upload.avif'
  assert.equal(selectProfileAvatar({ avatar: file }, {}), file)
  assert.equal(selectProfileAvatar({ avatar: '/images/logo.png', profilePhoto: file }, {}), file)
  assert.equal(selectProfileAvatar({}, { avatar_url: file }), file)
  assert.equal(selectProfileAvatar({ avatar: 'https://example.test/avatar.png' }, { avatar: file }),
    'https://example.test/avatar.png')
})

test('confirmed removal does not resurrect old URLs from aliases or the other profile', () => {
  const old = { avatar: '/uploads/portrait.jpg' }
  assert.equal(selectProfileAvatar({ ...old, profile_avatar_removed: true }, old), '')
  assert.equal(selectProfileAvatar(undefined, { ...old, profileAvatarRemoved: true }), '')
})

test('uses the same fallback on the card, posts, and the edit/preview; failed images are removed', () => {
  const workspace = readFileSync(new URL('../frontend/src/features/profile/ProfileWorkspace.jsx', import.meta.url), 'utf8')
  assert.equal((workspace.match(/<ProfileAvatar src=/g) || []).length, 3)
  assert.match(workspace, /<ProfileAvatar src=\{removeAvatar \? '' : avatarPreview \|\| profile\?\.avatar\}/)
  assert.match(workspace, /<ProfileAvatarImage key=\{src\} src=\{src\}/)
  assert.match(workspace, /onError=\{\(\) => setStatus\('failed'\)\}/)
  assert.match(workspace, /<DefaultProfileAvatar \/>/)
})

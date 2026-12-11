import test from 'node:test'
import assert from 'node:assert/strict'
import {
  academyInboxAvatarPatchSources,
  academyInboxAvatarSources,
  normalizeAcademyInboxAvatar,
} from '../frontend/src/features/academy/academyInboxAvatar.js'

test('keeps valid HTTPS, storage, relative uploads and data avatars', () => {
  for (const [value, expected] of [
    ['  https://images.example.test/signed.png?token=fixture  ', 'https://images.example.test/signed.png?token=fixture'],
    ['https://storage.example.test/storage/v1/object/public/profiles/fake-avatar', 'https://storage.example.test/storage/v1/object/public/profiles/fake-avatar'],
    ['//images.example.test/a.jpg', 'https://images.example.test/a.jpg'],
    ['uploads/academy/profile/avatar name.jpg', '/uploads/academy/profile/avatar%20name.jpg'],
    ['/images/avatar.svg', '/images/avatar.svg'],
    ['data:image/png;base64,YQ==', 'data:image/png;base64,YQ=='],
  ]) assert.equal(normalizeAcademyInboxAvatar(value), expected)
})

test('discards invalid avatar placeholders and invalid URL schemes', () => {
  for (const value of [null, {}, 'null', 'undefined', 'default', 'N/A', '/settings', 'https://', 'javascript:alert(0)', 'data:image/svg+xml;base64,YQ==', 'https://user:password@example.test/profile.png', '\\example.test\\avatar.png']) {
    assert.equal(normalizeAcademyInboxAvatar(value), '', JSON.stringify(value))
  }
})

test('falls through malformed fields, retains alternate sources and removes duplicates', () => {
  assert.deepEqual(academyInboxAvatarSources({
    avatarUrl: '/images/first.png',
    avatar_url: 'javascript:void(0)',
    avatar: './images/first.png',
    recipientAvatarUrl: 'https://example.test/alternate.jpg',
  }), ['/images/first.png', 'https://example.test/alternate.jpg'])
})

test('first-party brand defaults yield the person fallback, while actual photos remain', () => {
  assert.deepEqual(academyInboxAvatarSources({
    avatarUrl: '/images/logo.png?old-default=1',
    avatar: 'https://www.younghustlersuniverse.com/images/newlogojpg.jpg',
    recipientAvatar: '/uploads/academy/profile/actual.jpg',
  }), ['/uploads/academy/profile/actual.jpg'])
  assert.equal(normalizeAcademyInboxAvatar('/pwa/yhu-gold-64.png'), '')
  assert.equal(normalizeAcademyInboxAvatar('https://example.test/images/logo.png'), 'https://example.test/images/logo.png')
})

test('partial room events preserve current avatar; explicit removal and replacement apply', () => {
  const current = ['/images/current.png']
  assert.equal(academyInboxAvatarPatchSources({ isMuted: true }, current), current)
  assert.deepEqual(academyInboxAvatarPatchSources({ avatar: '' }, current), [])
  assert.deepEqual(academyInboxAvatarPatchSources({ avatar: '/images/replacement.png' }, current), ['/images/replacement.png'])
})

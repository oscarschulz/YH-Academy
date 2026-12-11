import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dashboardProfileAvatarSources } from '../frontend/src/features/dashboard/dashboardProfileAvatar.js'

test('prefers the Academy own-profile upload and never uses a cover photo', () => {
  assert.deepEqual(dashboardProfileAvatarSources({
    avatar: 'uploads/academy/profile/avatar-fixture.jpg',
    cover_photo: '/images/cover.png',
  }, { avatar: 'https://example.test/older-photo.png' }), ['/uploads/academy/profile/avatar-fixture.jpg'])
  assert.deepEqual(dashboardProfileAvatarSources({ coverPhoto: '/images/real-cover.png' }), [])
})

test('filters legacy YH logo aliases, preserving valid clean fallback profile photos', () => {
  assert.deepEqual(dashboardProfileAvatarSources({
    avatar: '/images/logo.png',
    avatar_url: 'https://younghustlersuniverse.com/images/newlogojpg.jpg',
    profile_photo: 'https://example.test/profile/fixture.png?token=redacted',
  }), ['https://example.test/profile/fixture.png?token=redacted'])
  assert.deepEqual(dashboardProfileAvatarSources({ avatar: '/images/newlogojpg.jpg' }, {
    avatar: 'https://www.younghustlersuniverse.com/images/logo.avif',
    coverPhoto: 'https://example.test/cover.jpg',
  }), [])
  assert.deepEqual(dashboardProfileAvatarSources(undefined, {
    profilePicture: '/uploads/academy/profile/avatar-legacy.jpg',
  }), ['/uploads/academy/profile/avatar-legacy.jpg'])
})

test('confirmed removal cannot resurrect a previous profile photo from any source', () => {
  assert.deepEqual(dashboardProfileAvatarSources({
    profile_avatar_removed: true,
    avatar: '/uploads/academy/profile/avatar-old.jpg',
  }, { avatar: 'https://example.test/old.jpg' }), [])
  assert.deepEqual(dashboardProfileAvatarSources(undefined, { profileAvatarRemoved: true, avatar: '/images/old.jpg' }), [])
})

test('Dashboard renders only confirmed avatar sources, and the save broadcast happens after server confirmation', () => {
  const overview = readFileSync(new URL('../frontend/src/features/dashboard/DashboardOverview.jsx', import.meta.url), 'utf8')
  const edit = readFileSync(new URL('../frontend/src/features/profile/ProfileWorkspace.jsx', import.meta.url), 'utf8')
  assert.match(overview, /avatarSources: \[\]/)
  assert.match(overview, /<DashboardProfileAvatar sources=\{identity\?\.avatarSources\}/)
  assert.match(overview, /const confirmed = event\?\.type === 'yh:profile-updated' && event\.detail\?\.confirmedIdentity/)
  assert.ok(edit.indexOf('const saved = normalizeProfile(result.profile') < edit.indexOf("new CustomEvent('yh:profile-updated'"))
  assert.match(edit, /confirmedIdentity:\s*\{[^}]*avatar: savedAvatar/)
})

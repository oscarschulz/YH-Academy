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

test('only the reported uploaded logo is skipped; ordinary, external and larger photos are preserved', async () => {
  const { isReuploadedDashboardBrand } = await import('../frontend/src/features/dashboard/dashboardProfileAvatar.js')
  const origin = 'https://example.test'
  const profile = { src: '/uploads/header-fixture.avif', naturalWidth: 79, naturalHeight: 94 }
  const brandHash = '6eec3d3166923ace8788cfcf8f0e8da40dcfaa8c473fb6aeb603abbe3bc0e7d7'
  let onFetch = 0
  let hash = Buffer.from(brandHash, 'hex')
  const runtime = {
    location: { origin },
    async fetch(url, options) {
      onFetch += 1
      assert.equal(url, origin + profile.src)
      assert.equal(options.redirect, 'error')
      return new Response(new Uint8Array(3325), { headers: { 'content-type': 'image/avif' } })
    },
    crypto: { subtle: { async digest(algorithm) { assert.equal(algorithm, 'SHA-256'); return hash } } },
  }
  assert.equal(await isReuploadedDashboardBrand(profile, runtime), true)
  hash = Buffer.alloc(32)
  assert.equal(await isReuploadedDashboardBrand(profile, runtime), false)
  assert.equal(await isReuploadedDashboardBrand({ ...profile, naturalWidth: 80 }, runtime), false)
  assert.equal(await isReuploadedDashboardBrand({ ...profile, src: 'https://outside.test/portrait.avif' }, runtime), false)
  assert.equal(onFetch, 2)
  runtime.fetch = async () => { throw new Error('offline') }
  assert.equal(await isReuploadedDashboardBrand(profile, runtime), false)
})

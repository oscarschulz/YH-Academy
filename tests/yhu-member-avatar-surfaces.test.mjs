import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalizeAcademyInboxAvatar } from '../frontend/src/features/academy/academyInboxAvatar.js'
const read = file => readFileSync(new URL('../frontend/src/' + file, import.meta.url), 'utf8')

test('default logo or no source leaves the person icon; legitimate uploaded artwork is kept', () => {
  const upload = '/uploads/academy-profile/fixture-logo-artwork.jpg'
  assert.equal(normalizeAcademyInboxAvatar(undefined), '')
  assert.equal(normalizeAcademyInboxAvatar('/images/logo.png'), '')
  assert.equal(normalizeAcademyInboxAvatar(upload), upload)
  const avatar = read('app/MemberAvatar.jsx')
  assert.match(avatar, /map\(normalizeAcademyInboxAvatar\)/)
  assert.match(avatar, /<circle cx="12" cy="8"/)
  assert.match(avatar, /onError=\{next\}/)
  assert.match(avatar, /naturalWidth > 0/)
  assert.match(read('app/MemberAvatar.css'), /\.is-ready \+ \.yhu-member-photo-icon \{ visibility: hidden; \}/)
})

test('uses the shared avatar in both Dashboard DM positions and in the member surfaces', () => {
  const messages = read('features/messages/MessagesWorkspace.jsx')
  assert.match(messages, /<MemberAvatar src=\{room.avatar\}/)
  assert.match(messages, /<MemberAvatar src=\{activeRoom.avatar\}/)
  for (const file of ['dashboard/DashboardUniverseSearch','dashboard/DashboardSquad','business-chats/BusinessChatsWorkspace',
    'federation/FederationDirectoryWorkspace','plaza/PlazaDirectoryWorkspace','plaza/PlazaFeedWorkspace',
    'plaza/PlazaOpportunitiesWorkspace','referral/ReferralWorkspace','academy/AcademyShell','admin/AdminOverviewPage']) {
    assert.match(read('features/' + file + '.jsx'), /<MemberAvatar/)
  }
})

test('redacted Federation members still receive no photo; AI artwork and cover images are not replaced', () => {
  assert.match(read('features/federation/FederationDirectoryWorkspace.jsx'), /src=\{member.__redacted \? '' : member.avatar\}/)
  assert.match(read('features/academy/AcademyShell.jsx'), /\/assets\/yh-ai-robot-avatar.png/)
  assert.match(read('features/profile/ProfileWorkspace.jsx'), /ProfileCoverImage/)
})

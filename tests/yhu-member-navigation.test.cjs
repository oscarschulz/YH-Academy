const test = require('node:test')
const assert = require('node:assert/strict')

const nav = import('../frontend/src/app/memberNavigation.js')

test('member profile visits require a member ID, not an email, display name, or URL', async () => {
  const { memberProfilePath } = await nav
  assert.equal(memberProfilePath('abc_123'), '/dashboard?workspace=profile&memberId=abc_123')
  assert.equal(memberProfilePath('member:123'), '/dashboard?workspace=profile&memberId=member%3A123')
  for (const value of ['', 'someone@example.com', 'Display Name', '//foreign.test/id', '/api/x']) {
    assert.equal(memberProfilePath(value), '')
  }
})

test('direct chat opens in the Universal Inbox and preserves its room in return navigation', async () => {
  const { universalInboxPath, memberProfileReturn } = await nav
  assert.equal(universalInboxPath(), '/dashboard?workspace=universal-inbox')
  const room = universalInboxPath('one&two')
  assert.equal(room, '/dashboard?workspace=universal-inbox&inboxRoomId=one%26two')
  assert.equal(memberProfileReturn({ memberProfileFrom: room }), room)
  for (const value of ['//foreign.test', '/dashboard\\\\foreign.test', '/admin/example/panel', 'http://foreign.test/dashboard']) {
    assert.equal(memberProfileReturn({ memberProfileFrom: value }), '')
  }
})

test('old standalone Wallet links resolve to the Account Wallet, not Academy messages', async () => {
  const { walletPath } = await nav
  assert.equal(walletPath(), '/dashboard?workspace=wallet')
  assert.equal(walletPath('?workspace=messages&messagesRoomId=stale&from=shortcut', '#history'),
    '/dashboard?workspace=wallet&from=shortcut#history')
})

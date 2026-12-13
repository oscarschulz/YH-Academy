import test from 'node:test'
import assert from 'node:assert/strict'
import { profileUsername, isValidProfileUsername, readProfileUsernameAvailability } from '../frontend/src/features/profile/profileUsername.js'

test('profile username UI checks the same canonical value it saves', () => {
  assert.equal(profileUsername(' @Fresh.Name '), 'fresh.name')
  assert.equal(isValidProfileUsername('fresh.name'), true)
  for (const invalid of ['', 'invalid name', 'e@example.com', '///', 'a'.repeat(33), '___']) {
    assert.equal(isValidProfileUsername(invalid), false)
  }
})

test('missing and failed availability answers cannot be interpreted as available', async t => {
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({
    success: true,
    available: false,
  })))
  assert.equal(await readProfileUsernameAvailability('taken'), false)
  assert.equal(mocked.mock.calls[0].arguments[1].body, '{"username":"taken"}')
  mocked.mock.mockImplementation(async () => new Response(JSON.stringify({ success: true })))
  await assert.rejects(readProfileUsernameAvailability('unknown'), /Could not check/)
  mocked.mock.mockImplementation(async () => new Response(JSON.stringify({ success: false }), { status: 503 }))
  await assert.rejects(readProfileUsernameAvailability('outage'), /Could not check/)
})

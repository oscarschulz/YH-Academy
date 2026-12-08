import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatApplicationSubmittedAt as format } from '../src/features/admin/adminApplicationDate.mjs'

test('shows stored application date and time in the reviewer time zone', () => {
  const value = format('2026-12-08T20:25:00Z', 'en-US', 'Asia/Manila')
  assert.equal(value.iso, '2026-12-08T20:25:00.000Z')
  assert.match(value.label, /Dec 9, 2026/)
  assert.match(value.label, /4:25/)
  assert.match(value.label, /GMT\+8|PST|PHT/)
})
test('calendar dates stay on the original day with no invented time', () => {
  const value = format('2026-12-08', 'en-US', 'America/Los_Angeles')
  assert.deepEqual(value, { iso: '2026-12-08', label: 'Dec 8, 2026' })
})
test('missing, ambiguous, and impossible dates are not replaced with today', () => {
  for (const value of [null, undefined, '', 'Unknown', '12/08/26', '2026-12-08T20:25:00', '2026-02-30', '2026-02-30T20:25:00Z']) {
    assert.equal(format(value,'en-US','UTC'), null)
  }
})

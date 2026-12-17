import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import copy from '../backend/services/yhuFederationCopy.js'
import { cleanFederationOpportunityCopy } from '../frontend/src/app/presentationCopy.mjs'

test('new Federation opportunity headings use the right article and keep their location', () => {
  const format = copy.formatFederationOpportunityTitle
  assert.equal(format('Owner', 'Berlin, Germany'), 'Connect with an owner in Berlin, Germany')
  assert.equal(format('Operator'), 'Connect with an Operator')
  assert.equal(format('CEO'), 'Connect with a CEO')
  assert.equal(format('HR lead'), 'Connect with an HR lead')
  assert.equal(format('European partner'), 'Connect with a European partner')
  assert.equal(format('vendor'), 'Connect with a vendor')
  assert.equal(format(), 'Connect with a strategic contact')
})

test('existing request titles are repaired only for the known generated wording', () => {
  const clean = cleanFederationOpportunityCopy
  assert.equal(clean('Connect with a Owner in Berlin, Germany'), 'Connect with an owner in Berlin, Germany')
  assert.equal(clean('Connect with a Owner'), 'Connect with an owner')
  assert.equal(clean('Connect with a Owner-operated shop'), 'Connect with a Owner-operated shop')
  assert.equal(clean('An exact label supplied by a member'), 'An exact label supplied by a member')
})

test('member and admin title generators use the same formatter', async () => {
  for (const path of ['../server.js', '../routes/admin-auth-routes.js']) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8')
    assert.match(source, /formatFederationOpportunityTitle[(]\w+, location[)]/)
    assert.doesNotMatch(source, /Connect with a /)
  }
})

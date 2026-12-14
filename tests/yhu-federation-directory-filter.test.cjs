const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { buildFederationDirectoryFilter } = require('../backend/services/federationDirectoryFilter');
const archived = require('../backend/config/federationDirectoryHiddenTrials.json');
const digest = (id) => createHash('sha256').update(id).digest('hex');
const record = (uid, approved) => ({ uid, user: { hasFederationAccess: approved, name: 'Same Display Name' } });

test('matches only exact canonical IDs and leaves users and same-name listings intact', () => {
    const fixtures = [record('synthetic-trial-1', true), record('synthetic-other-1', true), record('synthetic-nonmember', false)];
    const visibility = buildFederationDirectoryFilter([digest('synthetic-trial-1')]);
    assert.deepEqual(fixtures.filter(visibility).map(record => record.uid), ['synthetic-other-1']);
    assert.equal(fixtures[0].user.hasFederationAccess, true);
    assert.deepEqual(fixtures.filter(buildFederationDirectoryFilter([])).map(record => record.uid),
        ['synthetic-trial-1', 'synthetic-other-1']);
});

test('production config uses distinct opaque match keys', () => {
    assert.equal(new Set(archived).size, archived.length);

    assert.ok(archived.every(key => /^[0-9a-f]{64}$/.test(key)));
});

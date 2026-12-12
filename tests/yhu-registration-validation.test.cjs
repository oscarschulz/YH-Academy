
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../controllers/authControllers.js'), 'utf8');
const section = (first, next) => source.slice(source.indexOf(first), source.indexOf(next));
function fixture(rows = [], lateRow = null, lookupDown = false) {
    const writes = [], mails = [];
    const usersCollection = () => ({
        where: (field, _eq, value) => ({ limit: () => ({
            field, value,
            get() { return read(this, rows); }
        }) }),
        doc: (id = 'new') => ({ id, update: async data => writes.push({ id, data }) })
    });
    function read(query, from) {
        if (lookupDown) throw Error('Unavailable');
        const docs = from.filter(row => row[query.field] === query.value)
            .map(row => ({ id: row.id, data: () => row }));
        return { docs, empty: docs.length === 0 };
    }
    const exports = {};
    vm.runInNewContext([
        section('function normalizeRegistrationUsername', 'const randomSuffix'),
        section('async function findUserByEmail(', 'async function findDeletedUsersByEmail'),
        section('async function findUserByUsername(', 'async function findDeletedUsersByUsername'),
        section('exports.checkRegistrationUsername', 'const AUTH_SESSION_EXPIRES_IN'),
        section('function isValidRegistrationProfilePhotoDataUrl', 'function isBlockedYhuIdentityRow'),
    ].join('\n'), {
        exports, usersCollection, process: { env: {} }, console: { error() {} },
        isDeletedAccountRecord: user => user.isDeleted,
        normalizeUniverseReferralCode: () => '', nowIso: () => '2026-12-12T03:55:00Z',
        geocodingService: { resolveLocation: async () => null },
        deriveRegistrationGeo: ({ city, country }) => ({ city, country }),
        normalizeGeoText: String,
        bcrypt: { genSalt: async () => 'salt', hash: async () => 'hash' },
        generateUniqueUniverseReferralCode: async () => 'FIXTURE',
        buildUniverseReferralAttribution: async () => null,
        verificationMailHtml: () => '', verificationMailText: () => '',
        resendVerificationMailHtml: () => '', resendVerificationMailText: () => '',
        sendOtpMail: async msg => mails.push(msg),
        firestore: { runTransaction: async fn => fn({
            get: async query => read(query, [...rows, ...(lateRow ? [lateRow] : [])]),
            create: (ref, data) => writes.push({ id: ref.id, data }),
        }) },
    });
    const request = async (handler, body) => {
        const res = {
            statusCode: 200, headers: {},
            status(n) { this.statusCode = n; return this; },
            set(k, v) { this.headers[k] = v; return this; },
            json(body) { this.body = body; return this; },
        };
        await exports[handler]({ body }, res);
        return res;
    };
    return { writes, mails, request };
}

const signup = {
    fullName: 'Fixture User', email: ' User@Example.invalid ', username: ' @Some-Name ',
    city: 'Fixture City', country: 'Fixture Country', password: 'fixture-only',
    profilePhotoDataUrl: 'data:image/png;base64,' + 'a'.repeat(204)
};
const existing = { id: 'existing', username: 'somename', email: 'user@example.invalid', isVerified: true };

test('public username check normalizes, ignores deleted accounts and exposes only availability', async () => {
    const f = fixture([existing, { username: 'deleted', isDeleted: true }]);
    const taken = await f.request('checkRegistrationUsername', { username: signup.username });
    assert.equal(taken.statusCode, 200);
    assert.equal(taken.body.available, false);
    assert.deepEqual(Object.keys(taken.body), ['success', 'available']);
    assert.equal(taken.headers['Cache-Control'], 'no-store');
    assert.equal((await f.request('checkRegistrationUsername', { username: 'deleted' })).body.available, true);
    assert.equal((await f.request('checkRegistrationUsername', { username: '--' })).statusCode, 400);
    assert.equal((await fixture([], null, true).request('checkRegistrationUsername', { username: 'name' })).statusCode, 503);
});

test('registration rejects taken username and verified email without account writes or email', async () => {
    const f = fixture([existing]);
    for (const [body, field] of [
        [signup, 'email'],
        [{ ...signup, email: 'other@example.invalid' }, 'username'],
    ]) {
        const result = await f.request('registerUser', body);
        assert.equal(result.statusCode, 409);
        assert.equal(result.body.field, field);
    }
    assert.equal(f.writes.length, 0);
    assert.equal(f.mails.length, 0);
});

test('signup transaction rechecks both fields before any write or OTP', async () => {
    for (const [row, field] of [
        [{ ...existing, email: 'other@example.invalid' }, 'username'],
        [{ ...existing, username: 'other' }, 'email'],
    ]) {
        const f = fixture([], row);
        const result = await f.request('registerUser', signup);
        assert.equal(result.statusCode, 409);
        assert.equal(result.body.field, field);
        assert.equal(f.writes.length, 0);
        assert.equal(f.mails.length, 0);
    }
});

test('photo is required on submission; fresh and pending signup keep their OTP flows', async () => {
    const f = fixture();
    const missing = await f.request('registerUser', { ...signup, profilePhotoDataUrl: '' });
    assert.equal(missing.statusCode, 400);
    assert.match(missing.body.message, /profile photo is required/);
    assert.equal(f.writes.length, 0);
    const fresh = await f.request('registerUser', signup);
    assert.equal(fresh.body.requiresVerification, true);
    assert.equal(f.writes[0].data.username, 'somename');
    assert.equal(f.writes[0].data.email, 'user@example.invalid');
    assert.equal(f.mails.length, 1);

    const pending = fixture([{ ...existing, isVerified: false }]);
    const resumed = await pending.request('registerUser', signup);
    assert.equal(resumed.body.pendingAccountExists, true);
    assert.equal(pending.writes.length, 1);
    assert.equal(pending.writes[0].id, 'existing');
    assert.equal(pending.writes[0].data.password, undefined);
    assert.equal(pending.mails.length, 1);
});

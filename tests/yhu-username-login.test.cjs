'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');
const bcrypt = require('bcrypt');
const source = readFileSync(require.resolve('../controllers/authControllers.js'), 'utf8');
function block(start, end) {
    return source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
}
const code = [
    block('function normalizeRegistrationUsername', 'const REGISTRATION_USERNAME_TAKEN'),
    block('function normalizeAccountStatusText', 'async function findUserByEmailAndOtp'),
    block('exports.loginUser =', 'exports.logoutUser =')
].join('\n');

const password = 'Synthet1c-valid-test-pass';
const hash = bcrypt.hashSync(password, 4);
const make = (id, username, email = id + '@example.invalid', extra = {}) =>
    ({ id, username, email, password: hash, isVerified: true, ...extra });

function harness(records, options = {}) {
    const checks = [];
    const lookups = [];
    const ctx = {
        exports: {},
        DELETED_ACCOUNT_MESSAGE: 'Account deleted.',
        resolveLocalSuperdevLogin: () => null,
        usersCollection: () => ({
            where(field, op, value) {
                assert.equal(op, '==');
                lookups.push([field, value]);
                return {
                    limit(size) {
                        return { async get() {
                            if (options.outage && field === 'username') throw Error('quota test');
                            const docs = records.filter(r => r[field] === value).slice(0, size)
                                .map(r => ({ id: r.id, data: () => r }));
                            return { empty: docs.length === 0, docs };
                        } };
                    }
                };
            }
        }),
        yhuSupabaseMirrorRepo: { isFirebaseQuotaError: error => error.message === 'quota test' },
        bcrypt: { compare: (given, actual) => { checks.push(actual); return bcrypt.compare(given, actual); } },
        ensureVerifiedYhuIdentity: async () => {},
        issueJwt: user => 'signed-for-' + user.id,
        setAuthCookie: (res, token) => { res.cookie = token; },
        publicUser: ({ id, username }) => ({ id, username }),
        console: { error() {} }
    };
    runInNewContext(code, ctx);
    return {
        checks, lookups,
        async login(identifier, provided = password) {
            const res = { statusCode: 200, status(code) { this.statusCode = code; return this; },
                json(body) { this.body = body; return this; } };
            await ctx.exports.loginUser({ body: { identifier, password: provided } }, res);
            return res;
        }
    };
}
test('a punctuated saved login alias reaches the single stored canonical username', async () => {
    const route = harness([make('canonical', 'fixture1')]);
    const res = await route.login('  @FiXtUrE#1  ');
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.user.id, 'canonical');
    assert.equal(res.cookie, 'signed-for-canonical');
    assert.equal(route.checks.length, 1);
});

test('plain usernames and case-insensitive email still sign in', async () => {
    const route = harness([make('canonical', 'fixture1', 'fixture+one@example.invalid')]);
    for (const alias of ['Fixture1', ' Fixture+One@Example.Invalid ']) {
        const res = await route.login(alias);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.user.id, 'canonical');
    }
});

test('an exact legacy username always precedes normalized fallback, even on a wrong password', async () => {
    const otherHash = bcrypt.hashSync('another-fixture-password', 4);
    const route = harness([make('legacy', 'fixture#1', undefined, { password: otherHash }),
        make('canonical', 'fixture1')]);
    const rejected = await route.login('fixture#1');
    assert.equal(rejected.statusCode, 400);
    assert.equal(rejected.cookie, undefined);
    assert.deepEqual(route.checks, [otherHash]);
    const accepted = await route.login('fixture#1', 'another-fixture-password');
    assert.equal(accepted.body.user.id, 'legacy');
});

test('wrong password on canonical fallback returns the same generic failure without a session', async () => {
    const route = harness([make('canonical', 'fixture1')]);
    const wrong = await route.login('fixture#1', 'wrong-fixture');
    const unknown = await route.login('nobody#1', 'wrong-fixture');
    assert.equal(wrong.statusCode, 400);
    assert.deepEqual(wrong.body, unknown.body);
    assert.equal(wrong.cookie, undefined);
});

test('ambiguous canonical usernames cannot receive a session by alias', async () => {
    const route = harness([make('first', 'fixture1'),make('second', 'fixture1')]);
    assert.equal((await route.login('fixture#1')).statusCode, 400);
    assert.equal(route.checks.length, 0);
});

test('deleted exact legacy names are not redirected to a different account', async () => {
    const route = harness([make('deleted', 'fixture#1', undefined, { isDeleted: true }),make('canonical', 'fixture1')]);
    assert.equal((await route.login('fixture#1')).statusCode, 410);
    assert.equal(route.checks.length, 0);
});

test('email-shaped and punctuation-only identifiers never trigger a canonical alias search', async () => {
    const route = harness([make('canonical', 'fixture1exampleinvalid')]);
    assert.equal((await route.login('fixture#1@example.invalid')).statusCode, 400);
    assert(!route.lookups.some(([,value]) => value === 'fixture1exampleinvalid'));
    assert.equal((await route.login('#---')).statusCode, 400);
    assert.equal(route.checks.length, 0);
});

test('the existing database-unavailable response does not open a session', async () => {
    const route = harness([], { outage: true });
    const result = await route.login('fixture#1');
    assert.equal(result.statusCode, 503);
    assert.equal(result.body.code, 'firebase_quota_exhausted');
    assert.equal(result.cookie, undefined);
});

test('a shared exact username requires email; each email selects its own account', async () => {
    const route = harness([make('first', 'shared'), make('second', 'shared')]);
    const result = await route.login('shared');
    assert.equal(result.statusCode, 400);
    assert.equal(result.cookie, undefined);
    assert.equal(route.checks.length, 0);
    assert.equal((await route.login('first@example.invalid')).body.user.id, 'first');
    assert.equal((await route.login('second@example.invalid')).body.user.id, 'second');
});

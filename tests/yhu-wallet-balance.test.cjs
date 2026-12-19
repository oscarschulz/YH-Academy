const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { createRequire } = require('node:module');
const { runInNewContext } = require('node:vm');
const test = require('node:test');

const repoRoot = resolve(__dirname, '..');
const open = file => readFileSync(resolve(repoRoot, file), 'utf8');

function localModule(file, replacements = {}) {
    const filename = resolve(repoRoot, file);
    const nativeRequire = createRequire(filename);
    const module = { exports: {} };
    runInNewContext(open(file), {
        module, exports: module.exports, console: { error() {}, warn() {} },
        require: key => Object.hasOwn(replacements, key) ? replacements[key] : nativeRequire(key),
        process: { env: {} }
    }, { filename });
    return module.exports;
}
function serial(value) { return JSON.parse(JSON.stringify(value)); }
function dbFixture(tables = {}, { failAfter, invalidSource } = {}) {
    const calls = [];
    let queryNumber = 0;
    const admin = {
        from(table) {
            const state = { table, filters: {} };
            const query = {
                select(fields) { state.fields = fields; return query; },
                eq(key, value) { state.filters[key] = value; return query; },
                order(key, options) { state.order = [key, options]; return query; },
                limit(limit) { state.limit = limit; return query; },
                gt(key, value) { state.gt = [key, value]; return query; },
                then(resolveQuery) {
                    calls.push(state);
                    const rows = (tables[table] || []).filter(row =>
                        Object.entries(state.filters).every(([key, value]) => row[key] === value) &&
                        (!state.gt || row[state.gt[0]] > state.gt[1])
                    ).sort((left, right) => left.source_document_path.localeCompare(right.source_document_path))
                        .slice(0, Math.min(state.limit, 3)); // Model a server cap below the requested page size.
                    queryNumber++;
                    if (queryNumber === failAfter) return resolveQuery({ error: { message: 'db error' }, data: null });
                    return resolveQuery({ error: null, data: table === invalidSource ? null : rows });
                }
            };
            return query;
        }
    };
    return { admin, calls };
}
const academyTable = 'yhu_academy_core_records';
const ledgerTable = 'yhu_payment_ledger_records';
const earning = (id, amount, extra = {}) => ({
    source_document_path: `users/member/academyLeadPayouts/${id}`,
    source_document_id: id, record_type: 'academyLeadPayouts', user_id: 'member',
    earning_status: 'approved', payment_status: 'paid', amount, currency: 'USD',
    source_division: 'federation', ...extra
});
const ledger = (id, amount, extra = {}) => ({
    source_document_path: `yhPayoutLedger/${id}`, source_document_id: id, receiver_uid: 'member',
    record_type: 'payout', source_division: 'academy', source_feature: 'universal_withdrawal',
    status: 'pending_review', amount, currency: 'USD', ...extra
});
const legacy = (id, amount, extra = {}) => ({
    id, data: () => ({ status: 'approved', paymentStatus: 'earned', amount, currency: 'USD', sourceDivision: 'academy', ...extra })
});

function setup({ tables, legacyRows = [], legacyUnavailable = false, dbOptions } = {}) {
    const db = dbFixture(tables, dbOptions);
    const firestore = {
        collection: key => {
            assert.equal(key, 'users');
            return { doc: uid => {
                assert.equal(uid, 'member');
                return { collection: name => {
                    assert.equal(name, 'academyLeadPayouts');
                    return { get: async () => {
                        if (legacyUnavailable) throw Error('firestore down');
                        return { docs: legacyRows };
                    } };
                } };
            } };
        }
    };
    const academy = localModule('backend/repositories/academySupabaseRepo.js', {
        '../../config/firebaseAdmin': { firestore }, '../../config/supabaseAdmin': { yhuSupabaseAdmin: db.admin },
        './academyMemberProfileSupabaseRepo': {}, './yhuUsersSupabaseRepo': {}
    });
    const ledgerModule = localModule('backend/repositories/paymentLedgerSupabaseRepo.js', {
        '../../config/supabaseAdmin': { yhuSupabaseAdmin: db.admin },
        '../../config/firebaseAdmin': { firestore: { collection: () => ({}) } },
        './yhuUsersSupabaseRepo': {}
    });
    const wrapped = localModule('backend/repositories/paymentLedgerRepo.js', { './paymentLedgerSupabaseRepo': ledgerModule });
    assert.equal(wrapped.listWalletReservationRows, ledgerModule.listWalletReservationRows);
    const requests = [];
    const original = open('controllers/paymentControllers.js');
    const helpersStart = original.indexOf('function cleanText(');
    const helpersEnd = original.indexOf('function getPaymentOptions(');
    const start = original.indexOf('function normalizeWithdrawalCurrency(');
    const end = original.indexOf('async function listMyPayouts(', start);
    assert.ok(helpersStart >= 0 && helpersEnd > helpersStart && start >= 0 && end > start);
    const exposed = runInNewContext(
        original.slice(helpersStart, helpersEnd) + original.slice(start, end) +
        '\n({ resolveAcademyWithdrawalBalance, getMyPayoutBalance, createWithdrawalRequest });',
        {
            firestore, academySupabaseRepo: academy, console: { error() {} },
            paymentLedgerRepo: {
                ...wrapped,
                createPayoutRequest: async payload => { requests.push(payload); return { id: 'test-only', status: 'pending_review' }; }
            }
        }
    );
    return { ...exposed, requests, calls: db.calls };
}
function response() {
    return { code: 200, body: null, headers: {},
        status(code) { this.code = code; return this; },
        json(body) { this.body = body; return this; },
        setHeader(key, value) { this.headers[key] = value; }
    };
}

test('real Wallet resolves paged canonical and legacy earnings and reserves once', async () => {
    const f = setup({
        legacyRows: [
            legacy('fedreq_shared', 700), legacy('fedreq_paid', 900),
            legacy('plaza_legacy', 10, { sourceDivision: 'plaza' }),
            legacy('earning_ordinary', 10)
        ],
        tables: {
            [academyTable]: [
                earning('fedreq_shared', 20), earning('fedreq_paid', 18, { payout_status: 'paid' }),
                earning('fedreq_unique', 15), earning('other_currency', 500, { currency: 'EUR' }),
                earning('not_released', 90, { earning_status: 'pending_review' }),
                earning('other_member', 500, { user_id: 'not-member' })
            ],
            [ledgerTable]: [
                ledger('referral', 5, { source_feature: 'universe_referral_withdrawal' }),
                ledger('earning_ordinary', 10, { source_feature: 'academy_lead_mission_approval', provider_status: 'earned', status: 'approved' }),
                ledger('independent', 4), ledger('processing', 7, { status: 'processing' }),
                ledger('paid', 3, { status: 'paid' }), ledger('failed', 500, { status: 'failed' }),
                ledger('forex', 500, { currency: 'EUR' }), ledger('other_member', 500, { receiver_uid: 'not-member' })
            ]
        }
    });
    const total = await f.resolveAcademyWithdrawalBalance('member');
    assert.equal(total.approvedEarnings, 55);
    assert.equal(total.reservedWithdrawals, 14);
    assert.equal(total.available, 41);
    assert.equal(total.divisionBreakdown.federation.approvedEarnings, 35);
    assert.equal(total.divisionBreakdown.plaza.approvedEarnings, 10);
    assert.equal(total.divisionBreakdown.academy.approvedEarnings, 10);
    for (const table of [academyTable, ledgerTable]) {
        const pages = f.calls.filter(call => call.table === table);
        assert.ok(pages.length >= 3);
        assert.deepEqual(serial(pages[0].order), ['source_document_path', { ascending: true }]);
        assert.equal(pages[1].gt[0], 'source_document_path');
        assert.ok(!pages[0].fields.includes('accountNumber'));
        assert.notEqual(pages[0].fields, '*');
    }
    assert.ok(!f.calls.find(call => call.table === academyTable).fields.split(',').includes('status'));
});

test('only the exact approved earned mirror is ignored; processing or mismatch stays reserved', async () => {
    const legacyRows = [legacy('earning_abc', 20)];
    for (const change of [{ status: 'processing' }, { amount: 19 }, { provider_status: '' }, { source_feature: 'member_withdrawal' }]) {
        const f = setup({ legacyRows, tables: { [ledgerTable]: [
            ledger('earning_abc', 20, { status: 'approved', provider_status: 'earned', source_feature: 'academy_lead_mission_approval', ...change })
        ] } });
        const balance = await f.resolveAcademyWithdrawalBalance('member');
        assert.ok(balance.available < 20);
    }
});

test('source errors including a later page give retryable unavailable instead of zero or a write', async () => {
    for (const option of [
        { legacyUnavailable: true },
        { dbOptions: { invalidSource: academyTable } },
        { dbOptions: { invalidSource: ledgerTable } },
        { tables: { [academyTable]: [earning('one', 30), earning('two', 40), earning('three', 80), earning('four', 90)] },
            dbOptions: { failAfter: 3 } }
    ]) {
        const f = setup(option);
        const get = response();
        const req = { user: { id: 'member' }, query: {}, body: { amount: 1 } };
        await f.getMyPayoutBalance(req, get);
        assert.equal(get.code, 503);
        assert.equal(get.headers['Cache-Control'], 'private, no-store');
        assert.equal(get.body.code, 'wallet_balance_unavailable');
        assert.equal(get.body.retryable, true);
        assert.ok(!get.body.balance);
        const post = response();
        // A failed source must also independently stop the withdrawal handler.
        const postF = setup(option);
        await postF.createWithdrawalRequest(req, post);
        assert.equal(post.code, 503);
        assert.equal(post.body.code, 'wallet_balance_unavailable');
        assert.deepEqual(postF.requests, []);
    }
});

test('successful zero funds is distinct from unavailable; a covered test request still posts once', async () => {
    const req = { user: { id: 'member' }, query: {}, body: { amount: 1 } };
    const f = setup();
    const result = response();
    await f.getMyPayoutBalance(req, result);
    assert.equal(result.code, 200);
    assert.equal(result.body.balance.available, 0);
    const rejected = response();
    await f.createWithdrawalRequest(req, rejected);
    assert.equal(rejected.code, 400);
    assert.deepEqual(f.requests, []);
    const payable = setup({ tables: { [academyTable]: [earning('fedreq_001', 2)] } });
    const accepted = response();
    await payable.createWithdrawalRequest(req, accepted);
    assert.equal(accepted.code, 201);
    assert.equal(payable.requests.length, 1);
    assert.equal(payable.requests[0].amount, 1);
});

test('Wallet UI no longer reads cached financial amounts or enables submit without fresh funds', () => {
    const ui = open('frontend/src/features/wallet/WalletWorkspace.jsx');
    assert.match(ui, /const balance = verifiedBalance\?\.currency === withdrawal\.currency/);
    assert.match(ui, /if \(!balance \|\| loading \|\| submitting\) return/);
    assert.match(ui, /disabled=\{submitting \|\| loading \|\| !balance\}/);
    assert.match(ui, /activeTab === 'referral-money' && <ReferralMoneyPanel\s*\//);
    assert.doesNotMatch(ui, /snapshot\??\.balance/);
});

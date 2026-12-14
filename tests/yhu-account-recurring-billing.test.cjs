'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {
    stopAccountRecurringStripeBilling, runWithAccountBillingLock, withAccountBillingLock
} = require('../backend/services/yhuAccountRecurringBilling');

const uid = 'member-one';
const badge = (division = 'academy', userId = uid) => ({
    kind: 'verified_badge', userId, badgeDivision: division, billingPlan: 'monthly', paymentLedgerId: 'ledger'
});
const learn = { kind: 'academy_learn_from_access', userId: uid, accessType: 'monthly', paymentLedgerId: 'learn' };
const sub = (id, metadata = badge(), status = 'active') => ({ id, metadata, status, livemode: true });
const session = (id, metadata = badge(), mode = 'subscription') => ({ id, metadata, mode, status: 'open', livemode: true });

function fixture({ records = [], open = [], onExpire, onCancel, onList, pageSize = 2 } = {}) {
    const subscriptions = new Map(records.map(record => [record.id, record]));
    const sessions = new Map(open.map(record => [record.id, record]));
    const actions = [];
    const page = (all, opts) => {
        const offset = opts.starting_after ? all.findIndex(r => r.id === opts.starting_after) + 1 : 0;
        return { data: all.slice(offset, offset + pageSize), has_more: offset + pageSize < all.length };
    };
    const stripe = {
        subscriptions: {
            list: async params => {
                onList?.();
                return page([...subscriptions.values()], params);
            },
            retrieve: async id => subscriptions.get(id),
            cancel: async (id, options) => {
                actions.push(['cancel', id, options]);
                if (onCancel) return onCancel(id, subscriptions);
                const current = { ...subscriptions.get(id), status: 'canceled' };
                subscriptions.set(id, current);
                return current;
            }
        },
        checkout: { sessions: {
            list: async params => {
                assert.equal(params.status, 'open');
                return page([...sessions.values()].filter(s => s.status === 'open'), params);
            },
            retrieve: async id => sessions.get(id),
            expire: async id => {
                actions.push(['expire', id]);
                if (onExpire) return onExpire(id, sessions, subscriptions);
                const current = { ...sessions.get(id), status: 'expired' };
                sessions.set(id, current);
                return current;
            }
        } }
    };
    return { run: () => stopAccountRecurringStripeBilling({ stripe, uid, live: true }), actions, subscriptions };
}

test('expires subscription checkouts, then cancels all three products without proration or invoicing', async () => {
    const f = fixture({
        open: [session('cs_yha'), session('cs_alien', badge('academy', 'other')),
            session('cs_once', badge(), 'payment'), session('cs_learn', learn)],
        records: [sub('sub_yha'), sub('sub_alien', badge('academy', 'other')),
            sub('sub_yhf', badge('federation'), 'past_due'), sub('sub_learn', learn, 'trialing'),
            sub('sub_old', badge(), 'canceled'), { ...sub('sub_test'), livemode: false },
            sub('sub_other_brand', { ...badge(), kind: 'not_yhu' }), sub('sub_lifetime', { ...badge(), billingPlan: 'lifetime' })]
    });
    assert.equal(await f.run(), true);
    assert.deepEqual(f.actions, [
        ['expire', 'cs_yha'], ['expire', 'cs_learn'],
        ...['sub_yha', 'sub_yhf', 'sub_learn'].map(id => ['cancel', id, { invoice_now: false, prorate: false }])
    ]);
    assert.equal(await f.run(), true);
    assert.equal(f.actions.length, 5);
});

test('cancels exactly once if a checkout completes as Stripe is expiring it', async () => {
    const f = fixture({ open: [session('cs_proceed')], onExpire(id, sessions, subscriptions) {
        sessions.set(id, { ...sessions.get(id), status: 'complete', subscription: 'sub_new' });
        subscriptions.set('sub_new', sub('sub_new'));
        throw Error('already complete');
    } });
    assert.equal(await f.run(), true);
    assert.equal(f.actions.filter(action => action[0] === 'cancel').length, 1);
});

test('a transport error is safe only if a fresh Stripe read confirms cancellation', async () => {
    const f = fixture({ records: [sub('sub_still_active')], onCancel() { throw Error('timeout'); } });
    await assert.rejects(f.run(), { code: 'account_deletion_billing_unconfirmed' });
    const retry = fixture({ records: [sub('sub_retry')], onCancel(id, subscriptions) {
        subscriptions.set(id, sub(id, badge(), 'canceled'));
        throw Error('timeout after Stripe committed');
    } });
    assert.equal(await retry.run(), true);
});

test('an ownership mismatch on a fresh read blocks cancellation and completion', async () => {
    const f = fixture({ open: [session('cs_conflicting')], onExpire(id, sessions, subscriptions) {
        sessions.set(id, { ...sessions.get(id), status: 'complete', subscription: 'sub_other' });
        subscriptions.set('sub_other', sub('sub_other', badge('academy', 'other')));
        throw Error('already complete');
    } });
    await assert.rejects(f.run(), { code: 'account_deletion_billing_unconfirmed' });
    assert.deepEqual(f.actions, [['expire', 'cs_conflicting']]);
});

test('no recurring billing is a valid result only after Stripe can be read', async () => {
    assert.equal(await fixture().run(), true);
    await assert.rejects(fixture({ onList() { throw Error('offline'); } }).run(), /offline/);
});

function database() {
    const rows = new Map();
    return {
        collection: name => ({ doc: key => name + '/' + key }),
        async runTransaction(fn) {
            return fn({
                get: async key => ({ exists: rows.has(key), data: () => rows.get(key) }),
                set: (key, value) => rows.set(key, value),
                delete: key => rows.delete(key)
            });
        }
    };
}
function response() {
    return {
        headersSent: false, statusCode: 200, status(code) { this.statusCode = code; return this; },
        json(body) { this.headersSent = true; this.body = body; return this; }, setHeader() { }
    };
}
test('overlap with checkout blocks deletion across wrappers; unrelated accounts are unaffected', async () => {
    const firestore = database();
    let finish;
    const hold = new Promise(resolve => { finish = resolve; });
    let ready;
    const started = new Promise(resolve => { ready = resolve; });
    const pending = runWithAccountBillingLock({ firestore, uid, run: async () => { ready(); await hold; } });
    try {
        await started;
        await assert.rejects(runWithAccountBillingLock({ firestore, uid, run: assert.fail }), { code: 'account_billing_busy' });
        assert.equal(await runWithAccountBillingLock({ firestore, uid: 'other', run: async () => 1 }), 1);
    } finally { finish(); await pending; }
    assert.equal(await runWithAccountBillingLock({ firestore, uid, run: async () => 2 }), 2);
});

test('a checkout queued behind deletion cannot proceed using stale authentication', async () => {
    const checkout = withAccountBillingLock({
        firestore: database(), handler: assert.fail, auth: async (_req, res) => res.status(401).json({ success: false })
    });
    const res = response();
    await checkout({ user: { id: uid } }, res);
    assert.equal(res.statusCode, 401);
});

test('actual legacy account route gates database writes on typed confirmation and Stripe success', async () => {
    const source = fs.readFileSync(require.resolve('../academyControllers.js'), 'utf8')
        .split('exports.deleteCurrentAccount =')[1].split('exports.getMembershipStatus =')[0];
    const steps = [];
    const ctx = {
        exports: {}, getAcademyAuthUid: req => req.user?.id,
        cancelStripeBillingBeforeAccountRemoval: async ({ uid: requested }) => {
            assert.equal(requested, uid);
            steps.push('stripe');
            throw Object.assign(Error('provider failed'), { code: 'account_deletion_billing_unconfirmed' });
        },
        firestore: { collection: name => {
            assert.equal(name, 'users'); return { doc: requested => { assert.equal(requested, uid); return 'account'; } };
        } },
        hardDeleteUserAccountFromFirestore: async ref => { assert.equal(ref, 'account'); steps.push('firestore'); return {}; },
        cleanupYHUSupabaseAccountArtifacts: async options => {
            assert.equal(options.uid, uid); assert.deepEqual(Object.keys(options), ['uid']); steps.push('supabase'); return {};
        },
        buildExpiredAuthCookie: () => '', console
    };
    vm.runInNewContext('exports.deleteCurrentAccount =' + source, ctx);
    const invoke = async confirmation => {
        const res = response();
        await ctx.exports.deleteCurrentAccount({ user: { id: uid }, body: { confirmation } }, res);
        return res;
    };
    assert.equal((await invoke('no')).statusCode, 400);
    assert.deepEqual(steps, []);
    const offline = await invoke('DELETE');
    assert.equal(offline.statusCode, 503);
    assert.equal(offline.body.retryable, true);
    assert.deepEqual(steps, ['stripe']);

    ctx.cancelStripeBillingBeforeAccountRemoval = async () => steps.push('confirmed');
    const deleted = await invoke('DELETE');
    assert.equal(deleted.statusCode, 200);
    assert.equal(deleted.body.accountDeleted, true);
    assert.deepEqual(steps, ['stripe', 'confirmed', 'firestore', 'supabase']);
});

test('a delayed payment event cannot insert entitlement data for a deleted account', async () => {
    const server = fs.readFileSync(require.resolve('../server.js'), 'utf8');
    const guard = 'async function forExistingBillingAccount(' +
        server.split('async function forExistingBillingAccount(')[1].split('async function syncYHVerifiedBadgePaymentStatus(')[0];
    const ctx = { firestore: database(), runWithAccountBillingLock, yhuUsersSupabaseRepo: { getByUid: async () => null } };
    const run = vm.runInNewContext(guard + '\nforExistingBillingAccount', ctx);
    assert.equal(await run(uid, assert.fail), null);
    ctx.yhuUsersSupabaseRepo.getByUid = async () => ({ account_status: 'active' });
    assert.equal(await run(uid, async () => 'written'), 'written');
});


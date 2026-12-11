
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { scheduleStripeBadgeCancellation } = require('../backend/services/yhuStripeBadgeCancellation');
const { isEntitlementActive } = require('../backend/services/yhuSubscriptionAccess');

const now = Date.now();
const end = Math.floor(now / 1000) + 3600;
const until = new Date(end * 1000).toISOString();
const member = 'member_fixture';
const ledgerId = 'badge_fixture';
const readSource = (path) => fs.readFileSync(require('node:path').join(__dirname, '..', path), 'utf8');
const block = (s, start, end) => s.slice(s.indexOf(start), s.indexOf(end, s.indexOf(start) + 1));

function fixture(division = 'academy', options = {}) {
    const sub = {
        id: 'sub_paid', livemode: true, status: 'active',
        metadata: { kind: 'verified_badge', userId: member, badgeDivision: division, paymentLedgerId: ledgerId, billingPlan: 'monthly', ...options.metadata },
        items: { data: [{ current_period_end: end, price: { recurring: { interval: 'month', interval_count: 1 } } }] },
        cancel_at_period_end: options.scheduled === true,
        ...options.subscription
    };
    const calls = [];
    const stripe = { subscriptions: {
        retrieve: async (id) => { calls.push(['retrieve', id]); return sub; },
        update: async (id, payload) => {
            calls.push(['update', id, payload]);
            if (options.providerError) throw Error('Stripe unavailable');
            if (!options.notConfirmed) sub.cancel_at_period_end = true;
            return sub;
        },
        cancel: async () => { throw Error('Immediate cancellation must never be called'); }
    } };
    return {
        sub, stripe, calls,
        args: { stripe, subscriptionId: sub.id, userId: member, division, paymentLedgerId: ledgerId, live: true, paidUntil: until, now }
    };
}

for (const division of ['academy', 'federation']) {
    test(division + ': Stripe schedules period-end only; repeat does not update twice', async () => {
        const { args, calls } = fixture(division);
        const result = await scheduleStripeBadgeCancellation(args);
        assert.equal(result.expiresAt, until);
        await scheduleStripeBadgeCancellation(args);
        assert.deepEqual(calls, [['retrieve','sub_paid'], ['update','sub_paid',{cancel_at_period_end:true}], ['retrieve','sub_paid']]);
        const badge = { active: true, status: 'active', expiresAt: result.expiresAt };
        assert.equal(isEntitlementActive(badge, end * 1000 - 1), true);
        assert.equal(isEntitlementActive(badge, end * 1000), false);
    });
}
test('never extends an earlier paid access expiry', async () => {
    const { args } = fixture();
    const paidUntil = new Date(now + 10_000).toISOString();
    assert.equal((await scheduleStripeBadgeCancellation({ ...args, paidUntil })).expiresAt, paidUntil);
});
for (const [name, options, argsOverride] of [
    ['missing Stripe reference', {}, { subscriptionId: '' }],
    ['wrong owner', { metadata: { userId: 'other' } }],
    ['wrong division', { metadata: { badgeDivision: 'federation' } }],
    ['wrong badge attempt', { metadata: { paymentLedgerId: 'old_badge' } }],
    ['wrong Stripe environment', { subscription: { livemode: false } }],
    ['already ended', { subscription: { status: 'canceled' } }],
    ['expired access', {}, { paidUntil: new Date(now - 1).toISOString() }],
    ['custom scheduled date', { subscription: { cancel_at: end - 50 } }],
]) {
    test(name + ' does not update Stripe', async () => {
        const { args, calls } = fixture('academy', options);
        await assert.rejects(scheduleStripeBadgeCancellation({ ...args, ...argsOverride }), { statusCode: 409 });
        assert.equal(calls.some(([method]) => method === 'update'), false);
    });
}
test('refuses to report scheduled if Stripe does not confirm the flag', async () => {
    const { args } = fixture('academy', { notConfirmed: true });
    await assert.rejects(scheduleStripeBadgeCancellation(args), { statusCode: 409 });
});

async function invokeRoute({ division = 'academy', legacy = false, ...options } = {}) {
    const { stripe, calls } = fixture(division, options);
    const source = readSource('controllers/paymentControllers.js');
    let badge = {
        active: true, status: 'active', provider: options.provider || 'stripe', billingPlan: 'monthly', paymentStatus: 'paid',
        paymentLedgerId: ledgerId, providerSubscriptionId: options.missing ? '' : 'sub_paid', expiresAt: until
    };
    let writes = 0, writesToOther = 0, syncs = 0, pickedId;
    const ref = { get: async () => ({ exists: true, data: () => ({ verificationBadges: { [division]: badge } }) }) };
    const result = { statusCode: 200, set() {}, status(code) { this.statusCode = code; return this; }, json(payload) { this.body = payload; return this; } };
    const context = {
        getViewer: () => ({ id: options.authFail ? '' : member }),
        getVerifiedBadgePlan: (d) => ({ division: d }),
        firestore: { collection: () => ({ doc: (id) => { pickedId = id; return ref; } }), runTransaction: async (callback) => callback({
            get: ref.get,
            set: (_, data) => {
                writes++;
                writesToOther += Object.keys(data.verificationBadges).filter((key) => key !== division).length;
                badge = data.verificationBadges[division];
            }
        }) },
        loadVerifiedBadgeStatusesSupabaseMerged: async (_, data) => data.verificationBadges,
        isVerifiedBadgeActiveState: isEntitlementActive,
        cleanText: (value) => String(value ?? '').trim(),
        paymentLedgerRepo: {
            getPaymentRecordById: async () => options.linkedLedger || null,
            upsertPaymentRecord: async () => { throw Error('Paid ledger must be read-only'); }
        },
        scheduleStripeBadgeCancellation,
        getBadgeStripeClient: () => stripe,
        syncVerifiedBadgeStatusToSupabase: async () => { syncs++; return options.syncFail ? null : badge; },
        buildMySubscriptionsSnapshot: async () => ({ paymentPlans: [{ ...badge, division }] }),
        process: { env: { NODE_ENV: 'production' } },
        console: { error() {} }
    };
    vm.runInNewContext(
        block(source, 'async function unsubscribeVerifiedBadge(', 'function isVerifiedBadgeActiveState(') +
        block(source, 'async function unsubscribePaymentPlan(', 'async function unsubscribeAcademyLearnFromAccess('), context
    );
    await context[legacy ? 'unsubscribeVerifiedBadge' : 'unsubscribePaymentPlan']({ params: { division } }, result);
    return { result, calls, badge, writes, writesToOther, syncs, pickedId };
}

test('primary YHA route and legacy YHF route keep paid, active access and update only their own badge', async () => {
    for (const args of [{}, { division: 'federation', legacy: true }]) {
        const { result, badge, writesToOther, writes, syncs, pickedId } = await invokeRoute(args);
        assert.equal(result.statusCode, 200);
        assert.equal(pickedId, member);
        assert.equal(result.body.cancelAtPeriodEnd, true);
        assert.equal(badge.paymentStatus, 'paid');
        assert.equal(badge.active, true);
        assert.equal(badge.expiresAt, until);
        assert.equal(writes, 1);
        assert.equal(writesToOther, 0);
        assert.equal(syncs, 1);
    }
});
test('both routes fail closed on missing Stripe ID or unavailable Stripe', async () => {
    for (const options of [{missing:true}, {missing:true,legacy:true}, {providerError:true}, {notConfirmed:true}, {provider:'oxapay'}, {authFail:true}]) {
        const { result, writes } = await invokeRoute(options);
        assert.ok(result.statusCode >= 400);
        assert.equal(writes, 0);
    }
});
test('exact same-owner ledger reference can recover a missing badge subscription ID', async () => {
    const linkedLedger = { id: ledgerId, payerUid: member, sourceDivision:'academy', provider:'stripe', sourceFeature:'verified_badge', metadata: { stripeSubscriptionId:'sub_paid' } };
    assert.equal((await invokeRoute({ missing:true, linkedLedger })).result.statusCode, 200);
    assert.equal((await invokeRoute({ missing:true, linkedLedger:{ ...linkedLedger, payerUid:'other' } })).result.statusCode, 409);
});
test('reports Stripe renewal off honestly if Settings mirror is still syncing', async () => {
    const { result } = await invokeRoute({ syncFail:true });
    assert.equal(result.statusCode, 200);
    assert.match(result.body.message, /confirmed.*Settings has not finished/);
    assert.equal(result.body.snapshot, undefined);
});
test('scheduled badge ignores recurring updates and deletion for the already-bounded period', async () => {
    const source = readSource('server.js');
    let writes = 0;
    let badge = { active: true, cancelAtPeriodEnd: true, providerSubscriptionId: 'sub_paid', expiresAt: until };
    const context = {
        sanitizeText: (x) => String(x ?? '').trim(),
        normalizeYHVerifiedBadgeDivision: (x) => x,
        resolveYHVerifiedBadgePaymentFromWebhook: async () => ({ id:ledgerId, payerUid:member, sourceDivision:'academy', provider:'stripe' }),
        firestore: { collection: () => ({ doc: () => ({ get:async () => ({ exists:true, data: () => ({ verificationBadges: { academy: badge } }) }) }) }) },
        syncYHVerifiedBadgePaymentStatus: async () => { writes++; }
    };
    vm.runInNewContext(block(source, 'async function syncStripeRecurringEntitlementFromMetadata(', "app.post('/api/payments/stripe/webhook'").split(/\nasync function |\napp\./)[0], context);
    const base = { metadata: { kind:'verified_badge', paymentLedgerId:ledgerId, userId:member, badgeDivision:'academy' }, subscriptionId:'sub_paid', entitlementStatus:'paid' };
    for (const eventType of ['customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed']) {
        assert.equal(await context.syncStripeRecurringEntitlementFromMetadata({ ...base, eventType }), true);
    }
    assert.equal(writes, 0);
    badge = { ...badge, cancelAtPeriodEnd: false };
    await context.syncStripeRecurringEntitlementFromMetadata({ ...base, eventType:'customer.subscription.updated', cancelAtPeriodEnd:true });
    await context.syncStripeRecurringEntitlementFromMetadata({ ...base, eventType:'customer.subscription.deleted', subscriptionId:'sub_old' });
    assert.equal(writes, 0);
    await context.syncStripeRecurringEntitlementFromMetadata({ ...base, eventType:'invoice.paid' });
    assert.equal(writes, 1);
});

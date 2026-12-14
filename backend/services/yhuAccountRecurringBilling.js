'use strict';

const { createHash, randomUUID } = require('node:crypto');

const terminal = new Set(['canceled', 'incomplete_expired']);
const subscriptionId = value => typeof value === 'string' && /^sub_[A-Za-z0-9_]+$/.test(value);
const checkoutId = value => typeof value === 'string' && /^cs_[A-Za-z0-9_]+$/.test(value);
const billingError = () => Object.assign(new Error('Stripe cancellation could not be confirmed'), {
    code: 'account_deletion_billing_unconfirmed'
});

function owned(record, uid, live) {
    const m = record?.metadata;
    return record?.livemode === live && m?.userId === uid && Boolean(m.paymentLedgerId) &&
        ((m.kind === 'verified_badge' && m.billingPlan === 'monthly' &&
          ['academy', 'federation'].includes(m.badgeDivision)) ||
         (m.kind === 'academy_learn_from_access' && m.accessType === 'monthly'));
}

async function collect(list, params, select, beforeDeadline) {
    const results = [];
    let cursor;
    for (;;) {
        beforeDeadline();
        const page = await list({ ...params, limit: 100, ...(cursor ? { starting_after: cursor } : {}) });
        if (!Array.isArray(page?.data) || typeof page.has_more !== 'boolean') throw billingError();
        results.push(...page.data.filter(select));
        if (!page.has_more) return results;
        const next = page.data.at(-1)?.id;
        if (!next || next === cursor) throw billingError();
        cursor = next;
    }
}

async function stopAccountRecurringStripeBilling({ stripe, uid, live, now = Date.now }) {
    if (!uid || typeof live !== 'boolean') throw billingError();
    const deadline = now() + 45_000;
    const beforeDeadline = () => { if (now() >= deadline) throw billingError(); };
    const sessions = stripe.checkout.sessions;
    const subscriptions = stripe.subscriptions;
    const matches = record => owned(record, uid, live);
    const direct = new Set();

    // Expire only this user's open subscription checkouts, including any whose
    // payment-ledger write did not finish. Leave one-time checkouts alone.
    const open = await collect(params => sessions.list(params), { status: 'open' },
        session => session.mode === 'subscription' && matches(session), beforeDeadline);
    for (const session of open) {
        beforeDeadline();
        if (!checkoutId(session.id)) throw billingError();
        let result;
        try {
            result = await sessions.expire(session.id);
        } catch {
            // Stripe may have completed the checkout as the deletion started.
            result = await sessions.retrieve(session.id);
        }
        if (result?.id !== session.id || result.mode !== 'subscription' || !matches(result)) throw billingError();
        if (result.status === 'complete' && subscriptionId(result.subscription)) direct.add(result.subscription);
        else if (result.status !== 'expired') throw billingError();
    }

    // The list endpoint (not eventually consistent search) includes subscriptions
    // not canceled, even when their YHU entitlement has expired or been replaced.
    const listed = await collect(params => subscriptions.list(params), {},
        record => matches(record) && !terminal.has(record.status), beforeDeadline);
    for (const record of listed) {
        if (!subscriptionId(record.id)) throw billingError();
        direct.add(record.id);
    }

    for (const id of direct) {
        beforeDeadline();
        let current = await subscriptions.retrieve(id);
        if (current?.id !== id || !matches(current)) throw billingError();
        if (terminal.has(current.status)) continue;
        try {
            current = await subscriptions.cancel(id, { invoice_now: false, prorate: false });
        } catch {
            // A timeout or another cancellation might already have stopped it.
            current = await subscriptions.retrieve(id);
        }
        if (current?.id !== id || !matches(current) || !terminal.has(current.status)) throw billingError();
    }
    beforeDeadline();
    return true;
}

async function cancelStripeBillingBeforeAccountRemoval({ uid }) {
    try {
        const Stripe = require('stripe');
        const key = (process.env.STRIPE_SECRET_KEY || '').trim();
        const mode = /^(?:sk|rk)_(live|test)_/.exec(key);
        if (!mode || (process.env.NODE_ENV === 'production' && mode[1] !== 'live')) throw billingError();
        return await stopAccountRecurringStripeBilling({
            stripe: new Stripe(key, { timeout: 8_000, maxNetworkRetries: 0 }), uid, live: mode[1] === 'live'
        });
    } catch {
        // Never expose Stripe objects, customer details or raw provider messages.
        throw billingError();
    }
}

// Same per-account lease for hosted checkout, deletion and entitlement writes.
async function runWithAccountBillingLock({ firestore, uid, run, now = Date.now, waitMs = 0 }) {
    if (typeof uid !== 'string' || !uid) throw Error('Account billing owner required');
    const ref = firestore.collection('yhu_account_billing_locks')
        .doc(createHash('sha256').update(uid).digest('hex'));
    const owner = randomUUID();
    const deadline = now() + waitMs;
    let acquired;
    do {
        acquired = await firestore.runTransaction(async transaction => {
            const lock = await transaction.get(ref);
            const time = now();
            if (lock.exists && lock.data().expiresAt > time) return false;
            transaction.set(ref, { owner, expiresAt: time + 600_000 });
            return true;
        });
        if (acquired || now() >= deadline) break;
        await new Promise(resolve => setTimeout(resolve, 250));
    } while (now() < deadline);
    if (!acquired) throw Object.assign(Error('Account billing is busy'), { code: 'account_billing_busy' });
    try {
        return await run();
    } finally {
        try {
            await firestore.runTransaction(async transaction => {
                const lock = await transaction.get(ref);
                if (lock.exists && lock.data().owner === owner) transaction.delete(ref);
            });
        } catch { /* The lease expires if its release cannot be confirmed. */ }
    }
}

function withAccountBillingLock({ firestore, auth, handler }) {
    return async (req, res, next) => {
        const uid = req.user?.id;
        if (typeof uid !== 'string' || !uid) return res.status(401).json({ success: false });
        try {
            return await runWithAccountBillingLock({ firestore, uid, run: async () => {
                let authenticated = false;
                await auth(req, res, () => { authenticated = req.user?.id === uid; });
                if (authenticated) return await handler(req, res, next);
                if (!res.headersSent) return res.status(401).json({ success: false });
            } });
        } catch (error) {
            const busy = error?.code === 'account_billing_busy';
            if (!res.headersSent) return res.status(busy ? 409 : 503).json({
                success: false, retryable: true, message: busy
                    ? 'Another account or billing action is in progress. Please try again.'
                    : 'Account billing could not be checked right now. Please try again.'
            });
        }
    };
}

module.exports = {
    cancelStripeBillingBeforeAccountRemoval, stopAccountRecurringStripeBilling,
    runWithAccountBillingLock, withAccountBillingLock
};


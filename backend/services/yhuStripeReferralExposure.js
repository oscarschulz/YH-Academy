'use strict';

// Pure calculation; callers must obtain current, complete, matched Stripe
// state for one charge. This does not change payment, badge or wallet rows.
const REVERSAL_PENDING = new Set(['pending', 'requires_action']);
const REVERSAL_FAILED = new Set(['failed', 'canceled']);
const DISPUTE_OPEN = new Set(['warning_needs_response', 'warning_under_review', 'needs_response',
    'under_review', 'prevented']);
const DISPUTE_CLEAR = new Set(['won', 'warning_closed']);
const isMinor = (n) => Number.isSafeInteger(n) && n >= 0;

function sumUnique(rows, capturedMinor, classify) {
    if (!Array.isArray(rows)) throw new TypeError('A complete provider list is required.');
    const items = new Map();
    rows.forEach(({ id, amount, status }) => {
        if (typeof id !== 'string' || !id || !isMinor(amount) || amount > capturedMinor || typeof status !== 'string') {
            throw new TypeError('Invalid provider adjustment.');
        }
        const previous = items.get(id);
        if (previous && (previous.amount !== amount || previous.status !== status)) {
            throw new TypeError('Conflicting provider adjustment; refresh current state.');
        }
        items.set(id,{amount,status});
    });
    const result = { reversed: 0n, held: 0n };
    for (const { amount, status } of items.values()) {
        const type = classify(status);
        if (type !== 'ignore') result[type] += BigInt(amount);
    }
    return result;
}

function calculateStripeReferralExposure({ capturedMinor, grossCommissionMinor, refunds, disputes }) {
    if (!isMinor(capturedMinor) || capturedMinor === 0 || !isMinor(grossCommissionMinor) ||
        grossCommissionMinor > capturedMinor) throw new TypeError('Invalid commission basis.');
    const fromRefunds = sumUnique(refunds,capturedMinor,status=>{
        if (status === 'succeeded') return 'reversed';
        if (REVERSAL_PENDING.has(status)) return 'held';
        if (REVERSAL_FAILED.has(status)) return 'ignore';
        throw new TypeError('Unsupported refund status.');
    });
    const fromDisputes = sumUnique(disputes,capturedMinor,status=>{
        if (status === 'lost') return 'reversed';
        if (DISPUTE_CLEAR.has(status)) return 'ignore';
        if (DISPUTE_OPEN.has(status)) return 'held';
        throw new TypeError('Unsupported dispute status.');
    });
    const basis = BigInt(capturedMinor);
    const gross = BigInt(grossCommissionMinor);
    const reversed = fromRefunds.reversed + fromDisputes.reversed;
    const netPayment = reversed >= basis ? 0n : basis - reversed;
    const held = fromRefunds.held + fromDisputes.held;
    const availablePayment = held >= netPayment ? 0n : netPayment - held;
    const prorate = n => Number((2n * gross * n + basis) / (2n * basis));
    const earnedMinor = prorate(netPayment);
    const availableMinor = prorate(availablePayment);
    return {
        earnedMinor,
        availableMinor,
        reversedMinor: grossCommissionMinor - earnedMinor,
        heldMinor: earnedMinor - availableMinor
    };
}





const linkedId = value => typeof value === 'string' ? value : value?.id;
const stripeReference = (value,prefix) => typeof value === 'string' && value.startsWith(prefix) &&
    /^[a-zA-Z0-9_]+$/.test(value);

// Read the provider's current state rather than applying deltas from webhook
// delivery order. Ledger posting intentionally lives in a separate step.
async function readStripeReferralChargeState({ stripe, chargeId, expected }) {
    if (!stripeReference(chargeId,'ch_') || !stripeReference(expected?.intentId,'pi_') ||
        typeof expected.live !== 'boolean' || !/^[a-z]{3}$/.test(expected.currency || '') ||
        !isMinor(expected.capturedMinor) || expected.capturedMinor === 0) {
        throw new TypeError('The Stripe charge is missing a verified purchase binding.');
    }
    const charge = await stripe.charges.retrieve(chargeId);
    if (charge?.id !== chargeId || charge.livemode !== expected.live ||
        linkedId(charge.payment_intent) !== expected.intentId ||
        charge.paid !== true || charge.captured !== true ||
        charge.amount_captured !== expected.capturedMinor || charge.currency !== expected.currency) {
        throw new TypeError('Stripe charge does not match the verified purchase.');
    }
    const readAll = async (resource) => {
        const records = [];
        let starting_after;
        for (let page=0; page<10; page++) {
            const result = await resource.list({ charge: chargeId, limit:100, ...(starting_after ? { starting_after } : {}) });
            if (!Array.isArray(result?.data) || typeof result.has_more !== 'boolean') {
                throw new TypeError('Invalid Stripe adjustment page.');
            }
            for (const record of result.data) {
                if (!record?.id || !/^[A-Za-z0-9_]+$/.test(record.id) || linkedId(record.charge) !== chargeId ||
                    record.currency !== expected.currency || (record.livemode !== undefined && record.livemode !== expected.live) ||
                    (record.payment_intent != null && linkedId(record.payment_intent) !== expected.intentId)) {
                    throw new TypeError('Stripe adjustment does not belong to the matching purchase.');
                }
                records.push({id:record.id,amount:record.amount,status:record.status});
            }
            if (!result.has_more) return records;
            const next = result.data.at(-1)?.id;
            if (!next || starting_after === next) throw new TypeError('Stripe adjustment pagination did not advance.');
            starting_after = next;
        }
        throw new TypeError('Too many Stripe adjustment pages to safely determine the balance.');
    };
    const [refunds,disputes] = await Promise.all([readAll(stripe.refunds),readAll(stripe.disputes)]);
    return {capturedMinor:expected.capturedMinor,refunds,disputes};
}

module.exports = { calculateStripeReferralExposure, readStripeReferralChargeState };

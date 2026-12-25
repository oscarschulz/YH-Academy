'use strict';
const { readStripeReferralChargeState, calculateStripeReferralExposure } = require('./yhuStripeReferralExposure');
const { fullSucceededRefund } = require('./yhuStripeBadgeRefund');

const events = new Set([
    'charge.refunded', 'charge.refund.updated', 'refund.created', 'refund.updated', 'refund.failed',
    'charge.dispute.created','charge.dispute.updated','charge.dispute.closed',
    'charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated'
]);
const ref = value => typeof value === 'string' ? value : value?.id;
const named = (value,prefix) => typeof value === 'string' && value.startsWith(prefix) && /^[A-Za-z0-9_]+$/.test(value);
const supportsStripeReferralAdjustment = type => events.has(type);

async function reconcileStripeReferralAdjustment({ stripe, event, repository, live, onFullRefund }) {
    if (!supportsStripeReferralAdjustment(event?.type)) return 'not_applicable';
    if (event.livemode !== live) throw new Error('Stripe adjustment mode mismatch.');
    const { type } = event;
    const object = event.data?.object;
    const chargeId = type === 'charge.refunded' ? object?.id : ref(object?.charge);
    if (!named(chargeId,'ch_')) throw new Error('Stripe adjustment is missing its original charge.');
    const eventObjectId = object?.id;
    let intentId = ref(object.payment_intent);
    let charge;
    if (!intentId) {
        charge = await stripe.charges.retrieve(chargeId);
        if (charge.id !== chargeId || charge.livemode !== live) throw new Error('Stripe adjustment charge mismatch.');
        intentId = ref(charge.payment_intent);
    }
    if (!named(intentId,'pi_')) return 'no_payment_intent';

    const payment = await repository.findStripeReferralSource(intentId);
    if (!payment) {
        // Stripe accounts may be shared by multiple brands. An unrelated
        // charge never creates a YHU ledger row. A known YHU checkout must retry.
        const knownBadge = m => m?.kind === 'verified_badge' && typeof m.paymentLedgerId === 'string' &&
            /^[a-zA-Z0-9_-]{1,180}$/.test(m.paymentLedgerId);
        if (knownBadge(object.metadata) || knownBadge(charge?.metadata)) {
            throw new Error('YHU badge charge is not yet bound to its referral source.');
        }
        // One-time Checkout metadata can exist only on the session, rather
        // than on the charge. Don't drop its reversal if settlement is delayed.
        const sessions = await stripe.checkout.sessions.list({ payment_intent:intentId,limit:2 });
        if (!Array.isArray(sessions?.data) || sessions.has_more) {
            throw new Error('Unable to rule out a pending YHU checkout.');
        }
        if (sessions.data.some(row=>row.livemode===live && ref(row.payment_intent)===intentId &&
            knownBadge(row.metadata) && row.client_reference_id===row.metadata.paymentLedgerId)) {
            throw new Error('YHU badge checkout is not yet bound to its referral source.');
        }
        return 'unmatched';
    }
    const revision = await repository.reserveStripeReferralRevision();
    const state = await readStripeReferralChargeState({
        stripe, chargeId, expected:{intentId,currency:'usd',capturedMinor:payment.capturedMinor,live}
    });
    if (type.startsWith('charge.dispute.') && !state.disputes.some(row=>row.id===eventObjectId)) {
        throw new Error('Stripe dispute was not present in the current charge state.');
    }
    if ((type.startsWith('refund.') || type === 'charge.refund.updated') &&
        !state.refunds.some(row=>row.id===eventObjectId)) {
        throw new Error('Stripe refund was not present in the current charge state.');
    }
    // Use the charge amount as a 100% basis here. The DB and summary then
    // apply the same fractions to the historical gross referral credit.
    const exposure = calculateStripeReferralExposure({...state,grossCommissionMinor:state.capturedMinor});
    const wrote = await repository.writeStripeReferralExposure({
        paymentRowId:payment.rowId, intentId, chargeId, revision,
        capturedMinor:state.capturedMinor, earnedBasisMinor:exposure.earnedMinor,
        availableBasisMinor:exposure.availableMinor
    });
    if (typeof onFullRefund === 'function' && fullSucceededRefund(state)) {
        await onFullRefund({stripe,sourcePaymentId:payment.sourcePaymentId,intentId,chargeId,live});
    }
    return wrote ? 'updated' : 'stale';
}

module.exports = { supportsStripeReferralAdjustment, reconcileStripeReferralAdjustment };

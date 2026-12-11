'use strict';

function conflict(message) {
    return Object.assign(new Error(message), { statusCode: 409 });
}

function verifySubscription(subscription, { subscriptionId, userId, division, paymentLedgerId, live }) {
    const metadata = subscription?.metadata || {};
    const items = subscription?.items?.data || [];
    const item = items[0];
    const end = item?.current_period_end || subscription?.current_period_end;
    if (subscription?.id !== subscriptionId || subscription?.livemode !== live ||
        subscription?.status !== 'active' || items.length !== 1 || subscription.items?.has_more ||
        item?.price?.recurring?.interval !== 'month' || (item.price.recurring.interval_count || 1) !== 1 ||
        metadata.kind !== 'verified_badge' || metadata.userId !== userId ||
        metadata.badgeDivision !== division || metadata.paymentLedgerId !== paymentLedgerId ||
        metadata.billingPlan !== 'monthly' || !Number.isSafeInteger(end)) {
        throw conflict('The active Stripe subscription could not be verified. No local cancellation was made.');
    }
    return end;
}

async function scheduleStripeBadgeCancellation({ stripe, subscriptionId, userId, division, paymentLedgerId, live, paidUntil, now = Date.now() }) {
    const paidThrough = Date.parse(paidUntil);
    if (!/^sub_[A-Za-z0-9_]{1,160}$/.test(subscriptionId) || !paymentLedgerId ||
        !Number.isFinite(paidThrough) || paidThrough <= now) {
        throw conflict('The current paid Stripe subscription could not be verified. Contact YHU support before retrying.');
    }

    const binding = { subscriptionId, userId, division, paymentLedgerId, live };
    const current = await stripe.subscriptions.retrieve(subscriptionId);
    const periodEnd = verifySubscription(current, binding);
    if (periodEnd * 1000 <= now || (!current.cancel_at_period_end && current.cancel_at)) {
        throw conflict('This subscription is not eligible for a new period-end cancellation. Contact YHU support.');
    }
    const scheduled = current.cancel_at_period_end === true
        ? current
        : await stripe.subscriptions.update(subscriptionId, { cancel_at_period_end: true });

    const scheduledEnd = verifySubscription(scheduled, binding);
    if (scheduled.cancel_at_period_end !== true || scheduledEnd !== periodEnd ||
        (scheduled.cancel_at && scheduled.cancel_at !== scheduledEnd)) {
        throw conflict('Stripe did not confirm cancellation at the end of the current billing period.');
    }
    return {
        subscriptionId,
        expiresAt: new Date(Math.min(paidThrough, scheduledEnd * 1000)).toISOString(),
        renewalEndsAt: new Date(scheduledEnd * 1000).toISOString()
    };
}

module.exports = { scheduleStripeBadgeCancellation };

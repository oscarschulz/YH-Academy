'use strict';

const stripeId = (value, prefix) => {
    const id = typeof value === 'string' ? value : value?.id;
    return typeof id === 'string' && new RegExp('^' + prefix + '[A-Za-z0-9_]+$').test(id) ? id : '';
};
function requireProof(value) {
    if (!value) throw Object.assign(new Error('Stripe has not verified a current paid badge period for this checkout.'), { statusCode: 409 });
}
function metadataMatches(metadata, paymentId, userId, division, billingPlan = 'monthly') {
    return metadata?.kind === 'verified_badge' &&
        metadata.paymentLedgerId === paymentId && metadata.userId === userId &&
        metadata.badgeDivision === division && metadata.billingPlan === billingPlan;
}

async function verifyStripeMonthlyBadgeCheckout({ stripe, payment, userId, division, live, now = Date.now() }) {
    const sessionId = stripeId(payment?.providerPaymentId, live ? 'cs_live_' : 'cs_test_');
    requireProof(sessionId && payment?.id && payment.payerUid === userId &&
        payment.sourceDivision === division && payment.sourceFeature === 'verified_badge' &&
        payment.provider === 'stripe');
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    requireProof(session.id === sessionId && session.livemode === live && session.mode === 'subscription' &&
        session.status === 'complete' && session.payment_status === 'paid' &&
        session.client_reference_id === payment.id && metadataMatches(session.metadata, payment.id, userId, division));

    const subscriptionId = stripeId(session.subscription, 'sub_');
    const invoiceId = stripeId(session.invoice, 'in_');
    const customerId = stripeId(session.customer, 'cus_');
    const amount = Math.round(Number(payment.amount) * 100);
    const currency = String(payment.currency || '').toLowerCase();
    requireProof(subscriptionId && invoiceId && customerId && amount > 0 &&
        session.amount_total === amount && session.currency === currency);

    const [subscription, invoice] = await Promise.all([
        stripe.subscriptions.retrieve(subscriptionId),
        stripe.invoices.retrieve(invoiceId)
    ]);
    const invoiceSub = invoice.parent?.subscription_details?.subscription || invoice.subscription;
    requireProof(subscription.id === subscriptionId && subscription.livemode === live &&
        subscription.status === 'active' && !subscription.pause_collection &&
        stripeId(subscription.customer, 'cus_') === customerId &&
        stripeId(subscription.latest_invoice, 'in_') === invoiceId &&
        metadataMatches(subscription.metadata, payment.id, userId, division) &&
        invoice.id === invoiceId && invoice.livemode === live &&
        stripeId(invoiceSub, 'sub_') === subscriptionId && stripeId(invoice.customer, 'cus_') === customerId &&
        invoice.status === 'paid' && invoice.amount_paid === amount && invoice.currency === currency);

    const items = subscription.items?.data || [];
    const lines = invoice.lines?.data || [];
    requireProof(items.length === 1 && !subscription.items?.has_more && lines.length === 1 && !invoice.lines?.has_more);
    const item = items[0];
    const line = lines[0];
    const lineItem = line.parent?.subscription_item_details?.subscription_item || line.subscription_item;
    requireProof(stripeId(item.id, 'si_') && stripeId(lineItem, 'si_') === item.id &&
        item.price?.recurring?.interval === 'month');
    const periods = [item.current_period_end || subscription.current_period_end, line.period?.end];
    requireProof(periods.every(x => Number.isSafeInteger(x) && x * 1000 > now));
    const expiresAt = new Date(Math.min(...periods) * 1000).toISOString();

    let intentId = stripeId(invoice.payment_intent, 'pi_');
    if (!intentId) {
        const list = await stripe.invoicePayments.list({ invoice: invoiceId, status: 'paid', limit: 2 });
        const rows = list.data || [];
        requireProof(!list.has_more && rows.length === 1 && rows[0].status === 'paid' &&
            rows[0].amount_paid === amount && stripeId(rows[0].invoice, 'in_') === invoiceId);
        intentId = stripeId(rows[0].payment?.payment_intent, 'pi_');
    }
    requireProof(intentId);
    const intent = await stripe.paymentIntents.retrieve(intentId);
    const chargeId = stripeId(intent.latest_charge, 'ch_');
    requireProof(intent.id === intentId && intent.livemode === live && intent.status === 'succeeded' &&
        intent.amount_received === amount && intent.currency === currency &&
        stripeId(intent.customer, 'cus_') === customerId && chargeId);
    const charge = await stripe.charges.retrieve(chargeId);
    requireProof(charge.id === chargeId && charge.livemode === live && charge.paid === true && charge.captured === true &&
        charge.refunded === false && charge.disputed === false && charge.amount_refunded === 0 &&
        charge.amount === amount && charge.currency === currency && stripeId(charge.payment_intent, 'pi_') === intentId &&
        stripeId(charge.customer, 'cus_') === customerId);
    requireProof(Number.isSafeInteger(charge.created) && charge.created > 0 && charge.created * 1000 <= now);
    return { sessionId, paymentIntentId: intentId, subscriptionId, expiresAt, paidAt: new Date(charge.created * 1000).toISOString() };
}

async function verifyStripeSingleBadgeCheckout({ stripe, payment, userId, division, live, billingPlan, now = Date.now() }) {
    const sessionId = stripeId(payment?.providerPaymentId, live ? 'cs_live_' : 'cs_test_');
    requireProof(['one_time', 'lifetime'].includes(billingPlan) &&
        payment?.metadata?.billingPlan === billingPlan &&
        sessionId && payment.id && payment.payerUid === userId &&
        payment.sourceDivision === division && payment.sourceFeature === 'verified_badge' &&
        payment.provider === 'stripe');

    const amount = Math.round(Number(payment.amount) * 100);
    const currency = String(payment.currency || '').toLowerCase();
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    requireProof(amount > 0 && /^[a-z]{3}$/.test(currency) &&
        session.id === sessionId && session.livemode === live && session.mode === 'payment' &&
        session.status === 'complete' && session.payment_status === 'paid' &&
        session.client_reference_id === payment.id &&
        metadataMatches(session.metadata, payment.id, userId, division, billingPlan) &&
        session.amount_total === amount && session.currency === currency);

    const intentId = stripeId(session.payment_intent, 'pi_');
    requireProof(intentId);
    const intent = await stripe.paymentIntents.retrieve(intentId);
    const chargeId = stripeId(intent.latest_charge, 'ch_');
    const customerId = stripeId(session.customer, 'cus_');
    requireProof((session.customer == null || customerId) &&
        intent.id === intentId && intent.livemode === live && intent.status === 'succeeded' &&
        intent.amount_received === amount && intent.currency === currency &&
        (customerId ? stripeId(intent.customer, 'cus_') === customerId : intent.customer == null) &&
        chargeId);

    const charge = await stripe.charges.retrieve(chargeId);
    requireProof(charge.id === chargeId && charge.livemode === live && charge.paid === true &&
        charge.captured === true && charge.refunded === false && charge.disputed === false &&
        charge.amount_refunded === 0 && charge.amount === amount && charge.currency === currency &&
        stripeId(charge.payment_intent, 'pi_') === intentId &&
        (customerId ? stripeId(charge.customer, 'cus_') === customerId : charge.customer == null));

    // Replaying a checkout must not restart a 30-day pass.
    const chargedAt = charge.created * 1000;
    const until = chargedAt + 30 * 86400 * 1000;
    requireProof(Number.isSafeInteger(charge.created) && chargedAt > 0 && chargedAt <= now &&
        (billingPlan === 'lifetime' || until > now));
    return {
        sessionId, paymentIntentId: intentId, subscriptionId: '',
        billingPlan, paidAt: new Date(chargedAt).toISOString(), expiresAt: billingPlan === 'lifetime' ? '' : new Date(until).toISOString()
    };
}

function verifyStripeBadgeCheckout(options) {
    if (options.billingPlan === 'monthly') return verifyStripeMonthlyBadgeCheckout(options);
    return verifyStripeSingleBadgeCheckout(options);
}

module.exports = { verifyStripeMonthlyBadgeCheckout, verifyStripeBadgeCheckout };

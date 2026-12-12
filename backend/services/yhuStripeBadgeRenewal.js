'use strict';

const idOf = (value,prefix) => {
    const id = typeof value === 'string' ? value : value?.id;
    return typeof id === 'string' && id.startsWith(prefix) && /^[A-Za-z0-9_]+$/.test(id) ? id : '';
};
const reject = () => { throw new Error('Stripe badge renewal did not match a fully captured invoice.'); };
const need = (ok) => { if (!ok) reject(); };
const boundSubscription = invoice => idOf(invoice.parent?.subscription_details?.subscription || invoice.subscription,'sub_');

function matchStripeBadgeRenewalSubscription(payment, subscriptionId, badge) {
    if (!payment?.id || !idOf(subscriptionId,'sub_')) return false;
    const hint = payment.metadata?.stripeSubscriptionId;
    const explicit = idOf(hint,'sub_');
    if (hint && !explicit) return false;
    const direct = idOf(payment.providerPaymentId,'sub_');
    if (explicit && direct && explicit!==direct) return false;
    if (explicit || direct) return (explicit || direct)===subscriptionId;
    // Some migrated badges retained the subscription ID only on their
    // canonical entitlement. Accept it only for the same owner and payment.
    return badge?.provider==='stripe' && badge.billingPlan==='monthly' &&
        badge.userId===payment.payerUid && badge.division===payment.sourceDivision &&
        badge.paymentLedgerId===payment.id && badge.providerSubscriptionId===subscriptionId;
}

async function verifyStripeBadgeRenewal({stripe, invoiceId, subscriptionId, payment, badge, invoiceOwner, division, live, now=Date.now()}) {
    const amount = Math.round(Number(payment?.amount)*100);
    need(idOf(invoiceId,'in_') && idOf(subscriptionId,'sub_') && typeof live==='boolean' &&
        payment?.id && payment.provider==='stripe' && payment.sourceFeature==='verified_badge' &&
        payment.status==='paid' && payment.currency==='USD' && payment.metadata?.billingPlan==='monthly' &&
        payment.payerUid===invoiceOwner && invoiceOwner && payment.sourceDivision===division &&
        ['academy','federation'].includes(division) && matchStripeBadgeRenewalSubscription(payment,subscriptionId,badge) &&
        Number.isSafeInteger(amount) && amount>0);
    const [invoice,subscription]=await Promise.all([stripe.invoices.retrieve(invoiceId),stripe.subscriptions.retrieve(subscriptionId)]);
    const customer=idOf(invoice?.customer,'cus_');
    need(invoice?.id===invoiceId && invoice.livemode===live && invoice.billing_reason==='subscription_cycle' &&
        invoice.status==='paid' && invoice.amount_paid===amount && invoice.total===amount &&
        invoice.currency==='usd' && boundSubscription(invoice)===subscriptionId && customer &&
        subscription?.id===subscriptionId && subscription.livemode===live &&
        idOf(subscription.customer,'cus_')===customer &&
        subscription.metadata?.kind==='verified_badge' && subscription.metadata.paymentLedgerId===payment.id &&
        subscription.metadata.userId===invoiceOwner && subscription.metadata.badgeDivision===division &&
        subscription.metadata.billingPlan==='monthly');
    const lines=invoice.lines?.data, items=subscription.items?.data;
    need(Array.isArray(lines)&&lines.length===1&&invoice.lines.has_more===false &&
        Array.isArray(items)&&items.length===1&&subscription.items.has_more===false);
    const line=lines[0], item=items[0];
    const lineItem=idOf(line.parent?.subscription_item_details?.subscription_item || line.subscription_item,'si_');
    const end=line.period?.end;
    need(lineItem && idOf(item.id,'si_')===lineItem && item.price?.recurring?.interval==='month' &&
        Number.isSafeInteger(end)&&end>0);
    let intentId=idOf(invoice.payment_intent,'pi_');
    if(!intentId){
        const payments=await stripe.invoicePayments.list({invoice:invoiceId,status:'paid',limit:2});
        const rows=payments?.data;
        need(payments?.has_more===false && Array.isArray(rows)&&rows.length===1&&rows[0].status==='paid'&&
            idOf(rows[0].invoice,'in_')===invoiceId&&rows[0].amount_paid===amount&&
            (!rows[0].currency||rows[0].currency==='usd')&&rows[0].payment?.type==='payment_intent');
        intentId=idOf(rows[0].payment.payment_intent,'pi_');
    }
    need(intentId);
    const intent=await stripe.paymentIntents.retrieve(intentId);
    const chargeId=idOf(intent?.latest_charge,'ch_');
    need(intent?.id===intentId&&intent.livemode===live&&intent.status==='succeeded'&&
        intent.amount_received===amount&&intent.currency==='usd'&&idOf(intent.customer,'cus_')===customer&&chargeId);
    const charge=await stripe.charges.retrieve(chargeId);
    need(charge?.id===chargeId&&charge.livemode===live&&charge.paid===true&&charge.captured===true&&
        charge.amount_captured===amount&&charge.currency==='usd'&&idOf(charge.payment_intent,'pi_')===intentId&&
        idOf(charge.customer,'cus_')===customer&&charge.amount_refunded===0&&charge.disputed===false &&
        Number.isSafeInteger(charge.created)&&charge.created>0&&charge.created*1000<=now);
    const expiresAt=new Date(end*1000).toISOString();
    return {invoiceId,subscriptionId,paymentIntentId:intentId,chargeId,customerId:customer,
        amountMinor:amount,currency:'USD',paidAt:new Date(charge.created*1000).toISOString(),expiresAt,
        isCurrentPeriod:subscription.status==='active'&&!subscription.pause_collection &&
            idOf(subscription.latest_invoice,'in_')===invoiceId && end*1000>now};
}
module.exports={verifyStripeBadgeRenewal,matchStripeBadgeRenewalSubscription};

'use strict';
const {readStripeReferralChargeState}=require('./yhuStripeReferralExposure');
const {isEntitlementActive}=require('./yhuSubscriptionAccess');
const ref=x=>typeof x==='string'?x:x?.id;
const valid=(x,p)=>typeof x==='string'&&x.startsWith(p)&&/^[A-Za-z0-9_]+$/.test(x);
const supported=new Set(['verified_badge','verified_badge_renewal']);
function fullSucceededRefund(state){
    if(!state||!Number.isSafeInteger(state.capturedMinor)||state.capturedMinor<=0||!Array.isArray(state.refunds))return false;
    const unique=new Map();
    for(const r of state.refunds){
        if(!valid(r.id,'re_')||!Number.isSafeInteger(r.amount)||r.amount<0||r.amount>state.capturedMinor)return false;
        if(unique.has(r.id)){
            const prior=unique.get(r.id);if(prior.amount!==r.amount||prior.status!==r.status)return false;
        }
        unique.set(r.id,r);
    }
    return [...unique.values()].filter(r=>r.status==='succeeded').reduce((sum,r)=>sum+BigInt(r.amount),0n)===BigInt(state.capturedMinor);
}
function matchBadge(payment,badge,intentId){
    if(!payment||!badge||payment.provider!=='stripe'||payment.status!=='paid'||payment.currency!=='USD'||!supported.has(payment.sourceFeature)||
       !['academy','federation'].includes(payment.sourceDivision)||!payment.payerUid||badge.provider!=='stripe'||
       !valid(intentId,'pi_')||payment.metadata?.stripePaymentIntentId!==intentId)return false;
    if(badge.division&&badge.division!==payment.sourceDivision)return false;
    if(badge.userId&&badge.userId!==payment.payerUid)return false;
    if(!isEntitlementActive(badge)&&!(badge.status==='refunded'&&badge.stripeRefundIntentId===intentId))return false;
    const plan=payment.metadata?.billingPlan;
    if(badge.billingPlan!==plan)return false;
    if(plan==='monthly'){
        const base=payment.sourceFeature==='verified_badge_renewal'?payment.metadata.initialPaymentId:payment.id;
        return !!base&&badge.paymentLedgerId===base&&valid(payment.metadata.stripeSubscriptionId,'sub_')&&badge.providerSubscriptionId===payment.metadata.stripeSubscriptionId;
    }
    return ['lifetime','one_time'].includes(plan)&&payment.sourceFeature==='verified_badge'&&badge.paymentLedgerId===payment.id&&!badge.providerSubscriptionId&&
        [payment.providerPaymentId,payment.metadata.stripeCheckoutSessionId,intentId].filter(Boolean).includes(badge.providerPaymentId);
}
async function verifyCurrentFullStripeBadgeRefund({stripe,payment,badge,intentId,chargeId,live}){
    if(!matchBadge(payment,badge,intentId))return null;
    if(!valid(chargeId,'ch_')||(payment.metadata.stripeChargeId&&payment.metadata.stripeChargeId!==chargeId))throw Error('Stripe badge refund charge binding mismatch.');
    const amount=Math.round(payment.amount*100);
    const state=await readStripeReferralChargeState({stripe,chargeId,expected:{intentId,currency:'usd',capturedMinor:amount,live}});
    if(!fullSucceededRefund(state))return null;
    if(payment.metadata.billingPlan!=='monthly')return {intentId,chargeId,invoiceId:''};
    const subId=payment.metadata.stripeSubscriptionId,base=badge.paymentLedgerId;
    const sub=await stripe.subscriptions.retrieve(subId);
    if(sub.id!==subId||sub.livemode!==live||sub.metadata?.kind!=='verified_badge'||sub.metadata.paymentLedgerId!==base||
       sub.metadata.userId!==payment.payerUid||sub.metadata.badgeDivision!==payment.sourceDivision||sub.metadata.billingPlan!=='monthly')throw Error('Stripe refund subscription binding mismatch.');
    const invoiceId=ref(sub.latest_invoice);
    if(!valid(invoiceId,'in_'))throw Error('Stripe refund subscription invoice missing.');
    if(payment.sourceFeature==='verified_badge_renewal'&&payment.metadata.stripeInvoiceId!==invoiceId)return null;
    const inv=await stripe.invoices.retrieve(invoiceId);
    if(inv.id!==invoiceId||inv.livemode!==live||ref(inv.parent?.subscription_details?.subscription||inv.subscription)!==subId||
       ref(inv.customer)!==ref(sub.customer)||inv.currency!=='usd'||inv.status!=='paid'||inv.amount_paid!==amount||
       !Array.isArray(inv.lines?.data)||inv.lines.data.length!==1||inv.lines.has_more!==false)throw Error('Stripe refund current invoice binding mismatch.');
    if(payment.sourceFeature==='verified_badge'&&inv.billing_reason!=='subscription_create')return null;
    if(payment.sourceFeature==='verified_badge_renewal'&&inv.billing_reason!=='subscription_cycle')throw Error('Stripe renewal refund invoice type mismatch.');
    let invoiceIntent=ref(inv.payment_intent);
    if(!invoiceIntent){
        const list=await stripe.invoicePayments.list({invoice:invoiceId,status:'paid',limit:2});
        const row=list.data?.[0];
        if(list.has_more!==false||list.data?.length!==1||row.status!=='paid'||ref(row.invoice)!==invoiceId||row.amount_paid!==amount||
           row.payment?.type!=='payment_intent')throw Error('Stripe refund invoice payment mismatch.');
        invoiceIntent=ref(row.payment.payment_intent);
    }
    if(invoiceIntent!==intentId)return null;
    const end=inv.lines.data[0].period?.end;
    if(!Number.isSafeInteger(end)||Date.parse(badge.expiresAt)!==end*1000)return null;
    return {intentId,chargeId,invoiceId};
}
function refundBadgePayload(badge,proof,now){
    return {...badge,active:false,status:'refunded',paymentStatus:'refunded',providerStatus:'stripe_full_refund',
        lifetimeAccess:false,learnFromAccess:false,unlocksLearnFrom:false,stripeRefundIntentId:proof.intentId,
        stripeRefundChargeId:proof.chargeId,stripeRefundInvoiceId:proof.invoiceId,
        deactivatedAt:badge.deactivatedAt||now,updatedAt:now};
}
module.exports={fullSucceededRefund,matchBadge,verifyCurrentFullStripeBadgeRefund,refundBadgePayload};

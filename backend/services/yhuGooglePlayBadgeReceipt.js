'use strict';

// Verified RevenueCat v1 subscriber data only; never pass client-supplied receipts here.
const DAY = 86_400_000;
const DIVISION_PREFIX = { academy: 'yha', federation: 'yhf' };
const str = v => typeof v === 'string' ? v.trim() : '';
const date = v => Date.parse(str(v));
const google = r => str(r?.store).toLowerCase() === 'play_store';
const transaction = r => str(r?.store_transaction_id) || str(r?.id);

function getGooglePlayBadgeReceipt(subscriber, division, now = Date.now()) {
    const prefix = DIVISION_PREFIX[division];
    if (!prefix) return null;
    const base = 'com.younghustlersuniverse.' + prefix + '.';
    const entitlement = subscriber?.entitlements?.[prefix + '_access'];
    const monthly = base + 'monthly';
    const lifetime = base + 'lifetime';
    const oneTime = base + '30day';
    const candidates = [];
    // V1 subscription keys are the product ID; the base plan is separate.
    const sub = subscriber?.subscriptions?.[monthly] || subscriber?.subscriptions?.[monthly + ':monthly'];
    const basePlan = str(sub?.product_plan_identifier || entitlement?.product_plan_identifier);
    if (google(sub) && basePlan === 'monthly' &&
        [monthly, monthly + ':monthly'].includes(entitlement?.product_identifier)) {
        const expiry = Math.max(...[sub.expires_date, sub.grace_period_expires_date].map(date).filter(Number.isFinite));
        if (Number.isFinite(expiry)) candidates.push({ receipt: sub, sku: monthly, plan: 'monthly', expiry });
    }
    // The last verified non-subscription transaction is authoritative. A refunded
    // newer receipt cannot fall back to an older one to resurrect the same plan.
    for (const [sku, plan] of [[lifetime, 'lifetime'], [oneTime, 'one_time']]) {
        const rows = subscriber?.non_subscriptions?.[sku];
        if (!Array.isArray(rows)) continue;
        const receipt = rows.filter(google).sort((a,b) => (date(b.purchase_date) || 0) - (date(a.purchase_date) || 0))[0];
        if (!receipt) continue;
        if (plan === 'lifetime' && entitlement?.product_identifier !== sku) continue;
        const expiry = plan === 'lifetime' ? Infinity : date(receipt.purchase_date) + 30 * DAY;
        candidates.push({ receipt, sku, plan, expiry });
    }
    const valid = candidates.filter(({receipt, expiry}) => (
        transaction(receipt) && Number.isFinite(date(receipt.purchase_date)) &&
        date(receipt.purchase_date) <= now && expiry > now &&
        !receipt.refunded_at && !receipt.revoked_at && !receipt.is_pending &&
        typeof receipt.is_sandbox === 'boolean'
    )).sort((a,b) => b.expiry === a.expiry ? date(b.receipt.purchase_date) - date(a.receipt.purchase_date) : b.expiry - a.expiry);
    const result = valid[0];
    if (!result) return null;
    return {
        provider: 'google_play', paymentMethod: 'google_play_billing',
        productIdentifier: result.sku, billingPlan: result.plan,
        providerPaymentId: transaction(result.receipt),
        purchasedAt: new Date(date(result.receipt.purchase_date)).toISOString(),
        expiresAt: result.expiry === Infinity ? null : new Date(result.expiry).toISOString(),
        isSandbox: result.receipt.is_sandbox,
    };
}

function hasGooglePlayBadgeReceipt(subscriber, division) {
    const prefix = DIVISION_PREFIX[division];
    if (!prefix) return false;
    const base = 'com.younghustlersuniverse.' + prefix + '.';
    return Object.entries(subscriber?.subscriptions || {}).some(([sku,r]) =>
        [base+'monthly',base+'monthly:monthly'].includes(sku) && google(r)) ||
        [base+'lifetime',base+'30day'].some(sku => Array.isArray(subscriber?.non_subscriptions?.[sku]) &&
            subscriber.non_subscriptions[sku].some(google));
}

// Sandbox acceptance contract: the provider response must be fetched by the authenticated
// YHU user ID, never from a client receipt. This does not write grants or enable billing.
function verifyGooglePlaySandboxOwnership({ subscriber, authenticatedUserId, division, ownedReceipt, now = Date.now() }) {
    if (!str(authenticatedUserId) || subscriber?.original_app_user_id !== authenticatedUserId) {
        return { ok: false, code: 'google_play_owner_mismatch' };
    }
    const proof = getGooglePlayBadgeReceipt(subscriber, division, now);
    if (!proof || proof.isSandbox !== true || !['monthly', 'lifetime'].includes(proof.billingPlan)) {
        return { ok: false, code: 'google_play_sandbox_receipt_unverified' };
    }
    // The atomic transaction-ownership lookup is supplied by the QA repository.
    // Missing lookup evidence must not be mistaken for an unclaimed receipt.
    if (!ownedReceipt || typeof ownedReceipt !== 'object' || ownedReceipt.checked !== true ||
        ownedReceipt.providerPaymentId !== proof.providerPaymentId || ownedReceipt.isSandbox !== true) {
        return { ok: false, code: 'google_play_receipt_ownership_unverified' };
    }
    if (ownedReceipt.ownerId !== null && ownedReceipt.ownerId !== authenticatedUserId) {
        return { ok: false, code: 'google_play_owner_mismatch' };
    }
    return { ok: true, proof, existingOwner: ownedReceipt.ownerId === authenticatedUserId };
}

module.exports = { getGooglePlayBadgeReceipt, hasGooglePlayBadgeReceipt, verifyGooglePlaySandboxOwnership };

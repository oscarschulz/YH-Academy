'use strict';

const terminal = new Set(['expired','refunded','disputed','failed','inactive','cancelled','canceled','revoked']);
const pending = new Set(['draft','pending','pending_payment','checkout_started','verification_required','pending_membership_approval']);
const state = v => typeof v === 'string' ? v.trim().toLowerCase().replace(/[ -]+/g, '_') : '';

function expiryMillis(value) {
    if (typeof value === 'string' && value.trim()) return Date.parse(value);
    if (value && typeof value.toMillis === 'function') return value.toMillis();
    if (value instanceof Date) return value.getTime();
    if (typeof value === 'number' && Number.isFinite(value)) return value < 1e11 ? value * 1000 : value;
    return NaN;
}
function hasEntitlementExpired(entitlement = {}, now = Date.now()) {
    const until = expiryMillis(entitlement?.expiresAt || entitlement?.expires_at || entitlement?.expires_at_source);
    return Number.isFinite(until) && until <= now;
}
function isEntitlementActive(entitlement = {}, now = Date.now()) {
    if (!entitlement || typeof entitlement !== 'object' || hasEntitlementExpired(entitlement, now)) return false;
    const status = state(entitlement.status);
    const subscription = state(entitlement.subscriptionStatus);
    const payment = state(entitlement.paymentStatus);
    if (terminal.has(status) || pending.has(status) || terminal.has(subscription) || terminal.has(payment)) return false;
    return entitlement.active === true || status === 'active' || status === 'verified' || subscription === 'active';
}

module.exports = { hasEntitlementExpired, isEntitlementActive };

'use strict';

const state = value => String(value || '').trim().toLowerCase();
const DAY_MS = 86400000;

function hasApprovedBadgeDivision(row, division) {
    if (!row || !['academy', 'federation'].includes(division) || row.is_deleted === true ||
        ['deleted', 'suspended', 'disabled'].includes(state(row.account_status))) return false;
    const layers = [row.public_meta, row.data, row.raw_data, row].filter(Boolean);
    for (const layer of layers) {
        const status = state(layer[division + 'MembershipStatus'] || layer[division + 'ApplicationStatus'] ||
            layer[division + 'Application']?.status);
        if (status) return status === 'approved';
    }
    const flag = division === 'academy' ? 'hasAcademyAccess' : 'hasFederationAccess';
    return layers.find(layer => typeof layer[flag] === 'boolean')?.[flag] === true;
}

function getVerifiedOneTimeReceipt(subscriber, product, config, now = Date.now()) {
    if (config?.products?.[product] !== 'one_time') return null;
    const receipts = subscriber?.non_subscriptions?.[product];
    const subscription = subscriber?.subscriptions?.[product];
    const candidates = Array.isArray(receipts) ? receipts.slice() : [];
    if (subscription && typeof subscription === 'object') candidates.push(subscription);
    const sorted = candidates.sort((a,b) => Date.parse(b?.purchase_date) - Date.parse(a?.purchase_date));
    const receipt = sorted[0];
    const purchasedAt = Date.parse(receipt?.purchase_date);
    if (!receipt || !Number.isFinite(purchasedAt) || purchasedAt > now ||
        !String(receipt.store_transaction_id || receipt.id || '').trim() ||
        state(receipt.store) !== 'app_store' || receipt.refunded_at) return null;
    const explicitExpiry = Date.parse(receipt.expires_date);
    const expiry = Number.isFinite(explicitExpiry) ? explicitExpiry : purchasedAt + 30 * DAY_MS;
    if (expiry <= now) return null;
    return {...receipt, product_identifier: product, expires_date: new Date(expiry).toISOString()};
}

module.exports = { hasApprovedBadgeDivision, getVerifiedOneTimeReceipt };

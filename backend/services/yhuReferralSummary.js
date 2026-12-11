'use strict';

const text = value => String(value ?? '').trim();
const numeric = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const currencyOf = (value, fallback) => text(value || fallback).toUpperCase();
const minor = value => Math.round(numeric(value) * 100);
const identity = value => text(value.referredUid || value.uid || value.id);
const newest = (a, b) => text(b.earnedAt || b.createdAt).localeCompare(text(a.earnedAt || a.createdAt));

function currencyTotals(totals) {
    return [...totals.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([currency, amount]) => ({ currency, amount: amount / 100 }));
}

function buildYhuReferralSummary({ registered, attributed, earned, currency = 'USD', commissionRatePercent }) {
    const byUser = new Map();
    for (const item of [...attributed, ...registered]) {
        const referredUid = identity(item);
        if (!referredUid) continue;
        const row = byUser.get(referredUid) || {};
        for (const [key, value] of Object.entries(item)) {
            if (value !== '' && value != null) row[key] = value;
        }
        row.referredUid = referredUid;
        byUser.set(referredUid, row);
    }

    const byPayment = new Set();
    const totals = new Map();
    const perUser = new Map();
    const commissions = [];
    for (const item of [...earned].sort(newest)) {
        const referredUid = identity(item);
        const sourcePaymentId = text(item.sourcePaymentId);
        if (!referredUid || !sourcePaymentId || byPayment.has(sourcePaymentId)) continue;
        byPayment.add(sourcePaymentId);
        const unit = currencyOf(item.currency, currency);
        const amount = Math.max(0, minor(item.commissionAmount));
        totals.set(unit, (totals.get(unit) || 0) + amount);
        if (!byUser.has(referredUid)) byUser.set(referredUid, {
            id: referredUid, referredUid,
            referredName: item.referredName, referredUsername: item.referredUsername, referredEmail: item.referredEmail,
            referralCode: item.referralCode
        });
        let row = perUser.get(referredUid);
        const earnedAt = text(item.earnedAt || item.createdAt);
        if (!row) {
            row = { count: 0, totals: new Map(), first: earnedAt, latest: earnedAt, item };
            perUser.set(referredUid, row);
        }
        row.first = earnedAt || row.first;
        row.count++;
        row.totals.set(unit, (row.totals.get(unit) || 0) + amount);
        commissions.push({
            id: item.id, referredUid, sourcePaymentId, sourceDivision: item.sourceDivision,
            sourceFeature: item.sourceFeature, paymentAmount: numeric(item.paymentAmount),
            commissionAmount: amount / 100, commissionRatePercent: item.commissionRatePercent,
            currency: unit, status: item.status, earnedAt
        });
    }

    const referrals = [...byUser.values()].map(item => {
        const summary = perUser.get(item.referredUid);
        return {
            id: item.id || item.referredUid, referredUid: item.referredUid, referredName: text(item.referredName),
            referredEmail: text(item.referredEmail), referredUsername: text(item.referredUsername), referralCode: text(item.referralCode),
            status: summary ? 'commission_earned' : 'pending',
            rewardStatus: summary ? 'commission_created' : 'awaiting_payment',
            qualifiedDivision: summary?.item.sourceDivision || '', sourceFeature: summary?.item.sourceFeature || '',
            commissionRatePercent, commissionCount: summary?.count || 0,
            commissionAmount: (summary?.totals.get(currency) || 0) / 100,
            earnedByCurrency: currencyTotals(summary?.totals || new Map()), currency,
            capturedAt: text(item.capturedAt), qualifiedAt: summary?.first || '',
            latestCommissionAt: summary?.latest || '', rewardCreatedAt: summary?.latest || '',
            latestCommissionPaymentId: summary?.item.sourcePaymentId || ''
        };
    }).sort((a,b) => text(b.latestCommissionAt || b.capturedAt).localeCompare(text(a.latestCommissionAt || a.capturedAt)));
    const payingReferrals = perUser.size;
    return {
        referrals: referrals.slice(0,25), commissions: commissions.slice(0,25),
        stats: {
            total: byUser.size, pending: byUser.size - payingReferrals, qualified: payingReferrals,
            payingReferrals, commissionedPayments: commissions.length, rewardCreated: commissions.length,
            totalEarned: (totals.get(currency) || 0) / 100, earnedByCurrency: currencyTotals(totals),
            currency, commissionRatePercent
        }
    };
}

module.exports = { buildYhuReferralSummary };

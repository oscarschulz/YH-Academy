const { firestore } = require('../config/firebaseAdmin');
const { Timestamp } = require('firebase-admin/firestore');
const Stripe = require('stripe');
const crypto = require('crypto');
const paymentLedgerRepo = require('../backend/repositories/paymentLedgerRepo');
const academySupabaseRepo = require('../backend/repositories/academySupabaseRepo');
const verifiedBadgeSupabaseRepo = require('../backend/repositories/verifiedBadgeSupabaseRepo');
const federationConnectSupabaseRepo = require('../backend/repositories/federationConnectSupabaseRepo');
const { buildStripeCheckoutReturnUrl, resolveStripeCheckoutOrigin } = require('../backend/services/yhuStripeBadgeReturnUrl');
const { hasEntitlementExpired, isEntitlementActive } = require('../backend/services/yhuSubscriptionAccess');
const yhuUsersSupabaseRepo = require('../backend/repositories/yhuUsersSupabaseRepo');
const { hasApprovedBadgeDivision, getVerifiedOneTimeReceipt } = require('../backend/services/yhuBadgeEligibility');
const { hasGooglePlayBadgeReceipt, getGooglePlayBadgeReceipt } = require('../backend/services/yhuGooglePlayBadgeReceipt');
const { createGooglePlaySandboxService, fetchGooglePlaySandboxSubscriber } = require('../backend/services/yhuGooglePlaySandbox');
const { createGooglePlaySandboxClaimsRepo } = require('../backend/repositories/yhuGooglePlaySandboxClaimsRepo');
const { yhuSupabaseAdmin } = require('../config/supabaseAdmin');
const { scheduleStripeBadgeCancellation } = require('../backend/services/yhuStripeBadgeCancellation');
const { resolveFixedStripeBadgeCheckout } = require('../backend/services/yhuStripeBadgeFixedPrices');

function cleanText(value, fallback = '') {
    if (value === null || value === undefined) return fallback;
    return String(value).trim();
}

function cleanLower(value, fallback = '') {
    return cleanText(value, fallback).toLowerCase();
}

function toNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function getViewer(req) {
    return {
        id: cleanText(req.user?.id || req.user?.firebaseUid || req.user?.uid),
        firebaseUid: cleanText(req.user?.firebaseUid || req.user?.id || req.user?.uid),
        email: cleanText(req.user?.email).toLowerCase(),
        name: cleanText(req.user?.name || req.user?.fullName || req.user?.displayName || req.user?.username || 'Member'),
        username: cleanText(req.user?.username)
    };
}

function getPaymentOptions(req, res) {
    const stripeConfigured = !!cleanText(process.env.STRIPE_SECRET_KEY);

    const oxapayConfigured = !!cleanText(
        process.env.OXAPAY_MERCHANT_API_KEY ||
        process.env.OXAPAY_API_KEY ||
        ''
    );

    const providerStatus = (configured, fallbackStatus = 'active') => (
        configured ? fallbackStatus : 'setup_required'
    );

    return res.json({
        success: true,
        paymentProviders: [
            {
                id: 'stripe',
                label: 'Card / Bank Payment',
                status: providerStatus(stripeConfigured),
                configured: stripeConfigured,
                methods: ['card', 'bank'],
                currencies: ['fiat'],
                setupMessage: stripeConfigured
                    ? ''
                    : 'STRIPE_SECRET_KEY is not configured.'
            },
            {
                id: 'oxapay',
                label: 'Crypto Payment',
                status: providerStatus(oxapayConfigured),
                configured: oxapayConfigured,
                methods: ['crypto'],
                currencies: ['crypto'],
                setupMessage: oxapayConfigured
                    ? ''
                    : 'OXAPAY_MERCHANT_API_KEY is not configured.'
            },
            {
                id: 'manual',
                label: 'Manual Admin Payment',
                status: 'fallback',
                configured: true,
                methods: ['manual'],
                currencies: ['fiat', 'crypto'],
                setupMessage: ''
            }
        ]
    });
}

function getPayoutOptions(req, res) {
    return res.json({
        success: true,
        payoutMethods: [
            {
                id: 'local_bank',
                label: 'Withdraw to Local Bank',
                provider: 'manual',
                status: 'ledger_ready'
            },
            {
                id: 'card',
                label: 'Withdraw to Card',
                provider: 'manual',
                status: 'ledger_ready'
            },
            {
                id: 'crypto',
                label: 'Withdraw to Crypto Address',
                provider: 'oxapay',
                status: 'ledger_ready'
            }
        ]
    });
}

const VERIFIED_BADGE_PLANS = {
    academy: {
        division: 'academy',
        code: 'YHA',
        amountMonthly: 2.81,
        amountOneTime: 2.81,
        amountLifetime: 28.12,
        currency: 'USD',
        interval: 'month',
        asset: '/images/yha%20badge.png',
        sourceFeature: 'verified_badge',
        publicName: 'Academy Verified Badge',
        lifetimePublicName: 'Academy Lifetime Verified Badge'
    },
    federation: {
        division: 'federation',
        code: 'YHF',
        amountMonthly: 28.12,
        amountOneTime: 28.12,
        amountLifetime: 281.20,
        currency: 'USD',
        interval: 'month',
        asset: '/images/yhf%20badge.png',
        sourceFeature: 'verified_badge',
        publicName: 'Federation Verified Badge',
        lifetimePublicName: 'Federation Lifetime Verified Badge'
    }
};

function normalizeVerifiedBadgeDivision(value = '') {
    const clean = cleanLower(value);

    if (clean === 'academy' || clean === 'yha') return 'academy';
    if (clean === 'federation' || clean === 'yhf') return 'federation';

    return '';
}

function getVerifiedBadgePlan(division = '') {
    const normalizedDivision = normalizeVerifiedBadgeDivision(division);
    return normalizedDivision ? VERIFIED_BADGE_PLANS[normalizedDivision] : null;
}

function getVerifiedBadgePaymentRecordId(viewerId = '', division = '') {
    const cleanViewerId = cleanText(viewerId).replace(/[^a-zA-Z0-9_-]+/g, '_');
    const cleanDivision = normalizeVerifiedBadgeDivision(division) || 'badge';

    return `verified_badge_${cleanDivision}_${cleanViewerId}`.slice(0, 180);
}

/* PATCH: Verified Badge Supabase helpers */
function getVerifiedBadgeUserIdentity(userData = {}, fallback = {}) {
    const source = userData && typeof userData === 'object' ? userData : {};

    return {
        email: cleanText(fallback.email || source.email || source.userEmail || '').toLowerCase(),
        name: cleanText(
            fallback.name ||
            source.fullName ||
            source.name ||
            source.displayName ||
            source.username ||
            fallback.email ||
            'YH Member'
        )
    };
}

async function syncVerifiedBadgeStatusToSupabase({ userId = '', userData = {}, viewer = {}, division = '', badge = {} } = {}) {
    const cleanUserId = cleanText(userId || viewer.id || viewer.firebaseUid);
    const cleanDivision = normalizeVerifiedBadgeDivision(division || badge.division);

    if (!cleanUserId || !cleanDivision || !badge || typeof badge !== 'object') return null;

    try {
        const identity = getVerifiedBadgeUserIdentity(userData, viewer);

        return await verifiedBadgeSupabaseRepo.upsertVerifiedBadgeRecord(
            verifiedBadgeSupabaseRepo.buildVerifiedBadgePayload({
                userId: cleanUserId,
                userEmail: identity.email,
                userName: identity.name,
                division: cleanDivision,
                badge,
                sourceDocumentPath: `users/${cleanUserId}/verificationBadges/${cleanDivision}`
            })
        );
    } catch (error) {
        console.error('Verified Badge Supabase sync failed:', error?.message || error);
        return null;
    }
}

async function loadVerifiedBadgeStatusesSupabaseMerged(viewer = {}, userData = {}) {
    const firestoreBadges = userData.verificationBadges && typeof userData.verificationBadges === 'object'
        ? userData.verificationBadges
        : {};

    const cleanUserId = cleanText(viewer.id || viewer.firebaseUid);

    if (!cleanUserId) return firestoreBadges;

    try {
        const supabaseBadges = await verifiedBadgeSupabaseRepo.listVerifiedBadgesForUser(cleanUserId);

        if (!Array.isArray(supabaseBadges) || !supabaseBadges.length) {
            return firestoreBadges;
        }

        return supabaseBadges.reduce((next, badge) => {
            const division = normalizeVerifiedBadgeDivision(badge.division);
            if (!division) return next;

            next[division] = {
                ...(next[division] && typeof next[division] === 'object' ? next[division] : {}),
                ...badge,
                sourceDatabase: 'supabase'
            };

            return next;
        }, { ...firestoreBadges });
    } catch (error) {
        console.error('Verified Badge Supabase read failed; using Firestore fallback:', error?.message || error);
        return firestoreBadges;
    }
}
/* END PATCH: Verified Badge Supabase helpers */

function normalizeVerifiedBadgeBillingPlan(value = '', fallback = 'monthly') {
    const clean = cleanLower(value || fallback);

    if (clean === 'monthly' || clean === 'month' || clean === 'subscription' || clean === 'recurring') {
        return 'monthly';
    }

    if (clean === 'lifetime' || clean === 'life_time' || clean === 'forever') {
        return 'lifetime';
    }

    if (clean === 'one_time' || clean === 'one-time' || clean === 'onetime' || clean === 'single') {
        return 'one_time';
    }

    return fallback === 'lifetime' || fallback === 'one_time' ? fallback : 'monthly';
}

function getVerifiedBadgeBillingAmount(plan = {}, billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeVerifiedBadgeBillingPlan(billingPlan);

    if (cleanBillingPlan === 'lifetime') {
        return toNumber(plan.amountLifetime, plan.amountMonthly);
    }

    if (cleanBillingPlan === 'one_time') {
        return toNumber(plan.amountOneTime, plan.amountMonthly);
    }

    return toNumber(plan.amountMonthly, 0);
}

function getVerifiedBadgeBillingInterval(billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeVerifiedBadgeBillingPlan(billingPlan);

    if (cleanBillingPlan === 'lifetime') return 'lifetime';
    if (cleanBillingPlan === 'one_time') return '30_days';

    return 'month';
}

function getVerifiedBadgeAccessExpiresAt(billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeVerifiedBadgeBillingPlan(billingPlan);
    if (cleanBillingPlan === 'lifetime') return '';

    const expiresAt = new Date();

    if (cleanBillingPlan === 'one_time') {
        expiresAt.setUTCDate(expiresAt.getUTCDate() + 30);
        return expiresAt.toISOString();
    }

    expiresAt.setUTCMonth(expiresAt.getUTCMonth() + 1);
    return expiresAt.toISOString();
}

function getVerifiedBadgeBillingLabel(billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeVerifiedBadgeBillingPlan(billingPlan);

    if (cleanBillingPlan === 'lifetime') return 'Lifetime Access';
    if (cleanBillingPlan === 'one_time') return '30-Day One-Time Access';

    return 'Monthly Subscription';
}

function buildVerifiedBadgeBillingMetadata(plan = {}, billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeVerifiedBadgeBillingPlan(billingPlan);
    const amount = getVerifiedBadgeBillingAmount(plan, cleanBillingPlan);

    return {
        billingPlan: cleanBillingPlan,
        billingInterval: getVerifiedBadgeBillingInterval(cleanBillingPlan),
        accessDuration: cleanBillingPlan === 'lifetime' ? 'lifetime' : cleanBillingPlan === 'one_time' ? '30_days' : 'monthly_recurring',
        lifetimeAccess: cleanBillingPlan === 'lifetime',
        isRecurring: cleanBillingPlan === 'monthly',
        amount,
        publicBillingLabel: getVerifiedBadgeBillingLabel(cleanBillingPlan)
    };
}

function isVerifiedBadgeExpired(badge = {}) {
    return hasEntitlementExpired(badge);
}

function buildPendingVerifiedBadgePayload(plan = {}, payment = {}) {
    const provider = cleanLower(payment.provider || 'unselected');
    const paymentStatus = cleanLower(payment.status || 'draft');
    const providerStatus = cleanLower(payment.providerStatus || '');
    const metadata = payment.metadata && typeof payment.metadata === 'object' ? payment.metadata : {};
    const billingPlan = normalizeVerifiedBadgeBillingPlan(metadata.billingPlan || metadata.accessType || 'monthly');
    const amount = getVerifiedBadgeBillingAmount(plan, billingPlan);

    const isAutomatedCheckoutProvider = ['stripe', 'oxapay'].includes(provider);

    const badgeStatus =
        isAutomatedCheckoutProvider && paymentStatus === 'checkout_started'
            ? 'checkout_started'
            : paymentStatus === 'cancelled' || paymentStatus === 'canceled'
                ? 'cancelled'
                : paymentStatus === 'expired' || paymentStatus === 'failed'
                    ? paymentStatus
                    : 'pending_payment';

    return {
        active: false,
        status: badgeStatus,
        code: cleanText(plan.code),
        division: cleanText(plan.division),
        amountMonthly: toNumber(plan.amountMonthly, 0),
        amount,
        currency: cleanText(plan.currency || 'USD').toUpperCase() || 'USD',
        interval: getVerifiedBadgeBillingInterval(billingPlan),
        billingPlan,
        billingLabel: getVerifiedBadgeBillingLabel(billingPlan),
        lifetimeAccess: billingPlan === 'lifetime',
        asset: cleanText(plan.asset),
        paymentLedgerId: cleanText(payment.id),
        paymentStatus: paymentStatus || 'draft',
        provider,
        providerStatus,
        paymentMethod: cleanText(payment.paymentMethod || 'unselected'),
        updatedAt: new Date().toISOString()
    };
}

const ACADEMY_LEARN_FROM_ACCESS_PLAN = Object.freeze({
    sourceDivision: 'academy',
    sourceFeature: 'academy_learn_from_access',
    publicName: 'Academy Learn From Access',
    monthlyAmount: 2.81,
    oneTimeAmount: 28.12,
    currency: 'USD',
    monthlyInterval: 'month'
});

function normalizeLearnFromAccessType(value = '') {
    const clean = cleanLower(value);

    if (clean === 'monthly' || clean === 'stripe') return 'monthly';
    if (clean === 'one_time' || clean === 'onetime' || clean === 'one-time' || clean === 'oxapay') return 'one_time';

    return '';
}

function getAcademyLearnFromPaymentRecordId(viewerId = '', accessType = '') {
    const cleanViewerId = cleanText(viewerId).replace(/[^a-zA-Z0-9_-]+/g, '_');
    const cleanAccessType = normalizeLearnFromAccessType(accessType) || 'access';

    return `academy_learn_from_${cleanAccessType}_${cleanViewerId}`.slice(0, 180);
}

function normalizeAcademyLearnFromAccess(rawAccess = {}) {
    const access = rawAccess && typeof rawAccess === 'object' ? rawAccess : {};
    const status = cleanLower(access.status || '');
    const active = isEntitlementActive(access);

    return {
        active,
        status: hasEntitlementExpired(access) ? 'expired' : active ? 'active' : (status || 'none'),
        accessType: cleanText(access.accessType || ''),
        product: 'academy_learn_from_access',
        name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
        amountMonthly: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
        amountOneTime: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
        currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
        paymentLedgerId: cleanText(access.paymentLedgerId || ''),
        provider: cleanText(access.provider || ''),
        providerPaymentId: cleanText(access.providerPaymentId || ''),
        providerSubscriptionId: cleanText(access.providerSubscriptionId || access.stripeSubscriptionId || ''),
        activatedAt: cleanText(access.activatedAt || ''),
        expiresAt: cleanText(access.expiresAt || ''),
        updatedAt: cleanText(access.updatedAt || '')
    };
}

function getAcademyVerifiedBadgeForLearnFrom(userData = {}) {
    const sources = [
        userData?.verificationBadges,
        userData?.verifiedBadges,
        userData?.yhVerificationBadges,
        userData?.badges,
        userData?.badgeSubscriptions
    ].filter((source) => source && typeof source === 'object');

    for (const source of sources) {
        const badge = source.academy && typeof source.academy === 'object'
            ? source.academy
            : source.yha && typeof source.yha === 'object'
                ? source.yha
                : null;

        if (badge) return badge;
    }

    return {};
}

function isAcademyVerifiedBadgeObjectActiveForLearnFrom(badge = {}) {
    return isEntitlementActive(badge);
}

function isAcademyVerifiedBadgeActiveForLearnFrom(userData = {}) {
    return isAcademyVerifiedBadgeObjectActiveForLearnFrom(
        getAcademyVerifiedBadgeForLearnFrom(userData)
    );
}

function getAcademyVerifiedBadgePaymentForLearnFrom(payments = []) {
    const activeStatuses = new Set([
        'paid',
        'active',
        'verified',
        'succeeded',
        'success',
        'completed',
        'manual_paid',
        'admin_paid'
    ]);

    return (Array.isArray(payments) ? payments : []).find((payment) => {
        const metadata = payment?.metadata && typeof payment.metadata === 'object'
            ? payment.metadata
            : {};

        const sourceFeature = cleanLower(
            payment.sourceFeature ||
            metadata.sourceFeature ||
            metadata.product ||
            metadata.kind ||
            ''
        );

        const sourceDivision = cleanLower(
            payment.sourceDivision ||
            metadata.sourceDivision ||
            metadata.badgeDivision ||
            metadata.division ||
            ''
        );

        const badgeCode = cleanLower(
            metadata.badgeCode ||
            payment.badgeCode ||
            ''
        );

        const status = cleanLower(payment.status || payment.paymentStatus || '');
        const providerStatus = cleanLower(payment.providerStatus || '');
        const provider = cleanLower(payment.provider || metadata.provider || '');

        /*
         * Apple access is authoritative through RevenueCat.
         * A historical paid App Store transaction must not
         * independently unlock access after entitlement loss.
         */
        if (provider === 'apple') {
            return false;
        }

        const isAcademyYhaBadge =
            sourceFeature === 'verified_badge' &&
            (
                sourceDivision === 'academy' ||
                badgeCode === 'yha'
            );

        const isPaidOrActive =
            activeStatuses.has(status) ||
            activeStatuses.has(providerStatus) ||
            (
                provider === 'manual' &&
                (
                    status === 'paid' ||
                    providerStatus === 'paid' ||
                    providerStatus === 'manual_paid' ||
                    providerStatus === 'admin_paid'
                )
            );

        return isAcademyYhaBadge && isPaidOrActive;
    }) || null;
}

function buildAcademyLearnFromAccessFromYhaBadge(userData = {}) {
    const badge = getAcademyVerifiedBadgeForLearnFrom(userData);

    return {
        active: true,
        status: 'active',
        accessType: 'yha_badge',
        product: 'academy_learn_from_access',
        name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
        amountMonthly: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
        amountOneTime: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
        currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
        paymentLedgerId: cleanText(badge.paymentLedgerId || ''),
        provider: cleanText(badge.provider || ''),
        providerPaymentId: cleanText(badge.providerPaymentId || ''),
        providerSubscriptionId: cleanText(badge.providerSubscriptionId || badge.stripeSubscriptionId || ''),
        activatedAt: cleanText(badge.activatedAt || badge.approvedAt || ''),
        expiresAt: cleanText(badge.expiresAt || ''),
        updatedAt: cleanText(badge.updatedAt || ''),
        unlockedBy: 'yha_verified_badge',
        badgeCode: cleanText(badge.code || 'YHA'),
        badgeDivision: 'academy'
    };
}

function buildAcademyLearnFromAccessFromYhaPayment(payment = {}) {
    const metadata = payment?.metadata && typeof payment.metadata === 'object'
        ? payment.metadata
        : {};

    return {
        active: true,
        status: 'active',
        accessType: 'yha_badge',
        product: 'academy_learn_from_access',
        name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
        amountMonthly: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
        amountOneTime: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
        currency: cleanText(payment.currency || ACADEMY_LEARN_FROM_ACCESS_PLAN.currency).toUpperCase() || ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
        paymentLedgerId: cleanText(payment.id || ''),
        provider: cleanText(payment.provider || metadata.provider || 'manual'),
        providerPaymentId: cleanText(payment.providerPaymentId || metadata.providerPaymentId || ''),
        providerSubscriptionId: cleanText(payment.providerSubscriptionId || metadata.providerSubscriptionId || metadata.stripeSubscriptionId || ''),
        activatedAt: cleanText(payment.paidAt || payment.updatedAt || payment.createdAt || ''),
        expiresAt: cleanText(payment.expiresAt || metadata.expiresAt || ''),
        updatedAt: cleanText(payment.updatedAt || ''),
        unlockedBy: 'yha_verified_badge_payment',
        badgeCode: 'YHA',
        badgeDivision: 'academy'
    };
}

function buildPendingAcademyLearnFromAccessPayload(payment = {}, accessType = '') {
    const provider = cleanLower(payment.provider || 'unselected');
    const paymentStatus = cleanLower(payment.status || 'draft');
    const providerStatus = cleanLower(payment.providerStatus || '');
    const normalizedAccessType = normalizeLearnFromAccessType(accessType || payment.metadata?.accessType || '');

    return {
        active: false,
        status: paymentStatus === 'checkout_started'
            ? 'checkout_started'
            : paymentStatus === 'cancelled' || paymentStatus === 'canceled'
                ? 'cancelled'
                : paymentStatus === 'expired' || paymentStatus === 'failed'
                    ? paymentStatus
                    : 'pending_payment',
        product: 'academy_learn_from_access',
        name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
        accessType: normalizedAccessType,
        amountMonthly: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
        amountOneTime: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
        currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
        paymentLedgerId: cleanText(payment.id),
        paymentStatus: paymentStatus || 'draft',
        provider,
        providerStatus,
        paymentMethod: cleanText(payment.paymentMethod || 'unselected'),
        updatedAt: new Date().toISOString()
    };
}

function buildAcademyLearnFromOrderId(paymentId = '') {
    const cleanPaymentId = cleanText(paymentId)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');

    const seed =
        cleanPaymentId ||
        `learn_from_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const digest = crypto
        .createHash('sha256')
        .update(seed)
        .digest('hex')
        .slice(0, 18);

    return `yh_lfa_${digest}`.slice(0, 50);
}

async function createOrRefreshAcademyLearnFromPayment(viewer = {}, accessType = '', options = {}) {
    if (!viewer.id) {
        const error = new Error('Unauthorized.');
        error.statusCode = 401;
        throw error;
    }

    const normalizedAccessType = normalizeLearnFromAccessType(accessType);

    if (!normalizedAccessType) {
        const error = new Error('Invalid Learn From access type.');
        error.statusCode = 400;
        throw error;
    }

    const userRef = firestore.collection('users').doc(viewer.id);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
        const error = new Error('User account not found.');
        error.statusCode = 404;
        throw error;
    }

    const userData = userSnap.data() || {};
    const currentAccess = normalizeAcademyLearnFromAccess(userData.academyLearnFromAccess);

    if (currentAccess.active) {
        const error = new Error('Academy Learn From access is already active.');
        error.statusCode = 409;
        error.payload = {
            access: currentAccess
        };
        throw error;
    }

    const provider = cleanLower(options.provider || 'unselected');
    const amount = normalizedAccessType === 'monthly'
        ? ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount
        : ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount;

    const recordId = getAcademyLearnFromPaymentRecordId(viewer.id, normalizedAccessType);

    const payment = await paymentLedgerRepo.upsertPaymentRecord({
        id: recordId,
        sourceDivision: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceDivision,
        sourceFeature: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceFeature,
        sourceRecordId: `${viewer.id}_${normalizedAccessType}`,

        payerUid: viewer.id,
        payerEmail: viewer.email,
        payerName: viewer.name,

        provider,
        providerOptions: ['stripe', 'oxapay'],
        providerPaymentId: cleanText(options.providerPaymentId),
        providerCheckoutUrl: cleanText(options.providerCheckoutUrl),
        providerStatus: cleanText(options.providerStatus),

        status: cleanLower(options.status || 'draft') || 'draft',
        paymentMethod: cleanText(options.paymentMethod || getBadgePaymentMethodForProvider(provider)),

        amount,
        currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,

        platformCommissionAmount: amount,
        operatorPayoutAmount: 0,

        metadata: {
            kind: 'academy_learn_from_access',
            product: 'academy_learn_from_access',
            publicName: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
            accessType: normalizedAccessType,
            billingInterval: normalizedAccessType === 'monthly'
                ? ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyInterval
                : 'one_time',
            userId: viewer.id,
            userEmail: viewer.email,
            userName: viewer.name,
            ...(options.metadata && typeof options.metadata === 'object' ? options.metadata : {})
        }
    });

    await userRef.set({
        academyLearnFromAccess: buildPendingAcademyLearnFromAccessPayload(payment, normalizedAccessType),
        updatedAt: new Date().toISOString()
    }, { merge: true });

    return {
        userRef,
        userData,
        access: buildPendingAcademyLearnFromAccessPayload(payment, normalizedAccessType),
        payment,
        accessType: normalizedAccessType
    };
}

async function getAcademyLearnFromAccess(req, res) {
    try {
        const viewer = getViewer(req);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const userSnap = await firestore.collection('users').doc(viewer.id).get();
        const userData = userSnap.exists ? (userSnap.data() || {}) : {};

        const directAccess = normalizeAcademyLearnFromAccess(userData.academyLearnFromAccess);

        const currentBadges = await loadVerifiedBadgeStatusesSupabaseMerged(viewer, userData);
        const accessUserData = { ...userData, verificationBadges: currentBadges };
        const access = directAccess.active === true
            ? directAccess
            : isAcademyVerifiedBadgeActiveForLearnFrom(accessUserData)
                ? buildAcademyLearnFromAccessFromYhaBadge(accessUserData)
                : directAccess;

        return res.json({
            success: true,
            access,
            pricing: {
                monthly: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
                oneTime: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
                currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency
            }
        });
    } catch (error) {
        console.error('get academy learn from access error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to load Academy Learn From access.'
        });
    }
}

async function createAcademyLearnFromStripeCheckoutSession(req, res) {
    try {
        const viewer = getViewer(req);
        const returnOrigin = resolveStripeCheckoutOrigin(process.env, req);
        const returnPath = req.body?.returnTo || req.body?.returnPath;
        const stripe = getBadgeStripeClient();

        const initial = await createOrRefreshAcademyLearnFromPayment(viewer, 'monthly', {
            provider: 'stripe',
            paymentMethod: 'card_bank_wallet',
            status: 'checkout_started',
            providerStatus: 'checkout_starting'
        });

        const successUrl = buildStripeCheckoutReturnUrl(returnOrigin, returnPath, {
            learnFromPayment: 'success',
            provider: 'stripe',
            payment: initial.payment.id,
            session_id: '{CHECKOUT_SESSION_ID}'
        });

        const cancelUrl = buildStripeCheckoutReturnUrl(returnOrigin, returnPath, {
            learnFromPayment: 'cancelled',
            provider: 'stripe',
            payment: initial.payment.id
        });

        const session = await stripe.checkout.sessions.create({
            mode: 'subscription',
            client_reference_id: initial.payment.id,
            customer_email: viewer.email || undefined,
            success_url: successUrl,
            cancel_url: cancelUrl,
            line_items: [
                {
                    quantity: 1,
                    price_data: {
                        currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency.toLowerCase(),
                        unit_amount: Math.round(ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount * 100),
                        recurring: {
                            interval: 'month'
                        },
                        product_data: {
                            name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                            description: 'Monthly access to Academy Learn From mentor/personality modes.'
                        }
                    }
                }
            ],
            metadata: {
                kind: 'academy_learn_from_access',
                paymentLedgerId: initial.payment.id,
                accessType: 'monthly',
                userId: viewer.id,
                userEmail: viewer.email
            },
            subscription_data: {
                metadata: {
                    kind: 'academy_learn_from_access',
                    paymentLedgerId: initial.payment.id,
                    accessType: 'monthly',
                    userId: viewer.id,
                    userEmail: viewer.email
                }
            }
        });

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            id: initial.payment.id,
            sourceDivision: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceDivision,
            sourceFeature: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceFeature,
            sourceRecordId: `${viewer.id}_monthly`,

            payerUid: viewer.id,
            payerEmail: viewer.email,
            payerName: viewer.name,

            provider: 'stripe',
            providerOptions: ['stripe', 'oxapay'],
            providerPaymentId: cleanText(session.id),
            providerCheckoutUrl: cleanText(session.url),
            providerStatus: 'checkout_session_created',

            status: 'checkout_started',
            paymentMethod: 'card_bank_wallet',

            amount: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
            currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,

            platformCommissionAmount: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
            operatorPayoutAmount: 0,

            metadata: {
                kind: 'academy_learn_from_access',
                product: 'academy_learn_from_access',
                publicName: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                accessType: 'monthly',
                billingInterval: 'month',
                userId: viewer.id,
                userEmail: viewer.email,
                userName: viewer.name,
                stripeCheckoutSessionId: cleanText(session.id)
            }
        });

        await initial.userRef.set({
            academyLearnFromAccess: buildPendingAcademyLearnFromAccessPayload(payment, 'monthly'),
            updatedAt: new Date().toISOString()
        }, { merge: true });

        return res.json({
            success: true,
            provider: 'stripe',
            providerLabel: 'Stripe',
            product: 'academy_learn_from_access',
            access: buildPendingAcademyLearnFromAccessPayload(payment, 'monthly'),
            payment,
            paymentLedgerId: payment.id,
            checkoutSessionId: session.id,
            url: session.url
        });
    } catch (error) {
        console.error('academy learn from stripe checkout error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to start Stripe Checkout for Academy Learn From access.',
            ...(error.payload && typeof error.payload === 'object' ? error.payload : {})
        });
    }
}

async function createAcademyLearnFromOxaPayInvoice(req, res) {
    try {
        const viewer = getViewer(req);

        const initial = await createOrRefreshAcademyLearnFromPayment(viewer, 'one_time', {
            provider: 'oxapay',
            paymentMethod: 'crypto',
            status: 'checkout_started',
            providerStatus: 'invoice_starting'
        });

        const baseUrl = resolveBadgePublicBaseUrl(req);
        const orderId = buildAcademyLearnFromOrderId(initial.payment.id);

        const invoicePayload = {
            amount: Number(ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount.toFixed(2)),
            currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
            lifetime: Math.max(15, Math.min(2880, Number(process.env.OXAPAY_INVOICE_LIFETIME_MINUTES || 60))),
            fee_paid_by_payer: Number(process.env.OXAPAY_FEE_PAID_BY_PAYER || 1),
            mixed_payment: true,
            callback_url: `${baseUrl}/api/oxapay/webhook`,
            return_url: buildBadgeReturnUrl(req, {
                learnFromPayment: 'success',
                provider: 'oxapay',
                payment: initial.payment.id
            }),
            email: viewer.email || undefined,
            order_id: orderId,
            thanks_message: 'Payment received. Return to YH Academy to unlock Learn From mode.',
            description: `${ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName}: one-time access`,
            sandbox: isOxaPaySandboxEnabled()
        };

        const invoiceResult = await callOxaPayInvoiceApi(invoicePayload);
        const invoice = invoiceResult.data || {};
        const trackId = cleanText(invoice.track_id);
        const paymentUrl = cleanText(invoice.payment_url);

        if (!trackId || !paymentUrl) {
            return res.status(502).json({
                success: false,
                message: 'OxaPay did not return a valid invoice URL.'
            });
        }

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            id: initial.payment.id,
            sourceDivision: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceDivision,
            sourceFeature: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceFeature,
            sourceRecordId: `${viewer.id}_one_time`,

            payerUid: viewer.id,
            payerEmail: viewer.email,
            payerName: viewer.name,

            provider: 'oxapay',
            providerOptions: ['stripe', 'oxapay'],
            providerPaymentId: trackId,
            providerCheckoutUrl: paymentUrl,
            providerStatus: 'invoice_created',

            status: 'checkout_started',
            paymentMethod: 'crypto',

            amount: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
            currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,

            platformCommissionAmount: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
            operatorPayoutAmount: 0,

            metadata: {
                kind: 'academy_learn_from_access',
                product: 'academy_learn_from_access',
                publicName: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                accessType: 'one_time',
                billingInterval: 'one_time',
                userId: viewer.id,
                userEmail: viewer.email,
                userName: viewer.name,
                oxapayTrackId: trackId,
                oxapayOrderId: orderId,
                oxapayInvoicePayload: invoicePayload
            }
        });

        await initial.userRef.set({
            academyLearnFromAccess: buildPendingAcademyLearnFromAccessPayload(payment, 'one_time'),
            updatedAt: new Date().toISOString()
        }, { merge: true });

        return res.json({
            success: true,
            provider: 'oxapay',
            providerLabel: 'OxaPay',
            product: 'academy_learn_from_access',
            access: buildPendingAcademyLearnFromAccessPayload(payment, 'one_time'),
            payment,
            paymentLedgerId: payment.id,
            oxapayTrackId: trackId,
            url: paymentUrl
        });
    } catch (error) {
        console.error('academy learn from oxapay invoice error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to start OxaPay invoice for Academy Learn From access.',
            ...(error.payload && typeof error.payload === 'object' ? error.payload : {})
        });
    }
}
function getBadgeStripeClient() {
    const key = cleanText(process.env.STRIPE_SECRET_KEY);

    if (!key) {
        const error = new Error('STRIPE_SECRET_KEY is not configured.');
        error.statusCode = 503;
        throw error;
    }

    return new Stripe(key);
}

function resolveBadgePublicBaseUrl(req = null) {
    const configured = cleanText(
        process.env.PUBLIC_BASE_URL ||
        process.env.APP_BASE_URL ||
        process.env.BASE_URL ||
        ''
    );

    if (configured) return configured.replace(/\/+$/, '');

    const proto = cleanText(
        req?.headers?.['x-forwarded-proto'] ||
        req?.protocol ||
        'https'
    ).split(',')[0];

    const host = cleanText(
        req?.headers?.['x-forwarded-host'] ||
        req?.headers?.host ||
        ''
    ).split(',')[0];

    if (!host) {
        const error = new Error('PUBLIC_BASE_URL is not configured.');
        error.statusCode = 503;
        throw error;
    }

    return `${proto}://${host}`.replace(/\/+$/, '');
}

function normalizeBadgeReturnPath(value = '') {
    const clean = cleanText(value || '/dashboard');

    if (!clean || !clean.startsWith('/') || clean.startsWith('//')) {
        return '/dashboard';
    }

    return clean;
}

function buildBadgeReturnUrl(req, params = {}) {
    const baseUrl = resolveBadgePublicBaseUrl(req);
    const returnPath = normalizeBadgeReturnPath(req.body?.returnTo || req.body?.returnPath || '/dashboard');
    const joiner = returnPath.includes('?') ? '&' : '?';
    const query = new URLSearchParams(params).toString();

    return `${baseUrl}${returnPath}${joiner}${query}`;
}

function getBadgePaymentMethodForProvider(provider = '') {
    const clean = cleanLower(provider);

    if (clean === 'stripe') return 'card_bank_wallet';
    if (clean === 'oxapay') return 'crypto';
    if (clean === 'manual') return 'manual';

    return 'unselected';
}

function getOxaPayMerchantApiKey() {
    const key = cleanText(
        process.env.OXAPAY_MERCHANT_API_KEY ||
        process.env.OXAPAY_API_KEY ||
        ''
    );

    if (!key) {
        const error = new Error('OXAPAY_MERCHANT_API_KEY is not configured.');
        error.statusCode = 503;
        throw error;
    }

    return key;
}

function isOxaPaySandboxEnabled() {
    return String(process.env.OXAPAY_SANDBOX || '').trim().toLowerCase() === 'true';
}

function buildVerifiedBadgeOrderId(paymentId = '', division = '') {
    const cleanDivision = normalizeVerifiedBadgeDivision(division) || 'badge';

    const cleanPaymentId = cleanText(paymentId)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '');

    const seed =
        cleanPaymentId ||
        `${cleanDivision}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;

    const digest = crypto
        .createHash('sha256')
        .update(seed)
        .digest('hex')
        .slice(0, 18);

    return `yh_badge_${cleanDivision}_${digest}`.slice(0, 50);
}

async function callOxaPayInvoiceApi(payload = {}) {
    const response = await fetch('https://api.oxapay.com/v1/payment/invoice', {
        method: 'POST',
        headers: {
            merchant_api_key: getOxaPayMerchantApiKey(),
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
    });

    let data = null;

    try {
        data = await response.json();
    } catch (_) {
        data = null;
    }

    if (!response.ok || Number(data?.status || 0) >= 400 || data?.error?.message) {
        const error = new Error(
            data?.error?.message ||
            data?.message ||
            `OxaPay invoice request failed with status ${response.status}.`
        );
        error.statusCode = response.status || 500;
        error.payload = data;
        throw error;
    }

    return data || {};
}

function badgeEligibilityMessage(division) {
    return 'Approved ' + (division === 'academy' ? 'Academy' : 'Federation') + ' access is required before availing this badge';
}

async function readBadgeEligibility(viewer, plan) {
    const row = await yhuUsersSupabaseRepo.getByUid(viewer.id);
    return hasApprovedBadgeDivision(row, plan.division);
}

function googlePlaySandboxService() {
    return createGooglePlaySandboxService({
        fetchSubscriber: fetchGooglePlaySandboxSubscriber,
        claims: createGooglePlaySandboxClaimsRepo(yhuSupabaseAdmin)
    });
}
function isGooglePlayRequest(req) {
    return req.get?.('X-YHU-Native-Store') === 'google_play';
}
async function getVerifiedBadgeEligibility(req, res) {
    res.set('Cache-Control', 'private, no-store');
    const viewer = getViewer(req);
    const plan = getVerifiedBadgePlan(req.params.division);
    if (!viewer.id) return res.status(401).json({ success: false, message: 'Unauthorized' });
    if (!plan) return res.status(400).json({ success: false, message: 'Invalid badge division' });
    try {
        if (isGooglePlayRequest(req)) {
            const sandbox = googlePlaySandboxService();
            if (!await sandbox.ready(viewer.id)) return res.json({success:true,eligible:false,alreadyActive:false,
                googlePlayBillingReady:false,googlePlayRestoreReady:false,qaOnly:false});
            const eligible = await readBadgeEligibility(viewer,plan);
            const badges = await verifiedBadgeSupabaseRepo.listVerifiedBadgesForUser(viewer.id);
            const badge = badges.find(row=>row.division===plan.division) || {};
            const ready = eligible;
            let projectedBadge = badge;
            if (ready && !isVerifiedBadgeActiveState(badge)) {
                const probe = await sandbox.sync({userId:viewer.id,division:plan.division,eligible,
                    currentBadge:badge,claim:false});
                if (probe.status===200 && probe.body.qaOnly===true) projectedBadge=probe.body.badge;
            }
            return res.json({success:true,eligible,alreadyActive:isVerifiedBadgeActiveState(projectedBadge),
                badge:projectedBadge,googlePlayBillingReady:ready,googlePlayRestoreReady:ready,qaOnly:ready,
                message:eligible ? '' : badgeEligibilityMessage(plan.division)});
        }
        const eligible = await readBadgeEligibility(viewer, plan);
        const snap = await firestore.collection('users').doc(viewer.id).get();
        const badges = await loadVerifiedBadgeStatusesSupabaseMerged(viewer, snap.data() || {});
        const badge = badges[plan.division] || {};
        return res.json({ success: true, eligible, alreadyActive: isVerifiedBadgeActiveState(badge),
            badge, googlePlayBillingReady: false, googlePlayRestoreReady: false, message: eligible ? '' : badgeEligibilityMessage(plan.division) });
    } catch (error) {
        return res.status(503).json({ success: false, message: 'Badge eligibility could not be checked. Please retry' });
    }
}

async function createOrRefreshVerifiedBadgePayment(viewer = {}, plan = {}, options = {}) {
    if (!viewer.id) {
        const error = new Error('Unauthorized.');
        error.statusCode = 401;
        throw error;
    }

    if (!plan?.division) {
        const error = new Error('Invalid badge division. Use academy or federation.');
        error.statusCode = 400;
        throw error;
    }

    if (!await readBadgeEligibility(viewer, plan)) {
        const error = new Error(badgeEligibilityMessage(plan.division));
        error.statusCode = 403;
        throw error;
    }
    const userRef = firestore.collection('users').doc(viewer.id);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
        const error = new Error('User account not found.');
        error.statusCode = 404;
        throw error;
    }

    const userData = userSnap.data() || {};
    const currentBadges = await loadVerifiedBadgeStatusesSupabaseMerged(viewer, userData);

    const currentBadge =
        currentBadges[plan.division] && typeof currentBadges[plan.division] === 'object'
            ? currentBadges[plan.division]
            : {};

    if (isVerifiedBadgeActiveState(currentBadge) || currentBadge.status === 'pending_membership_approval') {
        const error = new Error(`${plan.code} badge is already active.`);
        error.statusCode = 409;
        error.payload = {
            division: plan.division,
            badge: currentBadge
        };
        throw error;
    }

    const provider = cleanLower(options.provider || 'unselected');
    const requestedBillingPlan = normalizeVerifiedBadgeBillingPlan(options.billingPlan || options.accessType || 'monthly');
    const billingPlan = provider === 'oxapay' && requestedBillingPlan === 'monthly'
        ? 'one_time'
        : requestedBillingPlan;

    const billingMeta = buildVerifiedBadgeBillingMetadata(plan, billingPlan);
    const amount = getVerifiedBadgeBillingAmount(plan, billingPlan);
    const paymentMethod = cleanText(options.paymentMethod || getBadgePaymentMethodForProvider(provider));
    const status = cleanLower(options.status || 'draft') || 'draft';
    const recordId = getVerifiedBadgePaymentRecordId(viewer.id, plan.division);

    const payment = await paymentLedgerRepo.upsertPaymentRecord({
        id: recordId,
        sourceDivision: plan.division,
        sourceFeature: plan.sourceFeature,
        sourceRecordId: `${viewer.id}_${plan.division}`,

        payerUid: viewer.id,
        payerEmail: viewer.email,
        payerName: viewer.name,

        provider,
        providerOptions: ['stripe', 'oxapay', 'manual'],
        providerPaymentId: cleanText(options.providerPaymentId),
        providerCheckoutUrl: cleanText(options.providerCheckoutUrl),
        providerStatus: cleanText(options.providerStatus),

        status,
        paymentMethod,

        amount,
        currency: plan.currency,

        platformCommissionAmount: amount,
        operatorPayoutAmount: 0,

        metadata: {
            badgeDivision: plan.division,
            badgeCode: plan.code,
            badgeAsset: plan.asset,
            badgePublicName: billingPlan === 'lifetime' ? (plan.lifetimePublicName || plan.publicName) : plan.publicName,
            userId: viewer.id,
            userEmail: viewer.email,
            userName: viewer.name,
            ...billingMeta,
            ...(options.metadata && typeof options.metadata === 'object' ? options.metadata : {})
        }
    });

    const pendingBadge = buildPendingVerifiedBadgePayload(plan, payment);

    await userRef.set({
        verificationBadges: {
            [plan.division]: pendingBadge
        },
        updatedAt: new Date().toISOString()
    }, { merge: true });

    await syncVerifiedBadgeStatusToSupabase({
        userId: viewer.id,
        userData,
        viewer,
        division: plan.division,
        badge: pendingBadge
    });

    return {
        userRef,
        userData,
        payment,
        badge: pendingBadge,
        billingPlan,
        amount
    };
}


const REVENUECAT_VERIFIED_BADGE_CONFIG = Object.freeze({
    academy: {
        entitlementId: 'yha_access',
        products: {
            'com.younghustlersuniverse.yha.monthly': 'monthly',
            'com.younghustlersuniverse.yha.30day': 'one_time',
            'com.younghustlersuniverse.yha.lifetime': 'lifetime'
        }
    },
    federation: {
        entitlementId: 'yhf_access',
        products: {
            'com.younghustlersuniverse.yhf.monthly': 'monthly',
            'com.younghustlersuniverse.yhf.30day': 'one_time',
            'com.younghustlersuniverse.yhf.lifetime': 'lifetime'
        }
    }
});

function getRevenueCatVerifiedBadgeConfig(division = '') {
    const cleanDivision = normalizeVerifiedBadgeDivision(division);
    return cleanDivision
        ? REVENUECAT_VERIFIED_BADGE_CONFIG[cleanDivision] || null
        : null;
}

function getRevenueCatEntitlementExpiry(
    entitlement = {},
    subscription = {}
) {
    /*
     * RevenueCat may expose grace-period state on the
     * matching subscription object. Use the latest valid
     * entitlement/subscription expiry so access remains
     * active through an App Store billing grace period.
     */
    const candidates = [
        cleanText(entitlement.grace_period_expires_date || ''),
        cleanText(subscription.grace_period_expires_date || ''),
        cleanText(entitlement.expires_date || ''),
        cleanText(subscription.expires_date || '')
    ]
        .filter(Boolean)
        .map((value) => ({
            value,
            ms: Date.parse(value)
        }))
        .filter((item) => Number.isFinite(item.ms))
        .sort((a, b) => b.ms - a.ms);

    return candidates[0]?.value || '';
}

function isRevenueCatEntitlementActive(
    entitlement = {},
    revenueCatConfig = {},
    subscriber = {}
) {
    const productIdentifier =
        cleanText(entitlement.product_identifier || '');

    if (!productIdentifier) {
        return false;
    }

    const billingPlan =
        revenueCatConfig?.products?.[
            productIdentifier
        ] ||
        '';

    if (!billingPlan) {
        return false;
    }

    const subscription =
        subscriber?.subscriptions?.[
            productIdentifier
        ] &&
        typeof subscriber.subscriptions[
            productIdentifier
        ] === 'object'
            ? subscriber.subscriptions[
                productIdentifier
            ]
            : {};

    /*
     * A refunded subscription must not continue granting
     * access even if stale expiry information is present.
     * Cancellation alone does NOT deactivate access early;
     * the customer keeps access until expiry.
     */
    if (
        cleanText(
            subscription.refunded_at || ''
        )
    ) {
        return false;
    }

    const expiresAt =
        getRevenueCatEntitlementExpiry(
            entitlement,
            subscription
        );

    /*
     * Only the explicitly configured lifetime product
     * may remain active without an expiration date.
     */
    if (!expiresAt) {
        return billingPlan === 'lifetime';
    }

    const expiresMs =
        Date.parse(expiresAt);

    return (
        Number.isFinite(expiresMs) &&
        expiresMs > Date.now()
    );
}

function getRevenueCatPurchaseDetails(
    subscriber = {},
    productIdentifier = ''
) {
    const cleanProductIdentifier =
        cleanText(productIdentifier);

    const subscription =
        subscriber?.subscriptions?.[cleanProductIdentifier] &&
        typeof subscriber.subscriptions[cleanProductIdentifier] === 'object'
            ? subscriber.subscriptions[cleanProductIdentifier]
            : null;

    const nonSubscriptions =
        Array.isArray(
            subscriber?.non_subscriptions?.[cleanProductIdentifier]
        )
            ? subscriber.non_subscriptions[cleanProductIdentifier]
            : [];

    const latestNonSubscription =
        nonSubscriptions
            .slice()
            .sort((a, b) => {
                const aMs =
                    Date.parse(
                        cleanText(a?.purchase_date || '')
                    ) || 0;

                const bMs =
                    Date.parse(
                        cleanText(b?.purchase_date || '')
                    ) || 0;

                return bMs - aMs;
            })[0] ||
        null;

    const purchase =
        subscription ||
        latestNonSubscription ||
        {};

    return {
        providerPaymentId: cleanText(
            purchase.store_transaction_id ||
            purchase.id ||
            ''
        ),
        purchaseDate: cleanText(
            purchase.purchase_date ||
            purchase.original_purchase_date ||
            ''
        ),
        store: cleanLower(
            purchase.store ||
            ''
        ),
        isSandbox:
            purchase.is_sandbox === true,
        ownershipType: cleanText(
            purchase.ownership_type ||
            ''
        ),
        periodType: cleanText(
            purchase.period_type ||
            ''
        ),
        expiresAt: cleanText(
            purchase.expires_date ||
            ''
        ),
        gracePeriodExpiresAt: cleanText(
            purchase.grace_period_expires_date ||
            ''
        ),
        billingIssueDetectedAt: cleanText(
            purchase.billing_issues_detected_at ||
            ''
        ),
        unsubscribeDetectedAt: cleanText(
            purchase.unsubscribe_detected_at ||
            ''
        ),
        refundedAt: cleanText(
            purchase.refunded_at ||
            ''
        )
    };
}

async function fetchRevenueCatSubscriber(appUserId = '') {
    const cleanAppUserId =
        cleanText(appUserId);

    const secretKey =
        cleanText(
            process.env.REVENUECAT_SECRET_API_KEY
        );

    if (!secretKey) {
        const error =
            new Error(
                'RevenueCat backend verification is not configured.'
            );

        error.statusCode = 503;
        throw error;
    }

    if (!cleanAppUserId) {
        const error =
            new Error(
                'RevenueCat App User ID is required.'
            );

        error.statusCode = 400;
        throw error;
    }

    const response =
        await fetch(
            `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(cleanAppUserId)}`,
            {
                method: 'GET',
                headers: {
                    Authorization:
                        `Bearer ${secretKey}`,
                    Accept:
                        'application/json'
                }
            }
        );

    const data =
        await response
            .json()
            .catch(() => ({}));

    if (!response.ok) {
        const error =
            new Error(
                cleanText(
                    data?.message ||
                    'RevenueCat verification request failed.'
                )
            );

        error.statusCode = 502;
        throw error;
    }

    return data;
}

async function syncVerifiedBadgeRevenueCat(req, res) {
    try {
        const viewer =
            getViewer(req);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const plan =
            getVerifiedBadgePlan(
                req.params.division ||
                req.body?.division
            );

        if (!plan) {
            return res.status(400).json({
                success: false,
                message:
                    'Invalid badge division. Use academy or federation.'
            });
        }

        // Explicit Android requests are isolated from the existing Apple path.
        // The header selects a route, never authorizes a purchase or grant.
        if (isGooglePlayRequest(req)) {
            const sandbox = googlePlaySandboxService();
            if (!await sandbox.ready(viewer.id)) return res.status(503).json({success:false,code:'google_play_verification_not_ready',message:'Google Play billing is not ready'});
            const eligible = await readBadgeEligibility(viewer,plan);
            const badges = await verifiedBadgeSupabaseRepo.listVerifiedBadgesForUser(viewer.id);
            const result = await sandbox.sync({userId:viewer.id,division:plan.division,
                eligible,currentBadge:badges.find(row=>row.division===plan.division) || {}});
            return res.status(result.status).json(result.body);
        }

        const revenueCatConfig =
            getRevenueCatVerifiedBadgeConfig(
                plan.division
            );

        if (!revenueCatConfig) {
            return res.status(400).json({
                success: false,
                message:
                    'RevenueCat badge configuration is unavailable.'
            });
        }

        /*
         * SECURITY:
         * Never trust a client-supplied RevenueCat user ID.
         * The authenticated YHU user ID is the RevenueCat App User ID.
         */
        const revenueCatData =
            await fetchRevenueCatSubscriber(
                viewer.id
            );

        const subscriber =
            revenueCatData?.subscriber &&
            typeof revenueCatData.subscriber === 'object'
                ? revenueCatData.subscriber
                : {};

        let entitlement =
            subscriber?.entitlements?.[
                revenueCatConfig.entitlementId
            ] &&
            typeof subscriber.entitlements[
                revenueCatConfig.entitlementId
            ] === 'object'
                ? subscriber.entitlements[
                    revenueCatConfig.entitlementId
                ]
                : null;

        // The Play catalog is not enabled yet. Never classify Google receipts as
        // Apple or deactivate existing access from an unverified store response.
        const selectedSku = cleanText(entitlement?.product_identifier || '');
        const selectedSubscription = subscriber?.subscriptions?.[selectedSku];
        const selectedNonSubscriptions = subscriber?.non_subscriptions?.[selectedSku];
        const selectedApple = cleanLower(selectedSubscription?.store) === 'app_store' ||
            (Array.isArray(selectedNonSubscriptions) && selectedNonSubscriptions.some(r => cleanLower(r?.store) === 'app_store') &&
             !selectedNonSubscriptions.some(r => cleanLower(r?.store) === 'play_store'));
        if (hasGooglePlayBadgeReceipt(subscriber, plan.division) && (!selectedApple ||
            !isRevenueCatEntitlementActive(entitlement || {}, revenueCatConfig, subscriber))) {
            const verifiedPlay = getGooglePlayBadgeReceipt(subscriber, plan.division);
            return res.status(409).json({
                success: false, code: 'google_play_verification_not_ready',
                message: verifiedPlay ? 'Google Play receipt found; verification is not enabled. Do not purchase again'
                    : 'Google Play purchase needs verification. Do not purchase again'
            });
        }

        // RevenueCat non-renewing App Store purchases can have no expiry in
        // entitlements. Recover only the exact allowlisted 30-day receipt.
        const oneTimeSku = Object.keys(revenueCatConfig.products).find(
            sku => revenueCatConfig.products[sku] === 'one_time'
        );
        const oneTimeReceipt = getVerifiedOneTimeReceipt(subscriber, oneTimeSku, revenueCatConfig);
        if (oneTimeReceipt && (!entitlement ||
            (entitlement.product_identifier === oneTimeSku && !getRevenueCatEntitlementExpiry(
                entitlement, subscriber?.subscriptions?.[oneTimeSku] || {}
            )) ||
            (entitlement.product_identifier !== oneTimeSku &&
                !isRevenueCatEntitlementActive(entitlement, revenueCatConfig, subscriber)))) {
            entitlement = oneTimeReceipt;
        }

        if (entitlement?.product_identifier === oneTimeSku && !oneTimeReceipt &&
            !getRevenueCatEntitlementExpiry(entitlement, subscriber?.subscriptions?.[oneTimeSku] || {})) {
            return res.status(409).json({success: false, code: 'revenuecat_receipt_unverified',
                message: 'Existing App Store purchase needs verification. Restore purchases before buying again'});
        }

        if (
            !entitlement ||
            !isRevenueCatEntitlementActive(
                entitlement,
                revenueCatConfig,
                subscriber
            )
        ) {
            const userRef =
                firestore
                    .collection('users')
                    .doc(viewer.id);

            const userSnap =
                await userRef.get();

            if (!userSnap.exists) {
                return res.status(404).json({
                    success: false,
                    message: 'User account not found.'
                });
            }

            const userData =
                userSnap.data() || {};

            const badges =
                userData.verificationBadges &&
                typeof userData.verificationBadges === 'object'
                    ? userData.verificationBadges
                    : {};

            const currentBadge =
                badges[plan.division] &&
                typeof badges[plan.division] === 'object'
                    ? badges[plan.division]
                    : {};

            const currentProvider =
                cleanLower(
                    currentBadge.provider ||
                    currentBadge.paymentProvider ||
                    ''
                );

            let badge =
                currentBadge;

            /*
             * Do not deactivate Stripe/OxaPay/manual access merely
             * because there is no matching App Store entitlement.
             */
            if (
                currentProvider === 'apple' ||
                cleanLower(currentBadge.verifiedBy || '')
                    .startsWith('revenuecat')
            ) {
                const nowIso =
                    new Date().toISOString();

                const revenueCatExpiresAt =
                    entitlement
                        ? getRevenueCatEntitlementExpiry(
                            entitlement
                        )
                        : '';

                badge = {
                    ...currentBadge,
                    active: false,
                    status: 'inactive',
                    subscriptionStatus: 'inactive',
                    division: plan.division,
                    code: plan.code,
                    provider: 'apple',
                    providerStatus:
                        'revenuecat_entitlement_inactive',
                    expiresAt:
                        revenueCatExpiresAt ||
                        cleanText(
                            currentBadge.expiresAt ||
                            ''
                        ),
                    deactivatedAt: nowIso,
                    updatedAt: nowIso,
                    verifiedBy: 'revenuecat-v1'
                };

                await userRef.set({
                    verificationBadges: {
                        [plan.division]:
                            badge
                    },
                    updatedAt:
                        nowIso
                }, { merge: true });

                await syncVerifiedBadgeStatusToSupabase({
                    userId:
                        viewer.id,
                    userData,
                    viewer,
                    division:
                        plan.division,
                    badge
                });
            }

            return res.status(409).json({
                success: false,
                code: 'revenuecat_entitlement_inactive',
                message:
                    `${plan.code} App Store entitlement is not active.`,
                badge
            });
        }

        const productIdentifier =
            cleanText(
                entitlement.product_identifier
            );

        const billingPlan =
            revenueCatConfig.products[
                productIdentifier
            ];

        if (!billingPlan) {
            return res.status(409).json({
                success: false,
                code: 'revenuecat_product_unrecognized',
                message:
                    `RevenueCat returned an unrecognized ${plan.code} product.`
            });
        }

        const billingMeta =
            buildVerifiedBadgeBillingMetadata(
                plan,
                billingPlan
            );

        const amount =
            getVerifiedBadgeBillingAmount(
                plan,
                billingPlan
            );

        const purchase =
            getRevenueCatPurchaseDetails(
                entitlement === oneTimeReceipt
                    ? { non_subscriptions: { [productIdentifier]: [oneTimeReceipt] } }
                    : subscriber,
                productIdentifier
            );

        const entitlementExpiresAt =
            billingPlan === 'lifetime'
                ? ''
                : (
                    getRevenueCatEntitlementExpiry(
                        entitlement,
                        subscriber?.subscriptions?.[
                            productIdentifier
                        ] || {}
                    )
                );

        const nowIso =
            new Date().toISOString();

        const userRef =
            firestore
                .collection('users')
                .doc(viewer.id);

        const userSnap =
            await userRef.get();

        if (!userSnap.exists) {
            return res.status(404).json({
                success: false,
                message: 'User account not found.'
            });
        }

        const userData =
            userSnap.data() || {};

        const mergedBadges = await loadVerifiedBadgeStatusesSupabaseMerged(viewer, userData);
        const currentBadge = mergedBadges[plan.division] || {};
        if (isVerifiedBadgeActiveState(currentBadge) && cleanLower(currentBadge.provider) !== 'apple') {
            return res.json({ success: true, badge: currentBadge, alreadyActive: true });
        }
        const eligible = await readBadgeEligibility(viewer, plan);
        const activate = eligible || (isVerifiedBadgeActiveState(currentBadge) &&
            currentBadge.providerPaymentId === purchase.providerPaymentId);
        if (purchase.store !== 'app_store' || !purchase.providerPaymentId || purchase.refundedAt ||
            (billingPlan !== 'lifetime' && !entitlementExpiresAt)) {
            return res.status(409).json({success: false, code: 'revenuecat_receipt_unverified',
                message: 'App Store receipt could not be verified. Do not repurchase; restore purchases'});
        }

        const recordId =
            getVerifiedBadgePaymentRecordId(
                viewer.id,
                plan.division
            );

        const payment =
            await paymentLedgerRepo
                .upsertPaymentRecord({
                    id: recordId,
                    sourceDivision:
                        plan.division,
                    sourceFeature:
                        plan.sourceFeature,
                    sourceRecordId:
                        `${viewer.id}_${plan.division}`,

                    payerUid:
                        viewer.id,
                    payerEmail:
                        viewer.email,
                    payerName:
                        viewer.name,

                    provider:
                        'apple',
                    providerOptions: [
                        'apple',
                        'stripe',
                        'oxapay',
                        'manual'
                    ],
                    providerPaymentId:
                        purchase.providerPaymentId,
                    providerCheckoutUrl:
                        '',
                    providerStatus:
                        activate ? 'revenuecat_entitlement_active' : 'revenuecat_entitlement_active_pending_membership',

                    status:
                        'paid',
                    paymentMethod:
                        'apple_iap',

                    amount,
                    currency:
                        plan.currency,

                    platformCommissionAmount:
                        amount,
                    operatorPayoutAmount:
                        0,

                    metadata: {
                        badgeDivision:
                            plan.division,
                        badgeCode:
                            plan.code,
                        badgeAsset:
                            plan.asset,
                        badgePublicName:
                            billingPlan === 'lifetime'
                                ? (
                                    plan.lifetimePublicName ||
                                    plan.publicName
                                )
                                : plan.publicName,

                        userId:
                            viewer.id,
                        userEmail:
                            viewer.email,
                        userName:
                            viewer.name,

                        provider:
                            'apple',
                        revenueCatAppUserId:
                            viewer.id,
                        revenueCatEntitlementId:
                            revenueCatConfig.entitlementId,
                        revenueCatProductIdentifier:
                            productIdentifier,
                        revenueCatPurchaseDate:
                            cleanText(
                                entitlement.purchase_date ||
                                purchase.purchaseDate
                            ),
                        revenueCatExpiresAt:
                            entitlementExpiresAt,
                        revenueCatStore:
                            purchase.store,
                        revenueCatIsSandbox:
                            purchase.isSandbox,
                        revenueCatOwnershipType:
                            purchase.ownershipType,
                        revenueCatPeriodType:
                            purchase.periodType,
                        revenueCatGracePeriodExpiresAt:
                            purchase.gracePeriodExpiresAt,
                        revenueCatBillingIssueDetectedAt:
                            purchase.billingIssueDetectedAt,
                        revenueCatUnsubscribeDetectedAt:
                            purchase.unsubscribeDetectedAt,
                        revenueCatRefundedAt:
                            purchase.refundedAt,

                        ...billingMeta
                    }
                });

        const badge = {
            active: activate,
            status: activate ? 'active' : 'pending_membership_approval',
            code: plan.code,
            division: plan.division,

            amountMonthly:
                toNumber(
                    plan.amountMonthly,
                    0
                ),
            amount,
            currency:
                cleanText(
                    plan.currency ||
                    'USD'
                ).toUpperCase() ||
                'USD',

            interval:
                getVerifiedBadgeBillingInterval(
                    billingPlan
                ),
            billingPlan,
            billingLabel:
                getVerifiedBadgeBillingLabel(
                    billingPlan
                ),
            lifetimeAccess:
                billingPlan === 'lifetime',

            asset:
                cleanText(plan.asset),

            paymentLedgerId:
                payment.id,
            paymentStatus:
                'paid',

            provider:
                'apple',
            providerStatus:
                activate ? 'revenuecat_entitlement_active' : 'revenuecat_entitlement_active_pending_membership',
            paymentMethod:
                'apple_iap',
            providerPaymentId:
                purchase.providerPaymentId,
            providerSubscriptionId:
                billingPlan === 'monthly'
                    ? purchase.providerPaymentId
                    : '',

            subscriptionStatus:
                billingPlan === 'monthly'
                    ? (activate ? 'active' : 'pending_membership_approval')
                    : '',

            activatedAt:
                cleanText(
                    entitlement.purchase_date ||
                    purchase.purchaseDate ||
                    nowIso
                ),
            approvedAt:
                nowIso,
            expiresAt:
                entitlementExpiresAt,

            verifiedBy:
                'revenuecat-v1',
            updatedAt:
                nowIso,

            ...(plan.division === 'academy'
                ? {
                    unlocksLearnFrom: activate,
                    learnFromAccess: activate,
                    learnFromAccessCopy:
                        'Access to Learn From Big Figures and the Greatest Philosophers is unlocked inside the Academy AI Coach.'
                }
                : {})
        };

        await userRef.set({
            verificationBadges: {
                [plan.division]:
                    badge
            },
            updatedAt:
                nowIso
        }, { merge: true });

        await syncVerifiedBadgeStatusToSupabase({
            userId:
                viewer.id,
            userData,
            viewer,
            division:
                plan.division,
            badge
        });

        return res.json({
            success: true,
            provider: 'apple',
            providerLabel: 'Apple App Store',
            verifiedBy: 'revenuecat',
            division:
                plan.division,
            entitlementId:
                revenueCatConfig.entitlementId,
            productIdentifier,
            billingPlan,
            billingLabel:
                getVerifiedBadgeBillingLabel(
                    billingPlan
                ),
            expiresAt:
                entitlementExpiresAt,
            badge,
            pendingMembershipApproval: !activate,
            message: activate ? '' : 'Purchase verified; approved division access is required. Do not purchase again',
            paymentLedgerId:
                payment.id
        });
    } catch (error) {
        console.error(
            'RevenueCat verified badge sync error:',
            error?.message || error
        );

        return res
            .status(
                error.statusCode ||
                500
            )
            .json({
                success: false,
                message:
                    error?.message ||
                    'Failed to verify App Store purchase.'
            });
    }
}

async function getVerifiedBadgeStripeCheckoutStatus(req, res) {
    res.set('Cache-Control', 'private, no-store');
    try {
        const viewer = getViewer(req);
        const plan = getVerifiedBadgePlan(req.params.division);
        const paymentId = typeof req.query.payment === 'string' ? req.query.payment : '';
        if (!viewer.id) return res.sendStatus(401);
        if (!plan || !/^[a-zA-Z0-9_-]{1,180}$/.test(paymentId)) return res.sendStatus(400);

        const payment = await paymentLedgerRepo.getPaymentRecordById(paymentId);
        if (!payment || payment.id !== paymentId || payment.payerUid !== viewer.id ||
            payment.sourceDivision !== plan.division || payment.sourceFeature !== 'verified_badge' ||
            payment.provider !== 'stripe') {
            return res.sendStatus(404);
        }

        const sessionId = [payment.providerPaymentId, payment.metadata?.stripeCheckoutSessionId]
            .find(value => typeof value === 'string' && /^cs_(?:live|test)_[a-zA-Z0-9]{8,160}$/.test(value));
        if (!sessionId) return res.status(409).json({ success: false, message: 'No Stripe Checkout session is linked to this payment.' });

        const session = await getBadgeStripeClient().checkout.sessions.retrieve(sessionId);
        if (session.id !== sessionId || session.client_reference_id !== paymentId ||
            session.metadata?.kind !== 'verified_badge' || session.metadata.paymentLedgerId !== paymentId ||
            session.metadata.userId !== viewer.id || session.metadata.badgeDivision !== plan.division) {
            return res.sendStatus(404);
        }
        const state = ['open', 'complete', 'expired'].includes(session.status) ? session.status : 'unknown';
        const paid = state === 'complete' && session.payment_status === 'paid';
        return res.json({ success: true, state, paid });
    } catch (error) {
        // Do not expose Stripe references, customer data or upstream errors.
        return res.status(503).json({ success: false, message: 'Stripe checkout status could not be verified right now.' });
    }
}

async function createVerifiedBadgeStripeCheckoutSession(req, res) {
    try {
        const viewer = getViewer(req);
        const plan = getVerifiedBadgePlan(req.params.division || req.body?.division);

        if (!plan) {
            return res.status(400).json({
                success: false,
                message: 'Invalid badge division. Use academy or federation.'
            });
        }

        const returnOrigin = resolveStripeCheckoutOrigin(process.env, req);
        const returnPath = req.body?.returnTo || req.body?.returnPath;
        const stripe = getBadgeStripeClient();
        const billingPlan = normalizeVerifiedBadgeBillingPlan(req.body?.billingPlan || 'monthly');
        const billingMeta = buildVerifiedBadgeBillingMetadata(plan, billingPlan);
        const amount = getVerifiedBadgeBillingAmount(plan, billingPlan);
        const isMonthly = billingPlan === 'monthly';

        // Validate the owner-approved server Price before creating pending ledger state.
        // The flag is off by default; 30-day Stripe checkout keeps its existing price_data.
        const fixedCheckout = await resolveFixedStripeBadgeCheckout({
            stripe, env: process.env, division: plan.division, billingPlan,
            unitAmount: Math.round(Number(amount || 0) * 100), currency: plan.currency
        });
        // Existing ledger rows merge metadata. Clear only our new markers when
        // a fresh legacy/dynamic attempt replaces an abandoned fixed-price attempt.
        const fixedLedgerMetadata = fixedCheckout?.metadata || {
            stripeBadgeCatalogVersion: null, stripeBadgePriceId: null, stripeBadgePriceMode: null
        };

        const initial = await createOrRefreshVerifiedBadgePayment(viewer, plan, {
            provider: 'stripe',
            paymentMethod: 'card_bank_wallet',
            billingPlan,
            status: 'checkout_started',
            providerStatus: 'checkout_starting',
            metadata: fixedLedgerMetadata
        });

        const successUrl = buildStripeCheckoutReturnUrl(returnOrigin, returnPath, {
            badge_checkout: 'stripe-success',
            division: plan.division,
            billingPlan,
            payment: initial.payment.id,
            session_id: '{CHECKOUT_SESSION_ID}'
        });

        const cancelUrl = buildStripeCheckoutReturnUrl(returnOrigin, returnPath, {
            badge_checkout: 'stripe-cancelled',
            division: plan.division,
            billingPlan,
            payment: initial.payment.id
        });

        const priceData = {
            currency: plan.currency.toLowerCase(),
            unit_amount: Math.round(Number(amount || 0) * 100),
            product_data: {
                name: billingPlan === 'lifetime' ? (plan.lifetimePublicName || `${plan.publicName} Lifetime`) : plan.publicName,
                description: billingPlan === 'monthly'
                    ? `${plan.code} monthly recurring verification badge for YH Universe`
                    : billingPlan === 'lifetime'
                        ? `${plan.code} lifetime verification badge for YH Universe`
                        : `${plan.code} 30-day verification badge for YH Universe`
            }
        };

        if (isMonthly) {
            priceData.recurring = {
                interval: 'month'
            };
        }

        const sessionPayload = {
            mode: isMonthly ? 'subscription' : 'payment',
            client_reference_id: initial.payment.id,
            customer_email: viewer.email || undefined,
            success_url: successUrl,
            cancel_url: cancelUrl,
            line_items: [
                fixedCheckout ? fixedCheckout.lineItem : {
                    quantity: 1,
                    price_data: priceData
                }
            ],
            metadata: {
                kind: 'verified_badge',
                paymentLedgerId: initial.payment.id,
                badgeDivision: plan.division,
                badgeCode: plan.code,
                billingPlan,
                ...billingMeta,
                ...fixedCheckout?.metadata,
                userId: viewer.id,
                userEmail: viewer.email
            }
        };

        if (isMonthly) {
            sessionPayload.subscription_data = {
                metadata: {
                    kind: 'verified_badge',
                    paymentLedgerId: initial.payment.id,
                    badgeDivision: plan.division,
                    badgeCode: plan.code,
                    billingPlan,
                    ...billingMeta,
                    ...fixedCheckout?.metadata,
                    userId: viewer.id,
                    userEmail: viewer.email
                }
            };
        }

        const session = await stripe.checkout.sessions.create(sessionPayload);

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            id: initial.payment.id,
            sourceDivision: plan.division,
            sourceFeature: plan.sourceFeature,
            sourceRecordId: `${viewer.id}_${plan.division}`,

            payerUid: viewer.id,
            payerEmail: viewer.email,
            payerName: viewer.name,

            provider: 'stripe',
            providerOptions: ['stripe', 'oxapay', 'manual'],
            providerPaymentId: cleanText(session.id),
            providerCheckoutUrl: cleanText(session.url),
            providerStatus: 'checkout_session_created',

            status: 'checkout_started',
            paymentMethod: isMonthly ? 'stripe_monthly_subscription' : 'stripe_one_time',

            amount,
            currency: plan.currency,

            platformCommissionAmount: amount,
            operatorPayoutAmount: 0,

            metadata: {
                badgeDivision: plan.division,
                badgeCode: plan.code,
                badgeAsset: plan.asset,
                badgePublicName: billingPlan === 'lifetime' ? (plan.lifetimePublicName || plan.publicName) : plan.publicName,
                userId: viewer.id,
                userEmail: viewer.email,
                userName: viewer.name,
                stripeCheckoutSessionId: cleanText(session.id),
                ...billingMeta,
                ...fixedLedgerMetadata
            }
        });

        const pendingBadge = { ...buildPendingVerifiedBadgePayload(plan, payment), providerPaymentId: cleanText(session.id) };

        await initial.userRef.set({
            verificationBadges: {
                [plan.division]: pendingBadge
            },
            updatedAt: new Date().toISOString()
        }, { merge: true });

        await syncVerifiedBadgeStatusToSupabase({
            userId: viewer.id,
            userData: initial.userData,
            viewer,
            division: plan.division,
            badge: pendingBadge
        });

        return res.json({
            success: true,
            provider: 'stripe',
            providerLabel: 'Stripe',
            division: plan.division,
            billingPlan,
            billingLabel: getVerifiedBadgeBillingLabel(billingPlan),
            badge: pendingBadge,
            payment,
            paymentLedgerId: payment.id,
            checkoutSessionId: session.id,
            url: session.url
        });
    } catch (error) {
        console.error('verified badge stripe checkout error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to start Stripe Checkout for verified badge.'
        });
    }
}

async function createVerifiedBadgeOxaPayInvoice(req, res) {
    try {
        const viewer = getViewer(req);
        const plan = getVerifiedBadgePlan(req.params.division || req.body?.division);

        if (!plan) {
            return res.status(400).json({
                success: false,
                message: 'Invalid badge division. Use academy or federation.'
            });
        }

        const requestedBillingPlan = normalizeVerifiedBadgeBillingPlan(req.body?.billingPlan || 'one_time', 'one_time');
        const billingPlan = requestedBillingPlan === 'monthly' ? 'one_time' : requestedBillingPlan;
        const billingMeta = buildVerifiedBadgeBillingMetadata(plan, billingPlan);
        const amount = getVerifiedBadgeBillingAmount(plan, billingPlan);

        const initial = await createOrRefreshVerifiedBadgePayment(viewer, plan, {
            provider: 'oxapay',
            paymentMethod: 'crypto',
            billingPlan,
            status: 'checkout_started',
            providerStatus: 'invoice_starting'
        });

        const baseUrl = resolveBadgePublicBaseUrl(req);
        const orderId = buildVerifiedBadgeOrderId(initial.payment.id, plan.division);

        const invoicePayload = {
            amount: Number(Number(amount || 0).toFixed(2)),
            currency: plan.currency,
            lifetime: Math.max(15, Math.min(2880, Number(process.env.OXAPAY_INVOICE_LIFETIME_MINUTES || 60))),
            fee_paid_by_payer: Number(process.env.OXAPAY_FEE_PAID_BY_PAYER || 1),
            mixed_payment: true,
            callback_url: `${baseUrl}/api/oxapay/webhook`,
            return_url: buildBadgeReturnUrl(req, {
                badge_checkout: 'oxapay-success',
                division: plan.division,
                billingPlan,
                payment: initial.payment.id
            }),
            email: viewer.email || undefined,
            order_id: orderId,
            thanks_message: 'Payment received. Return to YH Universe to see your badge status.',
            description: `${plan.publicName}: ${plan.code} — ${getVerifiedBadgeBillingLabel(billingPlan)}`,
            sandbox: isOxaPaySandboxEnabled()
        };

        const invoiceResult = await callOxaPayInvoiceApi(invoicePayload);
        const invoice = invoiceResult.data || {};

        const trackId = cleanText(invoice.track_id);
        const paymentUrl = cleanText(invoice.payment_url);

        if (!trackId || !paymentUrl) {
            return res.status(502).json({
                success: false,
                message: 'OxaPay did not return a valid invoice link.'
            });
        }

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            id: initial.payment.id,
            sourceDivision: plan.division,
            sourceFeature: plan.sourceFeature,
            sourceRecordId: `${viewer.id}_${plan.division}`,

            payerUid: viewer.id,
            payerEmail: viewer.email,
            payerName: viewer.name,

            provider: 'oxapay',
            providerOptions: ['stripe', 'oxapay', 'manual'],
            providerPaymentId: trackId,
            providerCheckoutUrl: paymentUrl,
            providerStatus: 'invoice_created',

            status: 'checkout_started',
            paymentMethod: 'crypto',

            amount,
            currency: plan.currency,

            platformCommissionAmount: amount,
            operatorPayoutAmount: 0,

            metadata: {
                badgeDivision: plan.division,
                badgeCode: plan.code,
                badgeAsset: plan.asset,
                badgePublicName: billingPlan === 'lifetime' ? (plan.lifetimePublicName || plan.publicName) : plan.publicName,
                userId: viewer.id,
                userEmail: viewer.email,
                userName: viewer.name,
                oxapayTrackId: trackId,
                oxapayOrderId: orderId,
                oxapayInvoicePayload: invoicePayload,
                ...billingMeta
            }
        });

        const pendingBadge = buildPendingVerifiedBadgePayload(plan, payment);

        await initial.userRef.set({
            verificationBadges: {
                [plan.division]: pendingBadge
            },
            updatedAt: new Date().toISOString()
        }, { merge: true });

        await syncVerifiedBadgeStatusToSupabase({
            userId: viewer.id,
            userData: initial.userData,
            viewer,
            division: plan.division,
            badge: pendingBadge
        });

        return res.json({
            success: true,
            provider: 'oxapay',
            providerLabel: 'OxaPay',
            division: plan.division,
            billingPlan,
            billingLabel: getVerifiedBadgeBillingLabel(billingPlan),
            badge: pendingBadge,
            payment,
            paymentLedgerId: payment.id,
            oxapayTrackId: trackId,
            url: paymentUrl
        });
    } catch (error) {
        console.error('verified badge oxapay invoice error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to start OxaPay invoice for verified badge.'
        });
    }
}

async function createVerifiedBadgePaymentLedger(req, res) {
    try {
        const viewer = getViewer(req);
        const plan = getVerifiedBadgePlan(req.params.division || req.body?.division);

        if (!plan) {
            return res.status(400).json({
                success: false,
                message: 'Invalid badge division. Use academy or federation.'
            });
        }

        const billingPlan = normalizeVerifiedBadgeBillingPlan(req.body?.billingPlan || 'monthly');
        const result = await createOrRefreshVerifiedBadgePayment(viewer, plan, {
            provider: cleanLower(req.body?.provider || 'manual'),
            paymentMethod: cleanLower(req.body?.paymentMethod || 'manual'),
            billingPlan,
            status: 'draft',
            providerStatus: 'manual_payment_requested'
        });

        return res.status(201).json({
            success: true,
            message: `${plan.code} badge ${getVerifiedBadgeBillingLabel(billingPlan)} payment request created.`,
            division: plan.division,
            billingPlan,
            billingLabel: getVerifiedBadgeBillingLabel(billingPlan),
            badge: result.badge,
            payment: result.payment
        });
    } catch (error) {
        console.error('create verified badge payment ledger error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to create verified badge payment ledger.',
            ...(error.payload && typeof error.payload === 'object' ? error.payload : {})
        });
    }
}

async function unsubscribeVerifiedBadge(req, res) {
    return unsubscribePaymentPlan(req, res);
}

function isVerifiedBadgeActiveState(badge = {}) {
    return isEntitlementActive(badge);
}

function findVerifiedBadgePaymentForPlan(payments = [], plan = {}, badge = {}, viewer = {}) {
    const cleanDivision = cleanLower(plan.division);
    const cleanLedgerId = cleanText(badge.paymentLedgerId);

    const verifiedBadgePayments = Array.isArray(payments)
        ? payments.filter((payment) => {
            const metadata = payment?.metadata && typeof payment.metadata === 'object'
                ? payment.metadata
                : {};

            const sourceFeature = cleanLower(payment.sourceFeature || metadata.sourceFeature || '');
            const sourceDivision = cleanLower(payment.sourceDivision || metadata.badgeDivision || '');
            const metadataDivision = cleanLower(metadata.badgeDivision || '');
            const sourceRecordId = cleanText(payment.sourceRecordId || '');

            return (
                sourceFeature === 'verified_badge' &&
                (
                    sourceDivision === cleanDivision ||
                    metadataDivision === cleanDivision ||
                    sourceRecordId === `${viewer.id}_${cleanDivision}`
                )
            );
        })
        : [];

    if (cleanLedgerId) {
        const exact = verifiedBadgePayments.find((payment) => cleanText(payment.id) === cleanLedgerId);
        if (exact) return exact;
    }

    return verifiedBadgePayments[0] || null;
}

function buildPaymentPlanSubscriptionItem({ plan = {}, badge = {}, payment = null, viewer = {}, eligible = false } = {}) {
    const active = isVerifiedBadgeActiveState(badge);
    const status = isVerifiedBadgeExpired(badge) ? 'expired' : active ? 'active' : cleanLower(badge.status || 'not_active');
    const amountMonthly = toNumber(badge.amountMonthly || payment?.amount || plan.amountMonthly, plan.amountMonthly);
    const currency = cleanText(badge.currency || payment?.currency || plan.currency || 'USD').toUpperCase() || 'USD';

    return {
        key: 'verified_badge',
        product: 'verified_badge',
        sourceFeature: plan.sourceFeature || 'verified_badge',
        division: plan.division,
        code: plan.code,
        name: plan.publicName,
        active,
        status,
        canAvailBadge: eligible && status !== 'pending_membership_approval',
        eligibilityMessage: eligible ? '' : badgeEligibilityMessage(plan.division),
        amountMonthly,
        currency,
        interval: cleanText(badge.interval || plan.interval || 'month'),
        asset: cleanText(badge.asset || plan.asset),
        provider: cleanText(badge.provider || payment?.provider || ''),
        providerPaymentId: cleanText(badge.providerPaymentId || payment?.providerPaymentId || ''),
        providerSubscriptionId: cleanText(
            badge.providerSubscriptionId ||
            badge.stripeSubscriptionId ||
            payment?.providerSubscriptionId ||
            payment?.metadata?.providerSubscriptionId ||
            ''
        ),
        paymentLedgerId: cleanText(badge.paymentLedgerId || payment?.id || ''),
        paymentStatus: cleanLower(badge.paymentStatus || payment?.status || ''),
        activatedAt: cleanText(badge.activatedAt || badge.approvedAt || ''),
        expiresAt: cleanText(badge.expiresAt || ''),
        cancelledAt: cleanText(badge.cancelledAt || ''),
        cancelAtPeriodEnd: badge.cancelAtPeriodEnd === true,
        renewalEndsAt: cleanText(badge.renewalEndsAt),
        canStopRenewal: badge.provider === 'stripe' && badge.billingPlan === 'monthly',
        unsubscribeEndpoint: `/api/payments/subscriptions/${encodeURIComponent(plan.division)}/unsubscribe`,
        checkoutEndpoint: `/api/payments/badges/${encodeURIComponent(plan.division)}/checkout-session`,
        checkoutMethod: 'POST',
        checkoutPayload: {
            billingPlan: 'monthly'
        },
        subscribeCta: active ? '' : `Subscribe ${plan.code}`,
        explanation: {
            title: plan.division === 'academy'
                ? 'Academy YHA Badge Subscription'
                : 'Federation YHF Badge Subscription',
            copy: plan.division === 'academy'
                ? 'The YHA Badge verifies your Academy profile and includes Learn From access inside the Academy AI Coach.'
                : 'The YHF Badge verifies your Federation profile and supports your high-trust strategic identity inside YH Universe.',
            benefits: plan.division === 'academy'
                ? [
                    'Active YHA verification badge',
                    'Learn From access inside Academy AI Coach',
                    'Stronger Academy profile trust signal'
                ]
                : [
                    'Active YHF verification badge',
                    'Stronger Federation trust signal',
                    'Premium strategic identity inside Federation'
                ],
            billingNote: `${plan.code} is billed monthly unless another billing option is selected later.`,
            cancellationNote: 'This stops the next Stripe renewal. Your badge and included access stay active until the date shown in Active until.'
        },
        ...(plan.division === 'academy' ? {
            unlocksLearnFrom: active,
            learnFromAccessIncluded: active,
            includedBenefits: active
                ? ['Academy Learn From Access inside the Academy AI Coach']
                : [],
            learnFromAccessCopy: 'Active YHA Badge subscription unlocks Learn From inside the Academy AI Coach.'
        } : {}),
        plan: {
            product: 'verified_badge',
            sourceFeature: plan.sourceFeature || 'verified_badge',
            division: plan.division,
            code: plan.code,
            publicName: plan.publicName,
            amountMonthly: plan.amountMonthly,
            currency: plan.currency,
            interval: plan.interval,
            asset: plan.asset,
            unsubscribeEndpoint: `/api/payments/subscriptions/${encodeURIComponent(plan.division)}/unsubscribe`,
            checkoutEndpoint: `/api/payments/badges/${encodeURIComponent(plan.division)}/checkout-session`,
            checkoutPayload: {
                billingPlan: 'monthly'
            },
            subscribeCta: active ? '' : `Subscribe ${plan.code}`
        },
        badge,
        payment,
        owner: {
            id: viewer.id,
            email: viewer.email,
            name: viewer.name
        }
    };
}

function findAcademyLearnFromPayment(payments = [], access = {}, viewer = {}) {
    const cleanLedgerId = cleanText(access.paymentLedgerId);

    const learnFromPayments = Array.isArray(payments)
        ? payments.filter((payment) => {
            const metadata = payment?.metadata && typeof payment.metadata === 'object'
                ? payment.metadata
                : {};

            return cleanLower(payment.sourceFeature || metadata.sourceFeature || metadata.product || metadata.kind || '') === 'academy_learn_from_access';
        })
        : [];

    if (cleanLedgerId) {
        const exact = learnFromPayments.find((payment) => cleanText(payment.id) === cleanLedgerId);
        if (exact) return exact;
    }

    const monthlyRecordId = getAcademyLearnFromPaymentRecordId(viewer.id, 'monthly');
    const oneTimeRecordId = getAcademyLearnFromPaymentRecordId(viewer.id, 'one_time');

    return learnFromPayments.find((payment) => {
        const id = cleanText(payment.id);
        return id === monthlyRecordId || id === oneTimeRecordId;
    }) || learnFromPayments[0] || null;
}

function buildAcademyLearnFromSubscriptionItem({ access = {}, payment = null, viewer = {} } = {}) {
    const normalizedAccess = normalizeAcademyLearnFromAccess(access);
    const accessType = normalizeLearnFromAccessType(normalizedAccess.accessType || payment?.metadata?.accessType || '');
    const monthly = accessType === 'monthly';
    const amount = monthly
        ? ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount
        : ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount;

    return {
        key: 'academy_learn_from_access',
        product: 'academy_learn_from_access',
        sourceFeature: 'academy_learn_from_access',
        division: 'academy',
        code: monthly ? 'Learn From Monthly' : 'Learn From',
        name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
        active: normalizedAccess.active === true,
        status: normalizedAccess.status || 'not_active',
        amountMonthly: amount,
        currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
        interval: monthly ? 'month' : 'one_time',
        provider: cleanText(normalizedAccess.provider || payment?.provider || ''),
        providerPaymentId: cleanText(normalizedAccess.providerPaymentId || payment?.providerPaymentId || ''),
        providerSubscriptionId: cleanText(
            normalizedAccess.providerSubscriptionId ||
            payment?.metadata?.providerSubscriptionId ||
            payment?.metadata?.stripeSubscriptionId ||
            ''
        ),
        paymentLedgerId: cleanText(normalizedAccess.paymentLedgerId || payment?.id || ''),
        paymentStatus: cleanLower(normalizedAccess.paymentStatus || payment?.status || ''),
        activatedAt: cleanText(normalizedAccess.activatedAt || ''),
        expiresAt: cleanText(normalizedAccess.expiresAt || ''),
        cancelledAt: cleanText(access.cancelledAt || access.unsubscribedAt || ''),
        unsubscribeEndpoint: '/api/payments/academy/learn-from-access/unsubscribe',
        checkoutEndpoint: '/api/payments/academy/learn-from-access/stripe-checkout-session',
        checkoutMethod: 'POST',
        checkoutPayload: {},
        subscribeCta: 'Subscribe Learn From',
        explanation: {
            title: 'Academy Learn From Access',
            copy: 'Learn From unlocks mentor and personality modes inside the Academy AI Coach. If you have an active YHA Badge, this access is already included.',
            benefits: [
                'Learn From mentor modes inside Academy AI Coach',
                'Access to special guidance/personality modes',
                'Better learning and execution support inside Academy'
            ],
            billingNote: 'Learn From can be managed as its own access, but the preferred Academy subscription is YHA because YHA includes Learn From.',
            cancellationNote: 'You can unsubscribe from Dashboard Settings. Learn From access will be deactivated after cancellation unless you still have active YHA.'
        },
        plan: {
            product: 'academy_learn_from_access',
            sourceFeature: 'academy_learn_from_access',
            division: 'academy',
            code: monthly ? 'Learn From Monthly' : 'Learn From',
            publicName: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
            amountMonthly: amount,
            currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
            interval: monthly ? 'month' : 'one_time',
            unsubscribeEndpoint: '/api/payments/academy/learn-from-access/unsubscribe',
            checkoutEndpoint: '/api/payments/academy/learn-from-access/stripe-checkout-session',
            checkoutPayload: {},
            subscribeCta: 'Subscribe Learn From'
        },
        access: normalizedAccess,
        payment,
        owner: {
            id: viewer.id,
            email: viewer.email,
            name: viewer.name
        }
    };
}

async function buildMySubscriptionsSnapshot(viewer = {}) {
    if (!viewer.id) {
        const error = new Error('Unauthorized.');
        error.statusCode = 401;
        throw error;
    }

    // Staging billing-only path: never read Firebase or production payment data.
    const member = await yhuUsersSupabaseRepo.getByUid(viewer.id);
    if(!member || member.auth_uid!==viewer.id || member.user_id!==viewer.id || member.raw_data?.billingQaOnly!==true)
        throw Object.assign(Error('Dedicated QA account not found'),{statusCode:403});
    const userData={};
    const existing=await verifiedBadgeSupabaseRepo.listVerifiedBadgesForUser(viewer.id);
    const payments=await paymentLedgerRepo.listPaymentsForUser(viewer.id,120);
    if(existing.length || payments.length)throw Object.assign(Error('Non-QA payment history detected; no charge started'),{statusCode:409});
    const badges={};
    const sandbox=googlePlaySandboxService();
    if(await sandbox.ready(viewer.id)){
        for(const division of ['academy','federation']){
            const result=await sandbox.sync({userId:viewer.id,division,eligible:hasApprovedBadgeDivision(member,division),claim:false});
            if(result.status===200 && result.body.qaOnly===true)badges[division]=result.body.badge;
            else if(result.status!==409||result.body.code!=='revenuecat_entitlement_inactive') {
                // With no receipt, only the absence response is a valid inactive state.
                // A claim may be pending after store purchase; eligibility/sync handles it.
                if(result.body.code!=='google_play_receipt_ownership_unverified')
                    throw Object.assign(Error('Sandbox verification unavailable; do not purchase again'),{statusCode:503});
            }
        }
    }
    const badgePlans = Object.values(VERIFIED_BADGE_PLANS).map((plan) => {
        const badge = badges[plan.division] && typeof badges[plan.division] === 'object'
            ? badges[plan.division]
            : {};

        const payment = findVerifiedBadgePaymentForPlan(payments, plan, badge, viewer);

        return buildPaymentPlanSubscriptionItem({
            plan,
            badge,
            payment,
            viewer,
            eligible: hasApprovedBadgeDivision(member, plan.division)
        });
    });

    const learnFromAccess = userData.academyLearnFromAccess && typeof userData.academyLearnFromAccess === 'object'
        ? userData.academyLearnFromAccess
        : {};

    const learnFromItem = buildAcademyLearnFromSubscriptionItem({
        access: learnFromAccess,
        payment: findAcademyLearnFromPayment(payments, learnFromAccess, viewer),
        viewer
    });

    const academyBadgeItem = badgePlans.find((item) => item.division === 'academy');
    const yhaIncludesLearnFrom = academyBadgeItem?.active === true;

    const learnFromDisplayItem = yhaIncludesLearnFrom
        ? {
            ...learnFromItem,
            active: true,
            status: 'included_with_yha',
            code: 'Included with YHA',
            name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
            amountMonthly: 0,
            interval: 'included',
            provider: 'YHA Badge',
            paymentStatus: 'included',
            activatedAt: academyBadgeItem.activatedAt || learnFromItem.activatedAt || '',
            expiresAt: academyBadgeItem.expiresAt || learnFromItem.expiresAt || '',
            unsubscribeEndpoint: '',
            checkoutEndpoint: '',
            subscribeCta: '',
            includedWith: 'YHA Badge',
            includedBySubscription: 'verified_badge',
            includedByDivision: 'academy',
            includedCopy: 'This access is included because your YHA Badge subscription is active.',
            explanation: {
                title: 'Academy Learn From Access',
                copy: 'Learn From is already included because your YHA Badge subscription is active.',
                benefits: [
                    'Learn From access inside Academy AI Coach',
                    'Managed through your active YHA Badge subscription'
                ],
                billingNote: 'No separate Learn From checkout is needed while YHA is active.',
                cancellationNote: 'If you unsubscribe from YHA, Learn From will be locked unless you also have separate active Learn From access.'
            },
            plan: {
                ...(learnFromItem.plan || {}),
                code: 'Included with YHA',
                publicName: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                amountMonthly: 0,
                interval: 'included',
                unsubscribeEndpoint: '',
                checkoutEndpoint: '',
                subscribeCta: ''
            }
        }
        : learnFromItem.active || learnFromItem.paymentLedgerId
            ? learnFromItem
            : {
                ...learnFromItem,
                active: false,
                status: 'unlocked_by_yha',
                code: 'Learn From',
                name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                amountMonthly: 0,
                interval: 'included with YHA',
                provider: 'YHA Badge',
                paymentStatus: '',
                unsubscribeEndpoint: '',
                checkoutEndpoint: '/api/payments/badges/academy/checkout-session',
                checkoutMethod: 'POST',
                checkoutPayload: {
                    billingPlan: 'monthly'
                },
                subscribeCta: 'Subscribe YHA to Unlock',
                includedWith: 'YHA Badge',
                includedBySubscription: 'verified_badge',
                includedByDivision: 'academy',
                includedCopy: 'Learn From is unlocked through an active YHA Badge subscription.',
                explanation: {
                    title: 'Unlock Learn From with YHA',
                    copy: 'Learn From is included inside the Academy YHA Badge subscription. Subscribe to YHA to unlock Learn From inside the Academy AI Coach.',
                    benefits: [
                        'YHA verified Academy badge',
                        'Learn From access inside Academy AI Coach',
                        'Stronger Academy trust signal'
                    ],
                    billingNote: 'YHA is billed monthly.',
                    cancellationNote: 'If you unsubscribe from YHA, Learn From access will be locked again unless you have separate active Learn From access.'
                },
                plan: {
                    ...(learnFromItem.plan || {}),
                    code: 'Learn From',
                    publicName: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                    amountMonthly: 0,
                    interval: 'included with YHA',
                    unsubscribeEndpoint: '',
                    checkoutEndpoint: '/api/payments/badges/academy/checkout-session',
                    checkoutPayload: {
                        billingPlan: 'monthly'
                    },
                    subscribeCta: 'Subscribe YHA to Unlock'
                }
            };

    const paymentPlans = [
        ...badgePlans,
        learnFromDisplayItem
    ];
    const activeSubscriptions = paymentPlans.filter((item) => item.active === true);

    return {
        success: true,
        qaOnly: true,
        userId: viewer.id,
        activeSubscriptions,
        paymentPlans,
        subscriptions: activeSubscriptions,
        payments: payments.filter((payment) => {
            const metadata = payment?.metadata && typeof payment.metadata === 'object'
                ? payment.metadata
                : {};

            return cleanLower(payment.sourceFeature || metadata.sourceFeature || '') === 'verified_badge';
        })
    };
}

async function listMySubscriptions(req, res) {
    res.set('Cache-Control', 'private, no-store');

    try {
        const viewer = getViewer(req);
        const snapshot = await buildMySubscriptionsSnapshot(viewer);

        return res.json(snapshot);
    } catch (error) {
        console.error('list my subscriptions error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to load subscriptions.'
        });
    }
}

async function unsubscribePaymentPlan(req, res) {
    res.set('Cache-Control', 'private, no-store');
    try {
        const viewer = getViewer(req);
        const plan = getVerifiedBadgePlan(req.params.division || req.body?.division);
        if (!viewer.id) return res.status(401).json({ success: false, message: 'Unauthorized.' });
        if (!plan) return res.status(400).json({ success: false, message: 'Invalid subscription division.' });

        const userRef = firestore.collection('users').doc(viewer.id);
        const userSnap = await userRef.get();
        if (!userSnap.exists) return res.status(404).json({ success: false, message: 'User account not found.' });

        const userData = userSnap.data() || {};
        const merged = await loadVerifiedBadgeStatusesSupabaseMerged(viewer, userData);
        const currentBadge = merged[plan.division] || {};
        if (currentBadge.provider !== 'stripe' || currentBadge.billingPlan !== 'monthly' ||
            !isVerifiedBadgeActiveState(currentBadge) || currentBadge.paymentStatus !== 'paid') {
            return res.status(409).json({ success: false, message: 'Only an active monthly Stripe badge can be cancelled here.' });
        }

        const paymentLedgerId = cleanText(currentBadge.paymentLedgerId);
        let subscriptionId = cleanText(currentBadge.providerSubscriptionId || currentBadge.stripeSubscriptionId);
        if (paymentLedgerId && !subscriptionId) {
            const payment = await paymentLedgerRepo.getPaymentRecordById(paymentLedgerId);
            if (payment?.id === paymentLedgerId && payment.payerUid === viewer.id &&
                payment.sourceDivision === plan.division && payment.sourceFeature === 'verified_badge' &&
                payment.provider === 'stripe') {
                subscriptionId = cleanText(payment.metadata?.stripeSubscriptionId || payment.providerSubscriptionId || payment.metadata?.providerSubscriptionId);
            }
        }
        const currentPointer = userData.verificationBadges?.[plan.division];
        const samePaidBadge = (badge) => {
            const linkedSubscription = cleanText(badge?.providerSubscriptionId || badge?.stripeSubscriptionId);
            return badge?.paymentLedgerId === paymentLedgerId && badge?.provider === 'stripe' &&
                (!linkedSubscription || linkedSubscription === subscriptionId) &&
                isVerifiedBadgeActiveState(badge) && badge?.paymentStatus === 'paid' && badge?.billingPlan === 'monthly';
        };
        if (!samePaidBadge(currentPointer)) {
            return res.status(409).json({ success: false, message: 'The active badge changed. Refresh Settings before trying again.' });
        }
        const scheduled = await scheduleStripeBadgeCancellation({
            stripe: getBadgeStripeClient(),
            subscriptionId,
            userId: viewer.id,
            division: plan.division,
            paymentLedgerId,
            live: process.env.NODE_ENV === 'production',
            paidUntil: currentBadge.expiresAt
        });

        // Do not mark a paid ledger row cancelled or revoke the entitlement here.
        let nextBadge;
        let syncPending = false;
        try {
            nextBadge = await firestore.runTransaction(async (tx) => {
                const latest = await tx.get(userRef);
                const badge = latest.data()?.verificationBadges?.[plan.division];
                if (!samePaidBadge(badge)) throw Error('YHU badge changed while scheduling cancellation.');
                const nowIso = new Date().toISOString();
                const mostRecentExpiry = Date.parse(badge.expiresAt);
                const verifiedExpiry = Date.parse(scheduled.expiresAt);
                const expiry = Number.isFinite(mostRecentExpiry) ? Math.min(mostRecentExpiry, verifiedExpiry) : verifiedExpiry;
                const updated = {
                    ...badge,
                    providerSubscriptionId: subscriptionId,
                    cancelAtPeriodEnd: true,
                    renewalEndsAt: scheduled.renewalEndsAt,
                    expiresAt: new Date(expiry).toISOString(),
                    unsubscribedAt: badge.unsubscribedAt || nowIso,
                    unsubscribedBy: viewer.id,
                    updatedAt: nowIso
                };
                tx.set(userRef, { verificationBadges: { [plan.division]: updated }, updatedAt: nowIso }, { merge: true });
                return updated;
            });

            const synced = await syncVerifiedBadgeStatusToSupabase({
                userId: viewer.id, userData, viewer, division: plan.division, badge: nextBadge
            });
            syncPending = !synced;
        } catch (syncError) {
            syncPending = true;
            console.error('Stripe badge cancellation confirmed; YHU settings sync pending:', syncError);
        }

        let snapshot;
        if (!syncPending) {
            try {
                snapshot = await buildMySubscriptionsSnapshot(viewer);
            } catch (_) {
                syncPending = true;
            }
        }
        return res.json({
            success: true,
            message: syncPending
                ? 'Stripe confirmed that renewal is off. Settings has not finished updating.'
                : 'Renewal is off. Your badge and access stay active until the date shown.',
            division: plan.division,
            cancelAtPeriodEnd: true,
            expiresAt: nextBadge?.expiresAt || scheduled.expiresAt,
            ...(snapshot ? { snapshot } : {})
        });
    } catch (error) {
        console.error('schedule verified badge cancellation error:', error);
        const expected = [409, 503].includes(error.statusCode);
        return res.status(expected ? error.statusCode : 502).json({
            success: false,
            message: error.statusCode === 409 ? error.message :
                'Stripe cancellation could not be confirmed. Your YHU access was not changed. Try again or contact YHU support.'
        });
    }
}

async function unsubscribeAcademyLearnFromAccess(req, res) {
    try {
        const viewer = getViewer(req);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const userRef = firestore.collection('users').doc(viewer.id);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
            return res.status(404).json({
                success: false,
                message: 'User account not found.'
            });
        }

        const userData = userSnap.data() || {};
        const currentAccess = userData.academyLearnFromAccess && typeof userData.academyLearnFromAccess === 'object'
            ? userData.academyLearnFromAccess
            : {};

        const normalizedAccess = normalizeAcademyLearnFromAccess(currentAccess);
        const wasActive = normalizedAccess.active === true;
        const nowIso = new Date().toISOString();

        const payments = await paymentLedgerRepo.listPaymentsForUser(viewer.id, 120).catch((error) => {
            console.error('unsubscribe learn from ledger lookup error:', error);
            return [];
        });

        const matchedPayment = findAcademyLearnFromPayment(payments, currentAccess, viewer);
        const paymentLedgerId = cleanText(normalizedAccess.paymentLedgerId || matchedPayment?.id || '');
        const accessType = normalizeLearnFromAccessType(normalizedAccess.accessType || matchedPayment?.metadata?.accessType || 'monthly') || 'monthly';
        const provider = cleanLower(normalizedAccess.provider || matchedPayment?.provider || 'manual');
        const providerSubscriptionId = cleanText(
            normalizedAccess.providerSubscriptionId ||
            matchedPayment?.providerSubscriptionId ||
            matchedPayment?.metadata?.providerSubscriptionId ||
            matchedPayment?.metadata?.stripeSubscriptionId ||
            ''
        );

        let providerCancellation = null;

        if (providerSubscriptionId && provider === 'stripe') {
            const stripe = getBadgeStripeClient();

            try {
                providerCancellation = await stripe.subscriptions.cancel(providerSubscriptionId);
            } catch (stripeError) {
                console.error('stripe learn from subscription cancellation error:', stripeError);

                return res.status(502).json({
                    success: false,
                    message: stripeError?.message || 'Stripe subscription cancellation failed.'
                });
            }
        }

        const nextAccess = {
            ...currentAccess,
            active: false,
            status: 'cancelled',
            subscriptionStatus: 'cancelled',
            paymentStatus: cleanLower(currentAccess.paymentStatus || '') === 'paid'
                ? 'paid_cancelled'
                : 'cancelled',
            product: 'academy_learn_from_access',
            name: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
            accessType,
            amountMonthly: ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
            amountOneTime: ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
            currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,
            paymentLedgerId,
            provider,
            providerPaymentId: cleanText(normalizedAccess.providerPaymentId || matchedPayment?.providerPaymentId || ''),
            providerSubscriptionId,
            cancelledAt: nowIso,
            unsubscribedAt: nowIso,
            deactivatedAt: nowIso,
            updatedAt: nowIso,
            unsubscribedBy: viewer.id,
            providerCancellationId: cleanText(providerCancellation?.id || '')
        };

        await userRef.set({
            academyLearnFromAccess: nextAccess,
            updatedAt: nowIso
        }, { merge: true });

        if (paymentLedgerId) {
            const amount = accessType === 'monthly'
                ? ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount
                : ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount;

            await paymentLedgerRepo.upsertPaymentRecord({
                id: paymentLedgerId,
                sourceDivision: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceDivision,
                sourceFeature: ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceFeature,
                sourceRecordId: `${viewer.id}_${accessType}`,

                payerUid: viewer.id,
                payerEmail: viewer.email,
                payerName: viewer.name,

                provider,
                providerOptions: ['stripe', 'oxapay'],
                providerPaymentId: cleanText(nextAccess.providerPaymentId),
                providerStatus: 'user_unsubscribed',

                status: 'cancelled',
                paymentMethod: cleanText(currentAccess.paymentMethod || matchedPayment?.paymentMethod || 'unselected'),

                amount,
                currency: ACADEMY_LEARN_FROM_ACCESS_PLAN.currency,

                platformCommissionAmount: amount,
                operatorPayoutAmount: 0,

                metadata: {
                    ...(matchedPayment?.metadata && typeof matchedPayment.metadata === 'object' ? matchedPayment.metadata : {}),
                    kind: 'academy_learn_from_access',
                    product: 'academy_learn_from_access',
                    publicName: ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                    accessType,
                    userId: viewer.id,
                    userEmail: viewer.email,
                    userName: viewer.name,
                    unsubscribedAt: nowIso,
                    unsubscribedBy: viewer.id,
                    previousAccessStatus: cleanText(currentAccess.status),
                    providerSubscriptionId,
                    providerCancellationId: cleanText(providerCancellation?.id || '')
                }
            }).catch((ledgerError) => {
                console.error('unsubscribe learn from ledger update error:', ledgerError);
            });
        }

        const snapshot = await buildMySubscriptionsSnapshot(viewer);

        return res.json({
            success: true,
            message: wasActive
                ? 'Academy Learn From access unsubscribed.'
                : 'Academy Learn From access was already inactive.',
            access: nextAccess,
            providerCancellation,
            snapshot
        });
    } catch (error) {
        console.error('unsubscribe academy learn from access error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error?.message || 'Failed to unsubscribe Academy Learn From access.'
        });
    }
}


/* PATCH: Federation payment controller Supabase dual-sync helpers */
function paymentControllerFederationSyncText(value = '', fallback = '') {
    if (value === null || value === undefined) return fallback;
    return String(value).trim();
}

function paymentControllerFederationSyncNowIso() {
    return new Date().toISOString();
}

async function syncPaymentControllerFederationRequestToSupabaseRecord(requestId = '', data = {}, options = {}) {
    const cleanRequestId = paymentControllerFederationSyncText(requestId || data?.id);

    if (!cleanRequestId || !federationConnectSupabaseRepo?.buildFederationPayload) {
        return null;
    }

    try {
        const normalized = federationConnectSupabaseRepo.normalizeValue({
            ...(data && typeof data === 'object' ? data : {}),
            id: cleanRequestId,
            updatedAt: data?.updatedAt || data?.paymentLedgerUpdatedAt || paymentControllerFederationSyncNowIso()
        });

        const payload = federationConnectSupabaseRepo.buildFederationPayload({
            sourceCollectionPath: 'federationConnectionRequests',
            sourceDocumentId: cleanRequestId,
            sourceDocumentPath: `federationConnectionRequests/${cleanRequestId}`,
            data: {
                ...normalized,
                id: cleanRequestId,
                sourceDatabase: 'supabase',
                dualSyncedFrom: paymentControllerFederationSyncText(options.source || 'payment-controller-federation-ledger'),
                paymentLedgerSynced: true
            }
        });

        return await federationConnectSupabaseRepo.upsertFederationRecord(payload);
    } catch (error) {
        console.error('Payment controller Federation request Supabase dual-sync failed:', error?.message || error);
        return null;
    }
}
/* END PATCH: Federation payment controller Supabase dual-sync helpers */

async function createFederationPaidIntroLedger(req, res) {
    try {
        const viewer = getViewer(req);
        const requestId = cleanText(req.params.requestId);

        if (!viewer.id || !requestId) {
            return res.status(400).json({
                success: false,
                message: 'Missing Federation request id.'
            });
        }

        const requestRef = firestore.collection('federationConnectionRequests').doc(requestId);
        const requestSnap = await requestRef.get();

        if (!requestSnap.exists) {
            return res.status(404).json({
                success: false,
                message: 'Federation connection request not found.'
            });
        }

        const request = requestSnap.data() || {};
        const requesterUid = cleanText(request.requesterUid);

        if (requesterUid !== viewer.id) {
            return res.status(403).json({
                success: false,
                message: 'You can only create a payment ledger for your own Federation request.'
            });
        }

        const pricingAmount = Math.max(0, toNumber(request.pricingAmount || request.dealPackage?.pricingAmount, 0));
        const currency = cleanText(request.currency || request.dealPackage?.currency || 'USD').toUpperCase() || 'USD';

        if (!pricingAmount) {
            return res.status(400).json({
                success: false,
                message: 'This Federation request has not been priced by admin yet.'
            });
        }

        const paymentStatus = cleanLower(request.paymentStatus || request.dealPackage?.paymentStatus || 'not_started');
        const ledgerStatus = paymentStatus === 'paid' ? 'paid' : 'draft';

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            sourceDivision: 'federation',
            sourceFeature: 'paid_intro',
            sourceRecordId: requestId,

            payerUid: viewer.id,
            payerEmail: viewer.email || cleanText(request.requesterEmail).toLowerCase(),
            payerName: viewer.name || cleanText(request.requesterName),

            provider: 'unselected',
            providerOptions: ['stripe', 'oxapay'],
            status: ledgerStatus,
            paymentMethod: 'unselected',

            amount: pricingAmount,
            currency,

            platformCommissionAmount: Math.max(0, toNumber(request.platformCommissionAmount || request.dealPackage?.platformCommissionAmount, 0)),
            operatorPayoutAmount: Math.max(0, toNumber(request.operatorPayoutAmount || request.dealPackage?.operatorPayoutAmount, 0)),

            metadata: {
                ownerUid: cleanText(request.ownerUid),
                leadId: cleanText(request.leadId),
                opportunityTitle: cleanText(request.opportunityTitle || 'Federation paid introduction'),
                requestStatus: cleanText(request.status || 'pricing_sent')
            }
        });

        await requestRef.set({
            paymentLedgerId: payment.id,
            paymentLedgerStatus: payment.status,
            paymentProviderOptions: ['stripe', 'oxapay'],
            paymentLedgerUpdatedAt: Timestamp.now(),
            updatedAt: Timestamp.now()
        }, { merge: true });

        /* PATCH: Federation paid intro ledger Supabase sync */
        const federationPaidIntroLedgerSyncSnap = await requestRef.get().catch(() => null);
        await syncPaymentControllerFederationRequestToSupabaseRecord(
            requestId,
            {
                ...request,
                ...((federationPaidIntroLedgerSyncSnap && federationPaidIntroLedgerSyncSnap.exists)
                    ? (federationPaidIntroLedgerSyncSnap.data() || {})
                    : {}),
                id: requestId
            },
            { source: 'payments/federation/connect/requests/ledger' }
        );
        /* END PATCH: Federation paid intro ledger Supabase sync */


        return res.status(201).json({
            success: true,
            payment
        });
    } catch (error) {
        console.error('create federation paid intro payment ledger error:', error);

        return res.status(500).json({
            success: false,
            message: error?.message || 'Failed to create Federation payment ledger.'
        });
    }
}
function normalizePlazaCommissionRate(value = null, fallback = 0.2) {
    const parsed = toNumber(value, fallback);

    if (!Number.isFinite(parsed)) return fallback;

    if (parsed > 1) {
        return Math.max(0, Math.min(1, parsed / 100));
    }

    return Math.max(0, Math.min(1, parsed));
}

function roundMoney(value = 0) {
    return Math.round(Math.max(0, toNumber(value, 0)) * 100) / 100;
}

function getPlazaOpportunityOwnerUid(opportunity = {}) {
    return cleanText(
        opportunity.ownerUid ||
        opportunity.authorId ||
        opportunity.authorUid ||
        opportunity.createdByUserId ||
        opportunity.createdBy ||
        opportunity.userId ||
        ''
    );
}

function getPlazaOpportunityTitle(opportunity = {}) {
    return cleanText(
        opportunity.title ||
        opportunity.name ||
        opportunity.text ||
        opportunity.description ||
        'Plaza opportunity deal'
    ).slice(0, 220);
}

function getPlazaOpportunityAmount(opportunity = {}, body = {}) {
    return Math.max(
        0,
        toNumber(
            body.amount ||
            body.pricingAmount ||
            body.price ||
            opportunity.pricingAmount ||
            opportunity.price ||
            opportunity.budgetAmount ||
            opportunity.budgetMax ||
            opportunity.budgetMin ||
            0
        )
    );
}

function shouldSettlePlazaPaymentNow() {
    return false;
}

async function upsertPlazaOpportunityPayoutEarning({
    ownerUid = '',
    ownerEmail = '',
    ownerName = '',
    opportunityId = '',
    opportunityTitle = '',
    payment = {},
    payer = {},
    amount = 0,
    currency = 'USD',
    grossAmount = 0,
    platformCommissionAmount = 0,
    commissionRate = 0
} = {}) {
    const cleanOwnerUid = cleanText(ownerUid);
    const cleanOpportunityId = cleanText(opportunityId);

    if (!cleanOwnerUid || !cleanOpportunityId) {
        return null;
    }

    const payoutId = `plaza_${cleanOpportunityId}`.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 180);
    const now = Timestamp.now();

    const payoutRef = firestore
        .collection('users')
        .doc(cleanOwnerUid)
        .collection('academyLeadPayouts')
        .doc(payoutId);

    const payload = {
        id: payoutId,

        sourceDivision: 'plaza',
        sourceFeature: 'opportunity_deal',
        sourceRecordId: cleanOpportunityId,
        sourcePaymentId: cleanText(payment.id),

        title: cleanText(opportunityTitle || 'Plaza opportunity deal'),
        opportunityTitle: cleanText(opportunityTitle || 'Plaza opportunity deal'),

        receiverUid: cleanOwnerUid,
        receiverEmail: cleanText(ownerEmail).toLowerCase(),
        receiverName: cleanText(ownerName || 'Plaza Operator'),

        payerUid: cleanText(payer.id),
        payerEmail: cleanText(payer.email).toLowerCase(),
        payerName: cleanText(payer.name || 'Plaza Buyer'),

        grossAmount: roundMoney(grossAmount),
        platformCommissionAmount: roundMoney(platformCommissionAmount),
        operatorPayoutAmount: roundMoney(amount),
        payoutAmount: roundMoney(amount),
        amount: roundMoney(amount),
        currency: normalizeWithdrawalCurrency(currency),

        commissionRate: normalizePlazaCommissionRate(commissionRate, 0),

        status: 'available',
        payoutStatus: 'unrequested',
        paymentStatus: 'paid',

        createdAt: now,
        updatedAt: now,
        approvedAt: now,

        metadata: {
            source: 'plaza_opportunity_payment',
            paymentLedgerId: cleanText(payment.id),
            opportunityId: cleanOpportunityId
        }
    };

    await payoutRef.set(payload, { merge: true });

    const payoutSnap = await payoutRef.get();

    return {
        id: payoutSnap.id,
        ...(payoutSnap.data() || {})
    };
}

async function createPlazaOpportunityPaymentLedger(req, res) {
    try {
        const viewer = getViewer(req);
        const opportunityId = cleanText(req.params.opportunityId);
        const body = req.body || {};

        if (!viewer.id || !opportunityId) {
            return res.status(400).json({
                success: false,
                message: 'Missing Plaza opportunity id.'
            });
        }

        const opportunityRef = firestore.collection('plazaOpportunities').doc(opportunityId);
        const opportunitySnap = await opportunityRef.get();

        if (!opportunitySnap.exists) {
            return res.status(404).json({
                success: false,
                message: 'Plaza opportunity not found.'
            });
        }

        const opportunity = opportunitySnap.data() || {};
        const ownerUid = getPlazaOpportunityOwnerUid(opportunity);

        if (!ownerUid) {
            return res.status(400).json({
                success: false,
                message: 'This Plaza opportunity has no owner/operator attached yet.'
            });
        }

        if (ownerUid === viewer.id) {
            return res.status(400).json({
                success: false,
                message: 'You cannot create a payment ledger for your own Plaza opportunity.'
            });
        }

        const amount = getPlazaOpportunityAmount(opportunity, body);
        const currency = normalizeWithdrawalCurrency(
            body.currency ||
            opportunity.currency ||
            'USD'
        );

        if (!amount) {
            return res.status(400).json({
                success: false,
                message: 'Set a Plaza opportunity amount before creating a payment ledger.'
            });
        }

        const commissionRate = normalizePlazaCommissionRate(
            body.commissionRate ??
            opportunity.commissionRate ??
            opportunity.platformCommissionRate ??
            0.2,
            0.2
        );

        const platformCommissionAmount = roundMoney(amount * commissionRate);
        const operatorPayoutAmount = roundMoney(amount - platformCommissionAmount);
        const opportunityTitle = getPlazaOpportunityTitle(opportunity);
        const settleNow = shouldSettlePlazaPaymentNow(body, opportunity);
        const ledgerStatus = settleNow ? 'paid' : 'draft';

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            sourceDivision: 'plaza',
            sourceFeature: 'opportunity_deal',
            sourceRecordId: opportunityId,

            payerUid: viewer.id,
            payerEmail: viewer.email,
            payerName: viewer.name,

            provider: cleanLower(body.provider || 'unselected'),
            providerOptions: ['stripe', 'oxapay', 'manual'],
            status: ledgerStatus,
            paymentMethod: cleanLower(body.paymentMethod || 'unselected'),

            amount,
            currency,

            platformCommissionAmount,
            operatorPayoutAmount,

            metadata: {
                ownerUid,
                opportunityId,
                opportunityTitle,
                opportunityStatus: cleanText(opportunity.status || opportunity.reviewStatus || ''),
                commissionRate,
                settlementMode: settleNow ? 'manual_paid' : 'ledger_created',
                transactionType: 'internal_plaza_service_transaction',
                transactionContext: 'Service seeker to Academy member/service provider',
                serviceProviderUid: ownerUid,
                serviceProviderName: cleanText(opportunity.ownerName || opportunity.authorName || opportunity.member || 'Plaza Operator'),
                serviceSeekerUid: viewer.id,
                serviceSeekerName: viewer.name,
                payoutUnlockRule: 'Admin must verify/settle payment before provider payout becomes available.',
                settlementPolicy: 'Draft ledger first, admin settlement second, wallet payout third.'
            }
        });

        const opportunityUpdate = {
            pricingAmount: amount,
            currency,
            commissionRate,
            platformCommissionAmount,
            operatorPayoutAmount,

            paymentLedgerId: payment.id,
            paymentLedgerStatus: payment.status,
            providerOptions: ['stripe', 'oxapay', 'manual'],
            paymentProviderOptions: ['stripe', 'oxapay', 'manual'],

            internalTransactionType: 'service_marketplace_deal',
            serviceProviderUid: ownerUid,
            serviceSeekerUid: viewer.id,
            payoutUnlockRule: 'admin_settlement_required',

            paymentLedgerUpdatedAt: Timestamp.now(),
            updatedAt: Timestamp.now()
        };

        if (settleNow) {
            opportunityUpdate.paymentStatus = 'paid';
            opportunityUpdate.paidAt = Timestamp.now();
            opportunityUpdate.dealStatus = 'paid';
        }

        await opportunityRef.set(opportunityUpdate, { merge: true });

        let payoutEarning = null;

        if (settleNow) {
            payoutEarning = await upsertPlazaOpportunityPayoutEarning({
                ownerUid,
                ownerEmail: cleanText(opportunity.ownerEmail || opportunity.authorEmail || ''),
                ownerName: cleanText(opportunity.ownerName || opportunity.authorName || opportunity.member || 'Plaza Operator'),

                opportunityId,
                opportunityTitle,

                payment,
                payer: viewer,

                amount: operatorPayoutAmount,
                currency,
                grossAmount: amount,
                platformCommissionAmount,
                commissionRate
            });
        }

        return res.status(201).json({
            success: true,
            payment,
            payoutEarning,
            opportunity: {
                id: opportunityId,
                ...opportunityUpdate
            }
        });
    } catch (error) {
        console.error('create plaza opportunity payment ledger error:', error);

        return res.status(500).json({
            success: false,
            message: error?.message || 'Failed to create Plaza payment ledger.'
        });
    }
}
async function listMyPayments(req, res) {
    try {
        const viewer = getViewer(req);
        const payments = await paymentLedgerRepo.listPaymentsForUser(viewer.id, 120);

        return res.json({
            success: true,
            payments
        });
    } catch (error) {
        console.error('list my payments error:', error);

        return res.status(500).json({
            success: false,
            message: 'Failed to load payment ledger.'
        });
    }
}
function normalizeWithdrawalCurrency(value = 'USD') {
    return cleanText(value || 'USD').toUpperCase() || 'USD';
}

function getUniversalBalanceDivision(value = '') {
    const raw = cleanLower(value || '');

    if (raw === 'universe' || raw.includes('universe') || raw.includes('referral')) return 'universe';
    if (raw === 'federation' || raw.includes('federation')) return 'federation';
    if (raw === 'plaza' || raw === 'plazas' || raw.includes('plaza')) return 'plaza';
    if (raw === 'academy' || raw.includes('academy')) return 'academy';

    return 'academy';
}

function createUniversalDivisionBreakdown(currency = 'USD') {
    return {
        universe: {
            label: 'Universe Referrals',
            currency,
            approvedEarnings: 0,
            reservedWithdrawals: 0,
            available: 0
        },
        academy: {
            label: 'Academy',
            currency,
            approvedEarnings: 0,
            reservedWithdrawals: 0,
            available: 0
        },
        plaza: {
            label: 'Plaza',
            currency,
            approvedEarnings: 0,
            reservedWithdrawals: 0,
            available: 0
        },
        federation: {
            label: 'Federation',
            currency,
            approvedEarnings: 0,
            reservedWithdrawals: 0,
            available: 0
        }
    };
}

function isApprovedUniversalEarning(record = {}) {
    const status = cleanLower(record.status || '');
    const payoutStatus = cleanLower(record.payoutStatus || '');
    const paymentStatus = cleanLower(record.paymentStatus || '');

    const isApprovedEarning =
        status === 'approved' ||
        status === 'ready_for_payment' ||
        status === 'available';

    const paymentIsConfirmed =
        !paymentStatus ||
        paymentStatus === 'paid' ||
        paymentStatus === 'earned';

    const alreadyMarkedPaid =
        status === 'paid' ||
        payoutStatus === 'paid';

    return isApprovedEarning && paymentIsConfirmed && !alreadyMarkedPaid;
}

function walletBalanceUnavailable(res) {
    return res.status(503).json({
        success: false,
        retryable: true,
        code: 'wallet_balance_unavailable',
        message: 'Wallet balance is temporarily unavailable. Refresh before requesting a withdrawal.'
    });
}

async function resolveAcademyWithdrawalBalance(viewerId = '', currency = 'USD') {
    const cleanViewerId = cleanText(viewerId);
    const cleanCurrency = normalizeWithdrawalCurrency(currency);

    const emptyBreakdown = createUniversalDivisionBreakdown(cleanCurrency);

    if (!cleanViewerId) {
        return {
            scope: 'universal',
            currency: cleanCurrency,
            approvedEarnings: 0,
            reservedWithdrawals: 0,
            available: 0,
            divisionBreakdown: emptyBreakdown
        };
    }

    const divisionBreakdown = createUniversalDivisionBreakdown(cleanCurrency);

    let earnings;
    let existingPayouts;
    try {
        const [legacy, canonical, reserves] = await Promise.all([
            firestore.collection('users').doc(cleanViewerId).collection('academyLeadPayouts').get(),
            academySupabaseRepo.listWalletEarningRows(cleanViewerId),
            paymentLedgerRepo.listWalletReservationRows(cleanViewerId)
        ]);
        if (!Array.isArray(legacy?.docs) || !Array.isArray(canonical) || !Array.isArray(reserves)) {
            throw new Error('Wallet balance data incomplete.');
        }

        earnings = new Map();
        for (const doc of legacy.docs) {
            const id = cleanText(doc.id);
            if (!id) throw new Error('Wallet has an earning without a source ID.');
            earnings.set(id, doc.data() || {});
        }
        // Same account + original document ID. Replace the whole legacy record even when
        // the canonical row is paid/rejected; never revive a stale approved mirror.
        for (const record of canonical) {
            const id = cleanText(record.id);
            if (!id) throw new Error('Wallet has a canonical earning without a source ID.');
            earnings.set(id, record.data);
        }
        existingPayouts = reserves;
    } catch (cause) {
        throw Object.assign(new Error('Wallet balance sources unavailable.', { cause }), {
            code: 'wallet_balance_unavailable'
        });
    }

    const credited = new Map();
    const approvedEarnings = Array.from(earnings.entries()).reduce((total, [id, payout]) => {
        const payoutCurrency = normalizeWithdrawalCurrency(payout.currency || cleanCurrency);

        if (payoutCurrency !== cleanCurrency) return total;
        if (!isApprovedUniversalEarning(payout)) return total;

        const amount = Math.max(
            0,
            toNumber(
                payout.amount ||
                payout.operatorPayoutAmount ||
                payout.payoutAmount ||
                0
            )
        );

        const division = getUniversalBalanceDivision(
            payout.sourceDivision ||
            payout.division ||
            payout.source ||
            'academy'
        );

        divisionBreakdown[division].approvedEarnings += amount;
        credited.set(id, { amount, division });

        return total + amount;
    }, 0);

    const reservedWithdrawals = existingPayouts.reduce((total, payout) => {
        if (payout.sourceFeature === 'universe_referral_withdrawal') return total;
        const payoutCurrency = normalizeWithdrawalCurrency(payout.currency || cleanCurrency);

        if (payoutCurrency !== cleanCurrency) return total;

        const status = cleanLower(payout.status || '');

        if (!['pending_review', 'approved', 'processing', 'paid'].includes(status)) {
            return total;
        }

        const amount = Math.max(0, toNumber(payout.amount, 0));
        const division = getUniversalBalanceDivision(payout.sourceDivision || 'wallet');
        const sameEarning = credited.get(payout.id);
        // Academy review writes an approved "earned" mirror into the payout ledger.
        // It is not a withdrawal; reserve only after it enters processing/paid, or for
        // independent withdrawal records. A mismatched mirror remains conservative.
        if (status === 'approved' && payout.sourceFeature === 'academy_lead_mission_approval' &&
            payout.providerStatus === 'earned' && sameEarning?.amount === amount &&
            sameEarning.division === division) return total;

        if (divisionBreakdown[division]) {
            divisionBreakdown[division].reservedWithdrawals += amount;
        }

        return total + amount;
    }, 0);

    Object.keys(divisionBreakdown).forEach((division) => {
        const item = divisionBreakdown[division];
        item.available = Math.max(0, item.approvedEarnings - item.reservedWithdrawals);
    });

    const available = Math.max(0, approvedEarnings - reservedWithdrawals);

    return {
        scope: 'universal',
        currency: cleanCurrency,
        approvedEarnings,
        reservedWithdrawals,
        available,
        divisionBreakdown
    };
}
async function getMyPayoutBalance(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
        const viewer = getViewer(req);
        const currency = normalizeWithdrawalCurrency(req.query?.currency || 'USD');

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const balance = await resolveAcademyWithdrawalBalance(viewer.id, currency);

        return res.json({
            success: true,
            balance
        });
    } catch (error) {
        if (error?.code === 'wallet_balance_unavailable') return walletBalanceUnavailable(res);

        console.error('get payout balance error:', error);

        return res.status(500).json({
            success: false,
            message: error?.message || 'Failed to load payout balance.'
        });
    }
}
async function createWithdrawalRequest(req, res) {
    try {
        const viewer = getViewer(req);
        const body = req.body || {};
        const amount = Math.max(0, toNumber(body.amount, 0));
        if (cleanLower(body.sourceFeature) === 'universe_referral_withdrawal') {
            return res.status(400).json({ success:false, message:'Use Referral Money in Universal Wallet.' });
        }

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        if (!amount) {
            return res.status(400).json({
                success: false,
                message: 'Withdrawal amount is required.'
            });
        }

        const method = cleanLower(body.method || 'local_bank');
        const allowedMethods = new Set(['local_bank', 'bank', 'bank_transfer', 'card', 'credit_card', 'debit_card', 'crypto', 'cryptocurrency']);

        if (!allowedMethods.has(method)) {
            return res.status(400).json({
                success: false,
                message: 'Unsupported payout method.'
            });
        }

        const currency = normalizeWithdrawalCurrency(body.currency || 'USD');
        const balance = await resolveAcademyWithdrawalBalance(viewer.id, currency);

        if (amount > balance.available) {
            return res.status(400).json({
                success: false,
                message: `Insufficient withdrawable balance. Available: ${balance.currency} ${balance.available.toFixed(2)}.`,
                balance
            });
        }

        const payout = await paymentLedgerRepo.createPayoutRequest({
            receiverUid: viewer.id,
            receiverEmail: viewer.email,
            receiverName: viewer.name,

            sourceDivision: cleanLower(body.sourceDivision || 'academy'),
            sourceFeature: cleanLower(body.sourceFeature || 'member_withdrawal'),
            sourcePaymentId: cleanText(body.sourcePaymentId),
            sourceRecordId: cleanText(body.sourceRecordId || `withdrawal_${Date.now()}`),

            method,
            provider: method === 'crypto' || method === 'cryptocurrency' ? 'oxapay' : 'manual',

            amount,
            currency,

            bankCountry: cleanText(body.bankCountry),
            bankName: cleanText(body.bankName),
            accountName: cleanText(body.accountName),
            accountNumber: cleanText(body.accountNumber),

            cardLast4: cleanText(body.cardLast4 || body.cardNumber).slice(-4),

            cryptoCurrency: cleanText(body.cryptoCurrency).toUpperCase(),
            cryptoNetwork: cleanText(body.cryptoNetwork),
            walletAddress: cleanText(body.walletAddress),

            status: 'pending_review',
            adminNote: '',

            metadata: {
                requestSource: 'member_payout_request',
                note: cleanText(body.note || '').slice(0, 500)
            }
        });

        return res.status(201).json({
            success: true,
            payout
        });
    } catch (error) {
        if (error?.code === 'wallet_balance_unavailable') return walletBalanceUnavailable(res);

        console.error('create withdrawal request error:', error);

        return res.status(500).json({
            success: false,
            message: error?.message || 'Failed to create payout request.'
        });
    }
}

async function getMyPayoutSummary(req, res) {
    res.set('Cache-Control', 'private, no-store');
    const viewer = getViewer(req);
    if (!viewer.id) {
        return res.status(401).json({ success: false, message: 'Sign in to view your payout.' });
    }
    const payoutId = cleanText(req.params?.payoutId);
    if (!/^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,239}$/.test(payoutId)) {
        return res.status(404).json({ success: false, message: 'This payout is not available.' });
    }
    try {
        const payout = await paymentLedgerRepo.findPayoutSummaryForUser(viewer.id, payoutId);
        if (!payout || payout.id !== payoutId) {
            return res.status(404).json({ success: false, message: 'This payout is not available.' });
        }
        return res.json({ success: true, payout });
    } catch {
        return res.status(503).json({ success: false, message: 'Could not load this payout. Please retry.' });
    }
}

async function listMyPayouts(req, res) {
    try {
        const viewer = getViewer(req);
        const payouts = (await paymentLedgerRepo.listPayoutsForUser(viewer.id, 120))
            .filter(item => item.sourceFeature !== 'universe_referral_withdrawal');

        return res.json({
            success: true,
            payouts
        });
    } catch (error) {
        console.error('list my payouts error:', error);

        return res.status(500).json({
            success: false,
            message: 'Failed to load payout ledger.'
        });
    }
}

module.exports = {
    getPaymentOptions,
    getPayoutOptions,
    listMySubscriptions,
    unsubscribePaymentPlan,
    getAcademyLearnFromAccess,
    unsubscribeAcademyLearnFromAccess,
    createAcademyLearnFromStripeCheckoutSession,
    createAcademyLearnFromOxaPayInvoice,
    createVerifiedBadgePaymentLedger,
    syncVerifiedBadgeRevenueCat,
    getVerifiedBadgeEligibility,
    createVerifiedBadgeStripeCheckoutSession,
    getVerifiedBadgeStripeCheckoutStatus,
    createVerifiedBadgeOxaPayInvoice,
    unsubscribeVerifiedBadge,
    createFederationPaidIntroLedger,
    createPlazaOpportunityPaymentLedger,
    listMyPayments,
    getMyPayoutBalance,
    createWithdrawalRequest,
    listMyPayouts,
    getMyPayoutSummary
};
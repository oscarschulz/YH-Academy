require('dotenv').config();
if (!require('./backend/services/yhuBillingQaPreviewPreflight.cjs').assertBillingQaPreview()) throw new Error('Dedicated YHU billing QA preview only');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cors = require('cors');
const { firestore } = require('./config/firebaseAdmin');
const { Timestamp, FieldValue } = require('firebase-admin/firestore');
const jwt = require('jsonwebtoken');
const publicLandingEventsRepo = require('./backend/repositories/publicLandingEventsRepo');
const realtimeSupabaseRepo = require('./backend/repositories/realtimeSupabaseRepo');
const paymentLedgerRepo = require('./backend/repositories/paymentLedgerRepo');
const { buildStripeCheckoutReturnUrl, resolveStripeCheckoutOrigin } = require('./backend/services/yhuStripeBadgeReturnUrl');
const { hasEntitlementExpired, isEntitlementActive } = require('./backend/services/yhuSubscriptionAccess');
const { verifyStripeBadgeCheckout } = require('./backend/services/yhuStripeBadgeRecovery');
const { verifyStripeBadgeRenewal } = require('./backend/services/yhuStripeBadgeRenewal');
const { supportsStripeReferralAdjustment, reconcileStripeReferralAdjustment } = require('./backend/services/yhuStripeReferralEvents');
const { verifyCurrentFullStripeBadgeRefund, matchBadge: matchRefundBadge, refundBadgePayload } = require('./backend/services/yhuStripeBadgeRefund');
const verifiedBadgeSupabaseRepo = require('./backend/repositories/verifiedBadgeSupabaseRepo');
const { runWithAccountBillingLock } = require('./backend/services/yhuAccountRecurringBilling');
const academyFirestoreRepo = require('./backend/repositories/academyFirestoreRepo');
const academyCommunityRepo = require('./backend/repositories/academyCommunityFirestoreRepo');
const { attachFeedCountWatch, signalFeedCountChange } = require('./backend/services/academyFeedCountEvents');
const yhuSupabaseMirrorRepo = require('./backend/repositories/yhuSupabaseMirrorRepo');
const yhuUsersSupabaseRepo = require('./backend/repositories/yhuUsersSupabaseRepo');
const federationConnectSupabaseRepo = require('./backend/repositories/federationConnectSupabaseRepo');
const { formatFederationOpportunityTitle } = require('./backend/services/yhuFederationCopy');
const federationInfluenceSupabaseRepo = require('./backend/repositories/federationInfluenceSupabaseRepo');
const adminBroadcastSupabaseRepo = require('./backend/repositories/adminBroadcastSupabaseRepo');
const userNotificationsSupabaseRepo = require('./backend/repositories/userNotificationsSupabaseRepo');
const adminOperationalSettingsSupabaseRepo = require('./backend/repositories/adminOperationalSettingsSupabaseRepo');
const aiNurtureGate = require('./backend/middlewares/aiNurtureGate');
const { yhuSupabaseAdmin } = require('./config/supabaseAdmin');
const { createSquadXpDeliveryWorker } = require('./backend/services/yhuSquadXpDeliveryWorker.cjs');
const { recordVerifiedDivisionSquadMission } = require('./academyControllers');
const { createAcademyPhotoStorage } = require('./backend/services/academyPhotoStorage');
const academyPhotoStorage = createAcademyPhotoStorage({ client: yhuSupabaseAdmin, bucketName: process.env.YHU_ACADEMY_PHOTO_BUCKET });
const app = express();
// The protected QA preview must not serve admin actions or provider webhooks.
app.use((req,res,next)=>{
  if(!require('./backend/services/yhuBillingQaPreviewPreflight.cjs').qaPreviewGlobalRouteAllowed(req.path))
    return res.status(403).json({success:false,code:'qa_preview_only'});
  next();
});
app.set('trust proxy', 1);

function normalizeYHCorsOrigin(
    value = ''
) {
    const clean =
        String(value || '')
            .trim();

    if (!clean) {
        return '';
    }

    /*
     * Capacitor uses a custom scheme whose URL
     * origin is not represented like normal HTTP.
     */
    if (
        clean.startsWith(
            'capacitor://'
        )
    ) {
        return clean
            .replace(/\/+$/, '');
    }

    try {
        const parsed =
            new URL(clean);

        if (
            parsed.protocol !== 'http:' &&
            parsed.protocol !== 'https:'
        ) {
            return '';
        }

        return parsed.origin;
    } catch (_) {
        return '';
    }
}

const YH_NATIVE_APP_ORIGINS =
    new Set([
        'capacitor://localhost',

        /*
         * Capacitor native WebViews may use these
         * local origins depending on platform/runtime.
         */
        'https://localhost',
        'http://localhost'
    ]);

const configuredCorsOrigins =
    String(
        process.env
            .CORS_ALLOWED_ORIGINS ||
        ''
    )
        .split(',')
        .map(
            normalizeYHCorsOrigin
        )
        .filter(Boolean);

const configuredAppOrigins = [
    process.env.PUBLIC_BASE_URL,
    process.env.APP_BASE_URL,
    process.env.BASE_URL
]
    .map(
        normalizeYHCorsOrigin
    )
    .filter(Boolean);

const localServerPort =
    String(
        process.env.PORT ||
        3000
    ).trim() || '3000';

const YH_LOCAL_DEV_ORIGINS =
    new Set([
        `http://localhost:${localServerPort}`,
        `http://127.0.0.1:${localServerPort}`,
        `https://localhost:${localServerPort}`,
        'http://localhost:5173',
        'http://127.0.0.1:5173'
    ]);

const isProductionYHServer =
    process.env.NODE_ENV ===
    'production';

const allowedOrigins =
    new Set([
        ...configuredCorsOrigins,
        ...configuredAppOrigins,
        ...YH_NATIVE_APP_ORIGINS,

        ...(
            isProductionYHServer
                ? []
                : YH_LOCAL_DEV_ORIGINS
        )
    ]);

if (
    isProductionYHServer &&
    configuredCorsOrigins.length === 0 &&
    configuredAppOrigins.length === 0
) {
    console.warn(
        '[SECURITY] No production web CORS origin is configured. Browser cross-origin requests will be denied until CORS_ALLOWED_ORIGINS or a public/app/base URL is configured.'
    );
}

function isAllowedYHClientOrigin(
    origin = ''
) {
    const rawOrigin =
        String(origin || '')
            .trim();

    /*
     * Requests without Origin include
     * server-to-server requests and many
     * same-origin navigation requests.
     */
    if (!rawOrigin) {
        return true;
    }

    const cleanOrigin =
        normalizeYHCorsOrigin(
            rawOrigin
        );

    if (!cleanOrigin) {
        return false;
    }

    /*
     * Important:
     * There is intentionally NO
     * "if empty allow everything" fallback.
     */

    /* YHU_LOCAL_VITE_CORS_V1
     * Explicit opt-in for local Vite development only.
     * Production origins remain restricted by allowedOrigins.
     */
    if (
        process.env.YH_ALLOW_LOCAL_VITE_ORIGIN === '1' &&
        (
            cleanOrigin === 'http://localhost:5173' ||
            cleanOrigin === 'http://127.0.0.1:5173'
        )
    ) {
        return true;
    }

    return allowedOrigins.has(
        cleanOrigin
    );
}

function yhCorsOriginCallback(
    origin,
    callback
) {
    if (
        isAllowedYHClientOrigin(
            origin
        )
    ) {
        return callback(
            null,
            true
        );
    }

    return callback(
        new Error(
            'Not allowed by CORS'
        )
    );
}

const server = http.createServer(app);

const io = new Server(server, {
    transports: [
        'websocket',
        'polling'
    ],

    pingInterval: 10000,
    pingTimeout: 5000,

    cors: {
        origin:
            yhCorsOriginCallback,

        credentials:
            true
    },

    /*
     * Socket.IO CORS protects HTTP polling.
     * allowRequest applies the same rule to the
     * WebSocket handshake itself.
     */
    allowRequest(req, callback) {
        const origin =
            String(
                req?.headers?.origin ||
                ''
            ).trim();

        callback(
            null,
            isAllowedYHClientOrigin(
                origin
            )
        );
    }
});
const publicLandingNamespace = io.of('/public-landing');

async function emitPublicLandingSnapshotToClients(limit = 24) {
    try {
        const payload = await publicLandingEventsRepo.buildPublicLandingSnapshot(limit);
        publicLandingNamespace.emit('landingSnapshot', {
            success: true,
            ...payload
        });
    } catch (error) {
        console.error('emitPublicLandingSnapshotToClients error:', error);
    }
}

global.yhEmitPublicLandingSnapshot = emitPublicLandingSnapshotToClients;

publicLandingNamespace.on('connection', async (socket) => {
    try {
        const maintenanceMode =
            !isYHLocalDevelopmentConnection(socket.request) &&
            await adminOperationalSettingsSupabaseRepo
                .isMaintenanceModeEnabled();

        if (maintenanceMode) {
            socket.emit(
                'maintenanceMode',
                {
                    enabled: true,
                    message:
                        'Young Hustlers Universe is temporarily under maintenance.'
                }
            );

            socket.disconnect(true);
            return;
        }
    } catch (error) {
        console.error(
            'Public landing socket maintenance check unavailable; disconnecting:',
            error
        );
        socket.disconnect(true);
        return;
    }

    console.log(
        '🌍 Public landing socket connected:',
        socket.id
    );

    emitPublicLandingSnapshotToClients()
        .catch((error) => {
            console.error(
                'public landing initial snapshot error:',
                error
            );
        });

    socket.on(
        'disconnect',
        () => {
            console.log(
                '🌍 Public landing socket disconnected:',
                socket.id
            );
        }
    );
});

/*
 * Firestore chat messages are read only by the controlled
 * migration-on-empty bridge. All active message writes and
 * authoritative reads use Supabase.
 */
const legacyChatMessagesCol = firestore.collection('chatMessages');
const liveRoomsCol = firestore.collection('liveRooms');
const leadMissionOperatorsCol = firestore.collection('leadMissionOperators');
const plazaConversationsCol = firestore.collection('plazaConversations');

const sanitizeText = (value, fallback = '') => {
    if (value === null || value === undefined) return fallback;
    return String(value).trim();
};
const YH_VERIFICATION_BADGE_PLANS = {
    academy: {
        division: 'academy',
        code: 'YHA',
        amountMonthly: 2.81,
        amountOneTime: 2.81,
        amountLifetime: 28.12,
        currency: 'USD',
        interval: 'month',
        asset: '/images/yha%20badge.png'
    },
    federation: {
        division: 'federation',
        code: 'YHF',
        amountMonthly: 28.12,
        amountOneTime: 28.12,
        amountLifetime: 281.20,
        currency: 'USD',
        interval: 'month',
        asset: '/images/yhf%20badge.png'
    }
};

function normalizeYHVerificationBadgeState(rawBadge = {}, division = 'academy') {
    const cleanDivision = division === 'federation' ? 'federation' : 'academy';
    const plan = YH_VERIFICATION_BADGE_PLANS[cleanDivision];
    const badge = rawBadge && typeof rawBadge === 'object' ? rawBadge : {};
    const rawStatus = sanitizeText(badge.status || '').toLowerCase();
    const expired = isYHBadgeExpired(badge);

    const active = isEntitlementActive(badge);

    const billingPlan = normalizeYHBadgeBillingPlan(badge.billingPlan || badge.interval || 'monthly');

    return {
        active,
        status: expired ? 'expired' : active ? 'active' : (rawStatus || 'none'),
        division: cleanDivision,
        code: plan.code,
        amountMonthly: plan.amountMonthly,
        amount: roundYHMoney(badge.amount || getYHBadgeBillingAmount(plan, billingPlan)),
        currency: plan.currency,
        interval: getYHBadgeBillingInterval(billingPlan),
        billingPlan,
        lifetimeAccess: billingPlan === 'lifetime' || badge.lifetimeAccess === true,
        asset: plan.asset,
        activatedAt: sanitizeText(badge.activatedAt || badge.approvedAt || ''),
        expiresAt: sanitizeText(badge.expiresAt || '')
    };
}

function buildYHVerificationBadges(userData = {}) {
    const source =
        userData.verificationBadges && typeof userData.verificationBadges === 'object'
            ? userData.verificationBadges
            : {};

    return {
        academy: normalizeYHVerificationBadgeState(source.academy, 'academy'),
        federation: normalizeYHVerificationBadgeState(source.federation, 'federation')
    };
}

/* PATCH: Server Verified Badge Supabase helpers */
async function syncYHVerifiedBadgeStatusToSupabase({ userId = '', userEmail = '', userName = '', division = '', badge = {} } = {}) {
    const cleanUserId = sanitizeText(userId);
    const cleanDivision = normalizeYHVerifiedBadgeDivision(division || badge.division);

    if (!cleanUserId || !cleanDivision || !badge || typeof badge !== 'object') return null;

    try {
        return await verifiedBadgeSupabaseRepo.upsertVerifiedBadgeRecord(
            verifiedBadgeSupabaseRepo.buildVerifiedBadgePayload({
                userId: cleanUserId,
                userEmail: sanitizeText(userEmail || badge.userEmail || '').toLowerCase(),
                userName: sanitizeText(userName || badge.userName || 'YH Member'),
                division: cleanDivision,
                badge,
                sourceDocumentPath: `users/${cleanUserId}/verificationBadges/${cleanDivision}`
            })
        );
    } catch (error) {
        console.error('Server Verified Badge Supabase sync failed:', error?.message || error);
        return null;
    }
}
/* END PATCH: Server Verified Badge Supabase helpers */

function normalizeYHVerifiedBadgeDivision(value = '') {
    const clean = sanitizeText(value).toLowerCase();

    if (clean === 'academy' || clean === 'yha') return 'academy';
    if (clean === 'federation' || clean === 'yhf') return 'federation';

    return '';
}

function getYHVerifiedBadgePlan(division = '') {
    const cleanDivision = normalizeYHVerifiedBadgeDivision(division);
    return cleanDivision ? YH_VERIFICATION_BADGE_PLANS[cleanDivision] : null;
}

function roundYHMoney(value = 0) {
    const amount = Number(value);
    return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
}

function normalizeYHBadgeBillingPlan(value = '', fallback = 'monthly') {
    const clean = sanitizeText(value || fallback).toLowerCase();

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

function getYHBadgeBillingAmount(plan = {}, billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeYHBadgeBillingPlan(billingPlan);

    if (cleanBillingPlan === 'lifetime') return roundYHMoney(plan.amountLifetime || plan.amountMonthly || 0);
    if (cleanBillingPlan === 'one_time') return roundYHMoney(plan.amountOneTime || plan.amountMonthly || 0);

    return roundYHMoney(plan.amountMonthly || 0);
}

function getYHBadgeBillingInterval(billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeYHBadgeBillingPlan(billingPlan);

    if (cleanBillingPlan === 'lifetime') return 'lifetime';
    if (cleanBillingPlan === 'one_time') return '30_days';

    return 'month';
}

function getYHBadgeExpiresAt(billingPlan = 'monthly') {
    const cleanBillingPlan = normalizeYHBadgeBillingPlan(billingPlan);
    if (cleanBillingPlan === 'lifetime') return '';

    const expiresAt = new Date();

    if (cleanBillingPlan === 'one_time') {
        expiresAt.setUTCDate(expiresAt.getUTCDate() + 30);
        return expiresAt.toISOString();
    }

    expiresAt.setUTCMonth(expiresAt.getUTCMonth() + 1);
    return expiresAt.toISOString();
}

function isYHBadgeExpired(badge = {}) {
    return hasEntitlementExpired(badge);
}

function extractYHVerifiedBadgePaymentIdFromOrderId(orderId = '') {
    const clean = sanitizeText(orderId).toLowerCase();

    if (!clean.startsWith('yh_badge_')) return '';

    const maybePaymentId = sanitizeText(clean.replace(/^yh_badge_/, ''));

    return maybePaymentId.startsWith('verified_badge_') ? maybePaymentId : '';
}

function extractYHLearnFromPaymentIdFromOrderId(orderId = '') {
    const clean = sanitizeText(orderId).toLowerCase();

    if (!clean.startsWith('yh_lfa_')) return '';

    return clean;
}

const YH_ACADEMY_LEARN_FROM_ACCESS_PLAN = Object.freeze({
    sourceDivision: 'academy',
    sourceFeature: 'academy_learn_from_access',
    publicName: 'Academy Learn From Access',
    monthlyAmount: 2.81,
    oneTimeAmount: 28.12,
    currency: 'USD'
});

function buildActiveYHLearnFromAccessPayload(payment = {}, context = {}) {
    const now = new Date();
    const accessType = sanitizeText(payment.metadata?.accessType || context.accessType || 'one_time').toLowerCase();

    let expiresAt = null;

    if (accessType === 'monthly') {
        const explicitExpiresAt = sanitizeText(context.expiresAt || '');
        const parsedExplicitExpiresAt = explicitExpiresAt
            ? new Date(explicitExpiresAt)
            : null;

        if (
            parsedExplicitExpiresAt &&
            !Number.isNaN(parsedExplicitExpiresAt.getTime())
        ) {
            expiresAt = parsedExplicitExpiresAt;
        } else {
            expiresAt = new Date(now);
            expiresAt.setMonth(expiresAt.getMonth() + 1);
        }
    }

    return {
        active: true,
        status: 'active',
        product: 'academy_learn_from_access',
        name: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
        accessType,
        amountMonthly: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
        amountOneTime: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
        currency: sanitizeText(payment.currency || YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.currency || 'USD').toUpperCase() || 'USD',
        paymentLedgerId: sanitizeText(payment.id),
        paymentStatus: 'paid',
        provider: sanitizeText(context.provider || payment.provider || ''),
        providerPaymentId: sanitizeText(context.providerPaymentId || payment.providerPaymentId || ''),
        providerSubscriptionId: sanitizeText(context.providerSubscriptionId || payment.metadata?.stripeSubscriptionId || ''),
        activatedAt: now.toISOString(),
        approvedAt: now.toISOString(),
        expiresAt: expiresAt ? expiresAt.toISOString() : '',
        verifiedBy: sanitizeText(context.verifiedBy || 'payment-webhook'),
        updatedAt: now.toISOString()
    };
}

function buildActiveYHVerifiedBadgePayload(plan = {}, payment = {}, context = {}) {
    const now = new Date();
    const metadata = payment.metadata && typeof payment.metadata === 'object' ? payment.metadata : {};
    const billingPlan = normalizeYHBadgeBillingPlan(
        context.billingPlan ||
        metadata.billingPlan ||
        metadata.accessType ||
        metadata.billingInterval ||
        'monthly'
    );

    const amount = getYHBadgeBillingAmount(plan, billingPlan);
    const explicitExpiresAt = sanitizeText(context.expiresAt || '');
    const expiresAt =
        billingPlan !== 'lifetime' && explicitExpiresAt
            ? explicitExpiresAt
            : getYHBadgeExpiresAt(billingPlan);

    return {
        active: true,
        status: 'active',
        code: sanitizeText(plan.code),
        division: sanitizeText(plan.division),
        amountMonthly: roundYHMoney(plan.amountMonthly || 0),
        amount,
        currency: sanitizeText(payment.currency || plan.currency || 'USD').toUpperCase() || 'USD',
        interval: getYHBadgeBillingInterval(billingPlan),
        billingPlan,
        lifetimeAccess: billingPlan === 'lifetime',
        asset: sanitizeText(plan.asset),
        paymentLedgerId: sanitizeText(payment.id),
        paymentStatus: 'paid',
        provider: sanitizeText(context.provider || payment.provider || ''),
        providerPaymentId: sanitizeText(context.providerPaymentId || payment.providerPaymentId || ''),
        providerSubscriptionId: sanitizeText(context.providerSubscriptionId || payment.metadata?.providerSubscriptionId || payment.metadata?.stripeSubscriptionId || ''),
        activatedAt: now.toISOString(),
        approvedAt: now.toISOString(),
        expiresAt,
        verifiedBy: sanitizeText(context.verifiedBy || 'payment-webhook'),
        updatedAt: now.toISOString(),
        ...(plan.division === 'academy' ? {
            unlocksLearnFrom: true,
            learnFromAccess: true,
            learnFromAccessCopy: 'Access to Learn From Big Figures and the Greatest Philosophers is unlocked inside the Academy AI Coach.'
        } : {})
    };
}

async function appendYHVerifiedBadgePaymentNotification(
    payerUid = '',
    notification = {}
) {
    const cleanPayerUid =
        sanitizeText(
            payerUid
        );

    if (!cleanPayerUid) {
        return null;
    }

    const current =
        await listServerUserInProductNotifications(
            cleanPayerUid,
            {}
        );

    const nowIso =
        new Date().toISOString();

    const id =
        sanitizeText(
            notification.id ||
            `badge_payment_${Date.now()}`
        );

    const nextNotification = {
        id,
        title:
            sanitizeText(
                notification.title ||
                'Badge payment confirmed'
            ),
        text:
            sanitizeText(
                notification.text ||
                'Your verification badge payment was confirmed.'
            ),
        target:
            sanitizeText(
                notification.target ||
                'profile'
            ),
        targetId:
            sanitizeText(
                notification.targetId ||
                ''
            ),
        color:
            sanitizeText(
                notification.color ||
                'var(--blue)'
            ),
        avatarStr:
            sanitizeText(
                notification.avatarStr ||
                'YH'
            ),
        sourceDivision:
            sanitizeText(
                notification.sourceDivision ||
                ''
            ),
        amount:
            roundYHMoney(
                notification.amount ||
                0
            ),
        currency:
            sanitizeText(
                notification.currency ||
                'USD'
            ).toUpperCase() ||
            'USD',
        createdAt:
            nowIso,
        created_at:
            nowIso,
        isRead:
            false,
        is_read:
            false,
        read:
            false,
        readAt:
            '',
        read_at:
            ''
    };

    const existingNotification =
        current.find(
            (item) =>
                sanitizeText(
                    item?.id
                ) === id
        ) ||
        null;

    const alreadyExists =
        Boolean(
            existingNotification
        );

    /*
     * Duplicate payment webhooks must preserve the
     * persisted notification, especially its read state.
     */
    const persistedNotification =
        existingNotification ||
        nextNotification;

    await userNotificationsSupabaseRepo
        .upsertNotification(
            cleanPayerUid,
            persistedNotification,
            {
                source:
                    'server:payment-notification',
                sourceField:
                    'inProductReviewNotifications'
            }
        );

    if (!alreadyExists) {
        emitRealtimeNotificationV2(
            cleanPayerUid,
            normalizeUserInProductNotification(
                nextNotification
            ),
            'member-system'
        );
    }

    return persistedNotification;
}

async function resolveYHVerifiedBadgePaymentFromWebhook(paymentId = '', trackId = '') {
    const cleanPaymentId = sanitizeText(paymentId);

    if (cleanPaymentId) {
        try {
            const payment = await paymentLedgerRepo.getPaymentRecordById(cleanPaymentId);
            if (sanitizeText(payment.sourceFeature).toLowerCase() === 'verified_badge') {
                return payment;
            }
        } catch (_) {}
    }

    const cleanTrackId = sanitizeText(trackId);

    if (cleanTrackId) {
        const querySnap = await firestore
            .collection('yhPaymentLedger')
            .where('providerPaymentId', '==', cleanTrackId)
            .limit(1)
            .get();

        if (!querySnap.empty) {
            const doc = querySnap.docs[0];
            const data = doc.data() || {};
            const sourceFeature = sanitizeText(data.sourceFeature).toLowerCase();

            if (sourceFeature === 'verified_badge') {
                return {
                    id: doc.id,
                    sourceDivision: sanitizeText(data.sourceDivision),
                    sourceFeature,
                    sourceRecordId: sanitizeText(data.sourceRecordId),
                    payerUid: sanitizeText(data.payerUid),
                    payerEmail: sanitizeText(data.payerEmail).toLowerCase(),
                    payerName: sanitizeText(data.payerName),
                    provider: sanitizeText(data.provider),
                    providerOptions: Array.isArray(data.providerOptions) ? data.providerOptions : ['stripe', 'oxapay', 'manual'],
                    providerPaymentId: sanitizeText(data.providerPaymentId),
                    providerCheckoutUrl: sanitizeText(data.providerCheckoutUrl),
                    providerStatus: sanitizeText(data.providerStatus),
                    amount: Number(data.amount || 0),
                    currency: sanitizeText(data.currency || 'USD').toUpperCase() || 'USD',
                    status: sanitizeText(data.status || 'draft'),
                    paymentMethod: sanitizeText(data.paymentMethod || 'unselected'),
                    platformCommissionAmount: Number(data.platformCommissionAmount || 0),
                    operatorPayoutAmount: Number(data.operatorPayoutAmount || 0),
                    metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : {}
                };
            }
        }
    }

    return null;
}

async function resolveYHLearnFromPaymentFromWebhook(paymentId = '', trackId = '') {
    const cleanPaymentId = sanitizeText(paymentId);

    if (cleanPaymentId) {
        try {
            const payment = await paymentLedgerRepo.getPaymentRecordById(cleanPaymentId);
            if (sanitizeText(payment.sourceFeature).toLowerCase() === 'academy_learn_from_access') {
                return payment;
            }
        } catch (_) {}
    }

    const cleanTrackId = sanitizeText(trackId);

    if (cleanTrackId) {
        const querySnap = await firestore
            .collection('yhPaymentLedger')
            .where('providerPaymentId', '==', cleanTrackId)
            .limit(1)
            .get();

        if (!querySnap.empty) {
            const doc = querySnap.docs[0];
            const data = doc.data() || {};
            const sourceFeature = sanitizeText(data.sourceFeature).toLowerCase();

            if (sourceFeature === 'academy_learn_from_access') {
                return {
                    id: doc.id,
                    sourceDivision: sanitizeText(data.sourceDivision),
                    sourceFeature,
                    sourceRecordId: sanitizeText(data.sourceRecordId),
                    payerUid: sanitizeText(data.payerUid),
                    payerEmail: sanitizeText(data.payerEmail).toLowerCase(),
                    payerName: sanitizeText(data.payerName),
                    provider: sanitizeText(data.provider),
                    providerOptions: Array.isArray(data.providerOptions) ? data.providerOptions : ['stripe', 'oxapay'],
                    providerPaymentId: sanitizeText(data.providerPaymentId),
                    providerCheckoutUrl: sanitizeText(data.providerCheckoutUrl),
                    providerStatus: sanitizeText(data.providerStatus),
                    amount: Number(data.amount || 0),
                    currency: sanitizeText(data.currency || 'USD').toUpperCase() || 'USD',
                    status: sanitizeText(data.status || 'draft'),
                    paymentMethod: sanitizeText(data.paymentMethod || 'unselected'),
                    platformCommissionAmount: Number(data.platformCommissionAmount || 0),
                    operatorPayoutAmount: Number(data.operatorPayoutAmount || 0),
                    metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : {}
                };
            }
        }
    }

    return null;
}

async function forExistingBillingAccount(uid, run, ifMissing = null) {
    if (!uid) return ifMissing;
    return runWithAccountBillingLock({ firestore, uid, waitMs: 2000, run: async () => {
        const account = await yhuUsersSupabaseRepo.getByUid(uid);
        if (!account || account.is_deleted === true ||
            ['deleted', 'disabled', 'deactivated', 'removed', 'archived'].includes(account.account_status)) return ifMissing;
        return run();
    } });
}

async function syncYHVerifiedBadgePaymentStatus(payment = {}, status = 'pending', context = {}) {
    const uid = sanitizeText(payment.payerUid || payment.metadata?.userId || context.userId);
    return forExistingBillingAccount(uid, () => applyYHVerifiedBadgePaymentStatus(payment, status, context));
}

async function applyYHVerifiedBadgePaymentStatus(payment, status, context) {
    const cleanStatus = sanitizeText(status || 'pending').toLowerCase();
    const sourceDivision = normalizeYHVerifiedBadgeDivision(
        payment.sourceDivision ||
        payment.metadata?.badgeDivision ||
        context.badgeDivision
    );

    const plan = getYHVerifiedBadgePlan(sourceDivision);
    if (!plan) return null;

    const payerUid = sanitizeText(payment.payerUid || payment.metadata?.userId || context.userId);
    if (!payerUid) return null;

    // A delayed paid event for the same refunded invoice cannot restore access.
    if (cleanStatus === 'paid' && context.provider === 'stripe') {
        const finalized = await firestore.collection('users').doc(payerUid).get();
        const current = finalized.exists ? finalized.data()?.verificationBadges?.[sourceDivision] : null;
        if (current?.status === 'refunded' && current.paymentLedgerId === payment.id &&
            current.stripeRefundInvoiceId && current.stripeRefundInvoiceId === context.metadata?.stripeInvoiceId) {
            return { payment, badge: current };
        }
    }
    const updatedPayment = context.preservePaymentLedger === true ? payment : await paymentLedgerRepo.upsertPaymentRecord({
        id: sanitizeText(payment.id || context.paymentLedgerId),
        sourceDivision: plan.division,
        sourceFeature: 'verified_badge',
        sourceRecordId: sanitizeText(payment.sourceRecordId || `${payerUid}_${plan.division}`),

        payerUid,
        payerEmail: sanitizeText(payment.payerEmail || payment.metadata?.userEmail || context.userEmail).toLowerCase(),
        payerName: sanitizeText(payment.payerName || payment.metadata?.userName || 'YH Member'),

        provider: sanitizeText(context.provider || payment.provider || 'unselected'),
        providerOptions: ['stripe', 'oxapay', 'manual'],
        providerPaymentId: sanitizeText(context.providerPaymentId || payment.providerPaymentId),
        providerCheckoutUrl: sanitizeText(payment.providerCheckoutUrl),
        providerStatus: sanitizeText(context.providerStatus || payment.providerStatus || cleanStatus),

        status: cleanStatus,
        paymentMethod: sanitizeText(context.paymentMethod || payment.paymentMethod || 'unselected'),

        amount: roundYHMoney(payment.amount || plan.amountMonthly || 0),
        currency: sanitizeText(payment.currency || plan.currency || 'USD').toUpperCase() || 'USD',

        platformCommissionAmount: roundYHMoney(payment.platformCommissionAmount || payment.amount || plan.amountMonthly || 0),
        operatorPayoutAmount: 0,

        metadata: {
            ...(payment.metadata && typeof payment.metadata === 'object' ? payment.metadata : {}),
            badgeDivision: plan.division,
            badgeCode: plan.code,
            badgeAsset: plan.asset,
            badgePublicName: plan.division === 'federation' ? 'Federation Verified Badge' : 'Academy Verified Badge',
            billingInterval: plan.interval,
            userId: payerUid,
            paymentWebhookStatus: cleanStatus,
            ...(context.metadata && typeof context.metadata === 'object' ? context.metadata : {})
        }
    });

    const badgeStatus =
        cleanStatus === 'paid'
            ? 'active'
            : cleanStatus === 'expired' || cleanStatus === 'failed' || cleanStatus === 'cancelled'
                ? cleanStatus
                : 'pending_payment';

    const billingPlan = normalizeYHBadgeBillingPlan(
        context.billingPlan ||
        updatedPayment.metadata?.billingPlan ||
        updatedPayment.metadata?.billingInterval ||
        'monthly'
    );

    const userBadgePayload =
        cleanStatus === 'paid'
            ? buildActiveYHVerifiedBadgePayload(plan, updatedPayment, context)
            : {
                active: false,
                status: badgeStatus,
                code: plan.code,
                division: plan.division,
                amountMonthly: roundYHMoney(updatedPayment.amount || plan.amountMonthly || 0),
                currency: sanitizeText(updatedPayment.currency || plan.currency || 'USD').toUpperCase() || 'USD',
                interval: getYHBadgeBillingInterval(billingPlan),
                billingPlan,
                lifetimeAccess: billingPlan === 'lifetime',
                asset: plan.asset,
                paymentLedgerId: updatedPayment.id,
                paymentStatus: cleanStatus,
                provider: sanitizeText(context.provider || updatedPayment.provider || ''),
                providerPaymentId: sanitizeText(context.providerPaymentId || updatedPayment.providerPaymentId || ''),
                providerSubscriptionId: sanitizeText(
                    context.providerSubscriptionId ||
                    updatedPayment.metadata?.providerSubscriptionId ||
                    updatedPayment.metadata?.stripeSubscriptionId ||
                    ''
                ),
                expiresAt: sanitizeText(context.expiresAt || ''),
                updatedAt: new Date().toISOString()
            };

    const badgeUserRef =
        firestore
            .collection('users')
            .doc(payerUid);

    await badgeUserRef.set({
        verificationBadges: {
            [plan.division]: userBadgePayload
        },
        updatedAt: new Date().toISOString()
    }, { merge: true });

    /*
     * Keep yhu_users aligned for every billing state,
     * not only paid states that create a notification.
     */
    await syncServerYhuUserToSupabase(
        badgeUserRef,
        'payment:verified-badge-status'
    );

    await syncYHVerifiedBadgeStatusToSupabase({
        userId: payerUid,
        userEmail: updatedPayment.payerEmail || payment.payerEmail || payment.metadata?.userEmail || context.userEmail,
        userName: updatedPayment.payerName || payment.payerName || payment.metadata?.userName || 'YH Member',
        division: plan.division,
        badge: userBadgePayload
    });

    if (cleanStatus === 'paid') {
        await appendYHVerifiedBadgePaymentNotification(payerUid, {
            id: `verified_badge_active_${plan.division}_${updatedPayment.id}`,
            title: `${plan.code} badge is now active`,
            text: `Your ${plan.code} verification badge payment was confirmed. The badge is now active on your profile.`,
            target: 'profile',
            targetId: updatedPayment.id,
            color: plan.division === 'federation' ? 'var(--amber)' : 'var(--blue)',
            avatarStr: plan.code,
            sourceDivision: plan.division,
            amount: roundYHMoney(updatedPayment.amount || 0),
            currency: sanitizeText(updatedPayment.currency || 'USD').toUpperCase() || 'USD'
        }).catch(() => null);
    }

    return {
        payment: updatedPayment,
        badge: userBadgePayload,
        payerUid
    };
}

async function syncYHLearnFromAccessPaymentStatus(payment = {}, status = 'pending', context = {}) {
    const uid = sanitizeText(payment.payerUid || payment.metadata?.userId || context.userId);
    return forExistingBillingAccount(uid, () => applyYHLearnFromAccessPaymentStatus(payment, status, context));
}

async function applyYHLearnFromAccessPaymentStatus(payment, status, context) {
    const cleanStatus = sanitizeText(status || 'pending').toLowerCase();
    const payerUid = sanitizeText(payment.payerUid || payment.metadata?.userId || context.userId);

    if (!payerUid) return null;

    const accessType = sanitizeText(payment.metadata?.accessType || context.accessType || 'one_time').toLowerCase();

    const updatedPayment = await paymentLedgerRepo.upsertPaymentRecord({
        id: sanitizeText(payment.id || context.paymentLedgerId),
        sourceDivision: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceDivision,
        sourceFeature: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.sourceFeature,
        sourceRecordId: sanitizeText(payment.sourceRecordId || `${payerUid}_${accessType || 'access'}`),

        payerUid,
        payerEmail: sanitizeText(payment.payerEmail || payment.metadata?.userEmail || context.userEmail).toLowerCase(),
        payerName: sanitizeText(payment.payerName || payment.metadata?.userName || 'YH Member'),

        provider: sanitizeText(context.provider || payment.provider || 'unselected'),
        providerOptions: ['stripe', 'oxapay'],
        providerPaymentId: sanitizeText(context.providerPaymentId || payment.providerPaymentId),
        providerCheckoutUrl: sanitizeText(payment.providerCheckoutUrl),
        providerStatus: sanitizeText(context.providerStatus || payment.providerStatus || cleanStatus),

        status: cleanStatus,
        paymentMethod: sanitizeText(context.paymentMethod || payment.paymentMethod || 'unselected'),

        amount: roundYHMoney(payment.amount || 0),
        currency: sanitizeText(payment.currency || YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.currency || 'USD').toUpperCase() || 'USD',

        platformCommissionAmount: roundYHMoney(payment.platformCommissionAmount || payment.amount || 0),
        operatorPayoutAmount: 0,

        metadata: {
            ...(payment.metadata && typeof payment.metadata === 'object' ? payment.metadata : {}),
            kind: 'academy_learn_from_access',
            product: 'academy_learn_from_access',
            publicName: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
            accessType,
            userId: payerUid,
            paymentWebhookStatus: cleanStatus,
            ...(context.metadata && typeof context.metadata === 'object' ? context.metadata : {})
        }
    });

    const accessStatus =
        cleanStatus === 'paid'
            ? 'active'
            : cleanStatus === 'expired' || cleanStatus === 'failed' || cleanStatus === 'cancelled'
                ? cleanStatus
                : 'pending_payment';

    const accessPayload =
        cleanStatus === 'paid'
            ? buildActiveYHLearnFromAccessPayload(updatedPayment, context)
            : {
                active: false,
                status: accessStatus,
                product: 'academy_learn_from_access',
                name: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.publicName,
                accessType,
                amountMonthly: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.monthlyAmount,
                amountOneTime: YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.oneTimeAmount,
                currency: sanitizeText(updatedPayment.currency || YH_ACADEMY_LEARN_FROM_ACCESS_PLAN.currency || 'USD').toUpperCase() || 'USD',
                paymentLedgerId: updatedPayment.id,
                paymentStatus: cleanStatus,
                provider: sanitizeText(context.provider || updatedPayment.provider || ''),
                providerPaymentId: sanitizeText(context.providerPaymentId || updatedPayment.providerPaymentId || ''),
                providerSubscriptionId: sanitizeText(
                    context.providerSubscriptionId ||
                    updatedPayment.metadata?.stripeSubscriptionId ||
                    ''
                ),
                expiresAt: sanitizeText(context.expiresAt || ''),
                updatedAt: new Date().toISOString()
            };

    const learnFromUserRef =
        firestore
            .collection('users')
            .doc(payerUid);

    await learnFromUserRef.set({
        academyLearnFromAccess: accessPayload,
        updatedAt: new Date().toISOString()
    }, { merge: true });

    /*
     * Failed, expired, and cancelled subscription
     * states must also reach the canonical user mirror.
     */
    await syncServerYhuUserToSupabase(
        learnFromUserRef,
        'payment:academy-learn-from-access'
    );

    if (cleanStatus === 'paid') {
        await appendYHVerifiedBadgePaymentNotification(payerUid, {
            id: `academy_learn_from_active_${updatedPayment.id}`,
            title: 'Academy Learn From unlocked',
            text: 'Your Academy Learn From payment was confirmed. Mentor/personality modes are now unlocked.',
            target: 'academy',
            targetId: updatedPayment.id,
            color: 'var(--blue)',
            avatarStr: 'AI',
            sourceDivision: 'academy',
            amount: roundYHMoney(updatedPayment.amount || 0),
            currency: sanitizeText(updatedPayment.currency || 'USD').toUpperCase() || 'USD'
        }).catch(() => null);
    }

    return {
        payment: updatedPayment,
        access: accessPayload,
        payerUid
    };
}
const mapChatTimestamp = (value) => {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    return value || null;
};

const mapFederationConnectTimestamp = (value) => {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    return value || null;
};

function getLeadMissionOwnerUidFromDoc(docSnap) {
    try {
        return sanitizeText(docSnap?.ref?.parent?.parent?.id || '');
    } catch (_) {
        return '';
    }
}

function normalizeFederationConnectBudgetRange(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    const allowed = new Set([
        'not_sure',
        'under_500',
        '500_1500',
        '1500_5000',
        '5000_plus'
    ]);

    return allowed.has(raw) ? raw : 'not_sure';
}

function normalizeFederationConnectUrgency(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    const allowed = new Set([
        'normal',
        'this_week',
        'urgent',
        'exploring'
    ]);

    return allowed.has(raw) ? raw : 'normal';
}

function normalizeFederationConnectIntroType(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    const allowed = new Set([
        'admin_brokered',
        'operator_intro',
        'contact_package',
        'not_sure'
    ]);

    return allowed.has(raw) ? raw : 'admin_brokered';
}

function buildFederationConnectOpportunityTitle(lead = {}) {
    const role = sanitizeText(
        lead.contactRole ||
        lead.role ||
        lead.contactType ||
        'strategic contact'
    );

    const location = [lead.city, lead.country]
        .map((item) => sanitizeText(item))
        .filter(Boolean)
        .join(', ');

    return formatFederationOpportunityTitle(role, location);
}

function mapFederationConnectOpportunityDoc(docSnap) {
    const lead = docSnap.data() || {};
    const ownerUid = sanitizeText(
        lead.ownerUid ||
        lead.memberId ||
        getLeadMissionOwnerUidFromDoc(docSnap)
    );

    const leadId = sanitizeText(docSnap.id);
    const category = sanitizeText(
        lead.contactType ||
        lead.category ||
        lead.industry ||
        'Strategic Network'
    );

    const contactRole = sanitizeText(
        lead.contactRole ||
        lead.role ||
        category ||
        'Strategic Contact'
    );

    const sellerPriceAmount = Math.max(0, Number(lead.sellerPriceAmount || 0));
    const universeCommissionRate = Math.max(0, Math.min(100, Number(lead.universeCommissionRate || 20)));
    const universeCommissionAmount = sellerPriceAmount > 0
        ? Math.max(0, Number(lead.universeCommissionAmount || ((sellerPriceAmount * universeCommissionRate) / 100)))
        : 0;
    const buyerPriceAmount = sellerPriceAmount > 0
        ? Math.max(0, Number(lead.buyerPriceAmount || (sellerPriceAmount + universeCommissionAmount)))
        : 0;
    const currency = sanitizeText(lead.currency || 'USD').toUpperCase() || 'USD';

    return {
        id: `${ownerUid}_${leadId}`,
        leadId,
        ownerUid,
        title: buildFederationConnectOpportunityTitle(lead),
        category,
        contactRole,
        city: sanitizeText(lead.city),
        country: sanitizeText(lead.country),
        strategicValue: sanitizeText(lead.strategicValue || 'standard'),
        tier: sanitizeText(lead.tier || 'T2'),
        sourceDivision: sanitizeText(lead.sourceDivision || 'academy') || 'academy',
        pipelineStage: sanitizeText(lead.pipelineStage || lead.callOutcome || 'Review'),
        sourceMethod: sanitizeText(lead.sourceMethod || 'Lead Missions'),
        contactType: sanitizeText(lead.contactType || category),
        companyLabel: lead.companyName ? 'Private organization on file' : 'Private organization',
        hasEmail: Boolean(sanitizeText(lead.email)),
        hasPhone: Boolean(sanitizeText(lead.phone)),
        hasDirectContact: Boolean(sanitizeText(lead.email) || sanitizeText(lead.phone)),

        sellerPriceAmount,
        universeCommissionRate,
        universeCommissionAmount,
        buyerPriceAmount,
        currency,
        saleEnabled: lead.saleEnabled === true,
        saleReviewStatus: sanitizeText(
            lead.saleReviewStatus || 'not_listed'
        ),
        saleStatus: sanitizeText(
            lead.saleStatus ||
            lead.federationListingStatus ||
            'not_listed'
        ),
        listingAvailability: sanitizeText(
            lead.listingAvailability || 'lifetime'
        ),
        unlimitedPurchases: lead.unlimitedPurchases !== false,
        purchaseCount: Math.max(
            0,
            Number(lead.purchaseCount || 0)
        ),

        summary: sanitizeText(
            lead.notes ||
            lead.description ||
            'Academy-sourced lead marked as Federation-ready by admin.'
        ).slice(0, 220),
        updatedAt: mapFederationConnectTimestamp(lead.updatedAt || lead.adminNetworkUpdatedAt || lead.createdAt),
        createdAt: mapFederationConnectTimestamp(lead.createdAt)
    };
}


function mapFederationConnectOpportunityCoreRow(row = {}) {
    const lead = row.data && typeof row.data === 'object' ? row.data : {};
    const ownerUid = sanitizeText(
        lead.ownerUid ||
        lead.memberId ||
        row.user_id ||
        ''
    );

    const leadId = sanitizeText(
        row.source_document_id ||
        lead.id ||
        lead.leadId ||
        ''
    );

    const category = sanitizeText(
        lead.contactType ||
        lead.category ||
        lead.industry ||
        'Strategic Network'
    );

    const contactRole = sanitizeText(
        lead.contactRole ||
        lead.role ||
        category ||
        'Strategic Contact'
    );

    const sellerPriceAmount = Math.max(0, Number(lead.sellerPriceAmount || 0));
    const universeCommissionRate = Math.max(0, Math.min(100, Number(lead.universeCommissionRate || 20)));
    const universeCommissionAmount = sellerPriceAmount > 0
        ? Math.max(0, Number(lead.universeCommissionAmount || ((sellerPriceAmount * universeCommissionRate) / 100)))
        : 0;
    const buyerPriceAmount = sellerPriceAmount > 0
        ? Math.max(0, Number(lead.buyerPriceAmount || (sellerPriceAmount + universeCommissionAmount)))
        : 0;
    const currency = sanitizeText(lead.currency || 'USD').toUpperCase() || 'USD';

    return {
        id: `${ownerUid}_${leadId}`,
        leadId,
        ownerUid,
        title: buildFederationConnectOpportunityTitle(lead),
        category,
        contactRole,
        city: sanitizeText(lead.city),
        country: sanitizeText(lead.country),
        strategicValue: sanitizeText(lead.strategicValue || 'standard'),
        tier: sanitizeText(lead.tier || 'T2'),
        sourceDivision: sanitizeText(lead.sourceDivision || 'academy') || 'academy',
        pipelineStage: sanitizeText(lead.pipelineStage || lead.callOutcome || 'Review'),
        sourceMethod: sanitizeText(lead.sourceMethod || 'Lead Missions'),
        contactType: sanitizeText(lead.contactType || category),
        companyLabel: lead.companyName ? 'Private organization on file' : 'Private organization',
        hasEmail: Boolean(sanitizeText(lead.email)),
        hasPhone: Boolean(sanitizeText(lead.phone)),
        hasDirectContact: Boolean(sanitizeText(lead.email) || sanitizeText(lead.phone)),

        sellerPriceAmount,
        universeCommissionRate,
        universeCommissionAmount,
        buyerPriceAmount,
        currency,
        saleEnabled: lead.saleEnabled === true,
        saleReviewStatus: sanitizeText(
            lead.saleReviewStatus || 'not_listed'
        ),
        saleStatus: sanitizeText(
            lead.saleStatus ||
            lead.federationListingStatus ||
            'not_listed'
        ),
        listingAvailability: sanitizeText(
            lead.listingAvailability || 'lifetime'
        ),
        unlimitedPurchases: lead.unlimitedPurchases !== false,
        purchaseCount: Math.max(
            0,
            Number(lead.purchaseCount || 0)
        ),

        summary: sanitizeText(
            lead.notes ||
            lead.description ||
            'Academy-sourced lead marked as Federation-ready by admin.'
        ).slice(0, 220),
        updatedAt: sanitizeText(lead.updatedAt || row.updated_at_source || row.created_at_source || ''),
        createdAt: sanitizeText(lead.createdAt || row.created_at_source || '')
    };
}

async function countSupabaseFederationReadyLeadMissions() {
    const { count, error } = await yhuSupabaseAdmin
        .from('yhu_academy_core_records')
        .select('id', {
            count: 'exact',
            head: true
        })
        .eq(
            'record_type',
            'academyLeadMissions'
        )
        .filter(
            'data->>federationReady',
            'eq',
            'true'
        )
        .filter(
            'data->>saleEnabled',
            'eq',
            'true'
        )
        .filter(
            'data->>saleStatus',
            'eq',
            'listed'
        )
        .filter(
            'data->>saleReviewStatus',
            'eq',
            'approved'
        );

    if (error) {
        throw new Error(
            `Supabase Federation-ready lead count failed: ${error.message}`
        );
    }

    return count || 0;
}

async function listSupabaseFederationConnectOpportunities(limit = 80) {
    const safeLimit = Math.max(1, Math.min(Number(limit || 80), 200));

    const { data, error } = await yhuSupabaseAdmin
        .from('yhu_academy_core_records')
        .select('user_id, source_document_id, data, created_at_source, updated_at_source')
        .eq('record_type', 'academyLeadMissions')
        .filter('data->>federationReady', 'eq', 'true')
        .order('updated_at_source', { ascending: false, nullsFirst: false })
        .limit(safeLimit);

    if (error) {
        throw new Error(`Supabase Federation Connect opportunities failed: ${error.message}`);
    }

    return (Array.isArray(data) ? data : [])
        .map((row) => {
            try {
                return mapFederationConnectOpportunityCoreRow(row);
            } catch (mapError) {
                console.error(
                    'Supabase federation connect opportunity map error:',
                    mapError
                );
                return null;
            }
        })
        .filter((item) => {
            if (!item || !item.leadId || !item.ownerUid) {
                return false;
            }

            const saleStatus =
                sanitizeText(
                    item.saleStatus
                ).toLowerCase();

            const saleReviewStatus =
                sanitizeText(
                    item.saleReviewStatus
                ).toLowerCase();

            return (
                item.saleEnabled === true &&
                item.buyerPriceAmount > 0 &&
                saleStatus === 'listed' &&
                saleReviewStatus === 'approved'
            );
        });
}

function buildFederationLeadAccessGrantId(requesterUid = '', requestId = '') {
    return `fedlead_${sanitizeText(requesterUid)}_${sanitizeText(requestId)}`
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .slice(0, 240);
}

function normalizeFederationPaymentProvider(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    if (raw === 'stripe') return 'stripe';
    if (raw === 'oxapay') return 'oxapay';

    return '';
}

function getFederationPaymentProviderLabel(provider = '') {
    const normalized = normalizeFederationPaymentProvider(provider);

    if (normalized === 'stripe') return 'Stripe';
    if (normalized === 'oxapay') return 'OxaPay';

    return 'Unselected';
}

function getFederationPaymentMethodLabel(provider = '') {
    const normalized = normalizeFederationPaymentProvider(provider);

    if (normalized === 'stripe') return 'card_bank_wallet';
    if (normalized === 'oxapay') return 'crypto';

    return 'unselected';
}

function getOxaPayMerchantApiKey() {
    const key = sanitizeText(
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

function buildFederationLeadPurchaseOrderId(requestId = '') {
    const originalId = sanitizeText(requestId);
    if (!originalId) throw new Error('Federation request ID is required.');
    return 'yh_fl2_' + crypto.createHash('sha256').update(originalId).digest('hex').slice(0, 40);
}

function isCompactFederationOxaPayOrder(orderId = '') {
    return /^yh_fl2_[a-f0-9]{40}$/.test(sanitizeText(orderId));
}

function matchesCompactFederationOxaPayInvoice(snapshot, orderId, trackId) {
    if (!snapshot || !snapshot.exists || !trackId) return false;
    const saved = snapshot.data() || {};
    return sanitizeText(saved.oxapayTrackId) === trackId &&
        sanitizeText(saved.oxapayOrderId) === orderId &&
        buildFederationLeadPurchaseOrderId(snapshot.id) === orderId;
}

function extractFederationRequestIdFromOrderId(orderId = '') {
    const clean = sanitizeText(orderId).toLowerCase();

    if (!clean.startsWith('yh_fedlead_')) return '';

    return sanitizeText(clean.replace(/^yh_fedlead_/, ''));
}

function verifyOxaPayWebhookSignature(rawBody = Buffer.from(''), hmacHeader = '') {
    const merchantKey = getOxaPayMerchantApiKey();
    const expected = crypto
        .createHmac('sha512', merchantKey)
        .update(rawBody)
        .digest('hex');

    const received = sanitizeText(hmacHeader);

    if (!expected || !received) return false;

    try {
        return crypto.timingSafeEqual(
            Buffer.from(expected, 'hex'),
            Buffer.from(received, 'hex')
        );
    } catch (_) {
        return false;
    }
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

function isFederationLeadPurchasePaid(request = {}) {
    const status = sanitizeText(request.status).toLowerCase();
    const paymentStatus = sanitizeText(request.paymentStatus).toLowerCase();

    return (
        status === 'paid' ||
        status === 'intro_delivered' ||
        status === 'completed' ||
        paymentStatus === 'paid'
    );
}

function isFederationSelfPurchase(requesterUid = '', ownerUid = '') {
    const cleanRequesterUid = sanitizeText(requesterUid);
    const cleanOwnerUid = sanitizeText(ownerUid);

    return Boolean(
        cleanRequesterUid &&
        cleanOwnerUid &&
        cleanRequesterUid === cleanOwnerUid
    );
}

function isFederationSelfPurchaseRequest(request = {}, requesterUid = '') {
    return isFederationSelfPurchase(
        requesterUid ||
        request.requesterUid,
        request.ownerUid
    );
}

function mapUnlockedFederationLeadDetails(lead = {}, context = {}) {
    const pricingAmount = Math.max(0, Number(context.pricingAmount || lead.buyerPriceAmount || 0));
    const operatorPayoutAmount = Math.max(0, Number(context.operatorPayoutAmount || lead.sellerPriceAmount || 0));
    const platformCommissionAmount = Math.max(0, Number(context.platformCommissionAmount || lead.universeCommissionAmount || 0));
    const currency = sanitizeText(context.currency || lead.currency || 'USD').toUpperCase() || 'USD';

    return {
        leadId: sanitizeText(context.leadId),
        ownerUid: sanitizeText(context.ownerUid),
        requestId: sanitizeText(context.requestId),

        companyName: sanitizeText(lead.companyName),
        companyWebsite: sanitizeText(lead.companyWebsite),
        contactName: sanitizeText(lead.contactName),
        contactRole: sanitizeText(lead.contactRole),
        contactType: sanitizeText(lead.contactType),
        email: sanitizeText(lead.email).toLowerCase(),
        phone: sanitizeText(lead.phone),
        city: sanitizeText(lead.city),
        country: sanitizeText(lead.country),

        tier: sanitizeText(lead.tier),
        sourceMethod: sanitizeText(lead.sourceMethod),
        pipelineStage: sanitizeText(lead.pipelineStage),
        priority: sanitizeText(lead.priority),
        nextAction: sanitizeText(lead.nextAction),
        channel: sanitizeText(lead.channel),
        callOutcome: sanitizeText(lead.callOutcome),
        interestLevel: sanitizeText(lead.interestLevel),
        rapportLevel: sanitizeText(lead.rapportLevel),
        objection: sanitizeText(lead.objection),
        notes: sanitizeText(lead.notes).slice(0, 2000),
        followUpDueDate: sanitizeText(lead.followUpDueDate),

        pricingAmount,
        operatorPayoutAmount,
        platformCommissionAmount,
        currency,

        unlockedAt:
            mapFederationConnectTimestamp(
                context.unlockedAt ||
                Timestamp.now()
            )
    };
}

async function ensureFederationLeadAccessGrant({
    requestId = '',
    requesterUid = '',
    request = {},
    lead = null,
    paymentRecordId = ''
} = {}) {
    const cleanRequestId =
        sanitizeText(requestId);

    const cleanRequesterUid =
        sanitizeText(requesterUid);

    const ownerUid =
        sanitizeText(request.ownerUid);

    const leadId =
        sanitizeText(request.leadId);

    if (
        !cleanRequestId ||
        !cleanRequesterUid ||
        !ownerUid ||
        !leadId ||
        !lead ||
        typeof lead !== 'object'
    ) {
        return null;
    }

    const grantId =
        buildFederationLeadAccessGrantId(
            cleanRequesterUid,
            cleanRequestId
        );

    const now =
        Timestamp.now();

    const nowIso =
        new Date().toISOString();

    const leadPath =
        `users/${ownerUid}` +
        `/academyLeadMissions/${leadId}`;

    const grantPayload = {
        requestId:
            cleanRequestId,

        requesterUid:
            cleanRequesterUid,

        requesterEmail:
            sanitizeText(
                request.requesterEmail
            ).toLowerCase(),

        requesterName:
            sanitizeText(
                request.requesterName ||
                'Federation Member'
            ),

        ownerUid,
        leadId,
        leadPath,

        sourceDivision:
            'federation',

        sourceFeature:
            'lead_purchase',

        accessStatus:
            'unlocked',

        paymentStatus:
            'paid',

        paymentRecordId:
            sanitizeText(
                paymentRecordId ||
                request.paymentLedgerId ||
                ''
            ),

        federationRequestId:
            cleanRequestId,

        pricingAmount:
            Math.max(
                0,
                Number(
                    request.pricingAmount ||
                    0
                )
            ),

        currency:
            sanitizeText(
                request.currency ||
                'USD'
            ).toUpperCase() ||
            'USD',

        platformCommissionAmount:
            Math.max(
                0,
                Number(
                    request.platformCommissionAmount ||
                    0
                )
            ),

        operatorPayoutAmount:
            Math.max(
                0,
                Number(
                    request.operatorPayoutAmount ||
                    0
                )
            ),

        unlockedAt:
            now,

        updatedAt:
            now,

        createdAt:
            now
    };

    const grantRef =
        firestore
            .collection(
                'federationLeadAccessGrants'
            )
            .doc(grantId);

    const existingGrant =
        await grantRef.get();

    const existingGrantData =
        existingGrant.exists
            ? (
                existingGrant.data() ||
                {}
            )
            : {};

    const firstUnlockedAt =
        existingGrantData.unlockedAt ||
        request.leadUnlockedAt ||
        now;

    const firstCreatedAt =
        existingGrantData.createdAt ||
        now;

    await grantRef.set(
        {
            ...grantPayload,

            /*
             * Access creation timestamps are immutable.
             * Re-reading an already-unlocked lead must
             * not look like a new unlock.
             */
            unlockedAt:
                firstUnlockedAt,

            createdAt:
                firstCreatedAt,

            updatedAt:
                now
        },
        {
            merge: true
        }
    );

    await firestore
        .collection(
            'federationConnectionRequests'
        )
        .doc(cleanRequestId)
        .set(
            {
                leadAccessGrantId:
                    grantId,

                leadAccessStatus:
                    'unlocked',

                leadUnlockedAt:
                    firstUnlockedAt,

                updatedAt:
                    now
            },
            {
                merge: true
            }
        );

    /*
     * Supabase Academy core is authoritative.
     * Increment only for a newly-created access grant,
     * making repeated unlock calls idempotent.
     */
    if (!existingGrant.exists) {
        await academyFirestoreRepo
            .markLeadMissionPurchasedV1(
                ownerUid,
                leadId,
                {
                    purchasedAt:
                        nowIso,

                    incrementPurchaseCount:
                        true
                }
            );
    }

    /*
     * Firestore is now compatibility-only for older
     * readers. Never require this mirror to exist.
     */
    try {
        const legacyLeadRef =
            firestore
                .collection('users')
                .doc(ownerUid)
                .collection(
                    'academyLeadMissions'
                )
                .doc(leadId);

        const legacyLeadSnap =
            await legacyLeadRef.get();

        if (legacyLeadSnap.exists) {
            await legacyLeadRef.set(
                {
                    saleStatus:
                        'listed',

                    federationListingStatus:
                        'listed',

                    listingAvailability:
                        'lifetime',

                    unlimitedPurchases:
                        true,

                    lastPurchasedAt:
                        now,

                    updatedAt:
                        now,

                    ...(
                        !existingGrant.exists
                            ? {
                                purchaseCount:
                                    FieldValue
                                        .increment(1)
                            }
                            : {}
                    )
                },
                {
                    merge: true
                }
            );
        }
    } catch (error) {
        console.warn(
            'Federation lead Firestore purchase mirror skipped:',
            error?.message ||
            error
        );
    }

    const nextSnap =
        await grantRef.get();

    const grant =
        nextSnap.data() ||
        {};

    const grantRecord =
        federationConnectSupabaseRepo.buildFederationPayload({
            sourceCollectionPath:
                'federationLeadAccessGrants',
            sourceDocumentId:
                grantId,
            sourceDocumentPath:
                `federationLeadAccessGrants/${grantId}`,
            data: {
                ...grant,
                id: grantId
            }
        });

    await federationConnectSupabaseRepo.upsertFederationRecord(
        grantRecord
    );

    const updatedRequestSnap =
        await firestore
            .collection('federationConnectionRequests')
            .doc(cleanRequestId)
            .get();

    if (!updatedRequestSnap.exists) {
        throw new Error(
            'Federation request disappeared during lead access sync.'
        );
    }

    const syncedRequestRecord =
        await syncFederationConnectionRequestToSupabaseRecord(
            cleanRequestId,
            {
                ...updatedRequestSnap.data(),
                id: cleanRequestId
            },
            {
                source: 'federation-lead-access-grant'
            }
        );

    if (!syncedRequestRecord) {
        throw new Error(
            'Federation lead access request Supabase sync failed.'
        );
    }

    return {
        id:
            grantId,

        requestId:
            sanitizeText(
                grant.requestId
            ),

        ownerUid:
            sanitizeText(
                grant.ownerUid
            ),

        leadId:
            sanitizeText(
                grant.leadId
            ),

        requesterUid:
            sanitizeText(
                grant.requesterUid
            ),

        accessStatus:
            sanitizeText(
                grant.accessStatus ||
                'unlocked'
            ),

        paymentStatus:
            sanitizeText(
                grant.paymentStatus ||
                'paid'
            ),

        unlockedAt:
            mapFederationConnectTimestamp(
                grant.unlockedAt
            ),

        updatedAt:
            mapFederationConnectTimestamp(
                grant.updatedAt
            )
    };
}

const AUTH_COOKIE_NAME = 'yh_auth_token';

let yhStripeClient = null;

function getStripeClient() {
    const secretKey = sanitizeText(process.env.STRIPE_SECRET_KEY);

    if (!secretKey) {
        const error = new Error('STRIPE_SECRET_KEY is not configured.');
        error.statusCode = 503;
        throw error;
    }

    if (!yhStripeClient) {
        const Stripe = require('stripe');
        yhStripeClient = new Stripe(secretKey);
    }

    return yhStripeClient;
}

function resolvePublicBaseUrl(req = null) {
    const envBase = sanitizeText(
        process.env.PUBLIC_BASE_URL ||
        process.env.APP_BASE_URL ||
        process.env.BASE_URL
    ).replace(/\/+$/, '');

    if (envBase) return envBase;

    const protocol = sanitizeText(req?.headers?.['x-forwarded-proto'] || req?.protocol || 'http').split(',')[0];
    const host = sanitizeText(req?.headers?.['x-forwarded-host'] || req?.headers?.host || 'localhost:3000').split(',')[0];

    return `${protocol}://${host}`.replace(/\/+$/, '');
}

function isStripeZeroDecimalCurrency(currency = 'USD') {
    const zeroDecimalCurrencies = new Set([
        'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW',
        'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF',
        'XOF', 'XPF'
    ]);

    return zeroDecimalCurrencies.has(String(currency || '').trim().toUpperCase());
}

function toStripeMinorUnit(amount = 0, currency = 'USD') {
    const numeric = Number(amount || 0);

    if (!Number.isFinite(numeric) || numeric <= 0) return 0;

    return isStripeZeroDecimalCurrency(currency)
        ? Math.round(numeric)
        : Math.round(numeric * 100);
}

function isFederationPaidStatus(value = '') {
    const clean = sanitizeText(value).toLowerCase();
    return clean === 'paid' || clean === 'completed' || clean === 'intro_delivered';
}

const FEDERATION_PAID_CONNECTION_INFLUENCE_POINTS_V1 = 5;

async function recordVerifiedFederationPaidConnectionInfluenceV1(
    request = {},
    context = {}
) {
    const requestId =
        sanitizeText(
            request.id ||
            context.requestId
        );

    const requesterUid =
        sanitizeText(
            request.requesterUid ||
            context.requesterUid
        );

    if (
        !requestId ||
        !requesterUid
    ) {
        return null;
    }

    const provider =
        sanitizeText(
            context.provider ||
            request.selectedPaymentProvider ||
            request.paymentProviderLabel ||
            'payment-webhook'
        ).toLowerCase();

    const opportunityTitle =
        sanitizeText(
            request.opportunityTitle ||
            request.title ||
            'Federation paid connection'
        ).slice(0, 220);

    const region =
        sanitizeText(
            request.region ||
            request.country ||
            'Federation'
        ) ||
        'Federation';

    const influenceResult =
        await federationInfluenceSupabaseRepo
            .recordVerifiedEventOnce({
                userId:
                    requesterUid,

                eventType:
                    'paid_connection_confirmed',

                sourceType:
                    'federation_connection_request',

                sourceId:
                    requestId,

                beneficiaryRole:
                    'requester',

                influencePoints:
                    FEDERATION_PAID_CONNECTION_INFLUENCE_POINTS_V1,

                region,

                verifiedBy:
                    `${provider || 'payment'}-webhook`,

                verifiedSource:
                    'federation_paid_connection_payment_v1',

                occurredAt:
                    new Date().toISOString(),

                metadata: {
                    requestId,
                    requesterUid,
                    opportunityTitle,
                    provider,

                    paymentLedgerId:
                        sanitizeText(
                            request.paymentLedgerId ||
                            context.paymentLedgerId
                        ),

                    paymentStatus:
                        sanitizeText(
                            request.paymentStatus ||
                            request.status ||
                            'paid'
                        ).toLowerCase(),

                    paymentMethod:
                        sanitizeText(
                            request.paymentMethod ||
                            context.paymentMethod
                        ),

                    sourcePaymentMode:
                        sanitizeText(
                            request.sourcePaymentMode ||
                            context.sourcePaymentMode ||
                            'paid_intro'
                        ),

                    amount:
                        Math.max(
                            0,
                            Number(
                                request.pricingAmount ||
                                request.dealPackage?.pricingAmount ||
                                context.amount ||
                                0
                            ) || 0
                        ),

                    currency:
                        sanitizeText(
                            request.currency ||
                            request.dealPackage?.currency ||
                            context.currency ||
                            'USD'
                        ).toUpperCase() ||
                        'USD'
                }
            });

    const event =
        influenceResult?.event &&
        typeof influenceResult.event === 'object'
            ? influenceResult.event
            : {};

    const influencePoints =
        Number.isFinite(
            Number(
                event.influencePoints
            )
        )
            ? Number(
                event.influencePoints
            )
            : FEDERATION_PAID_CONNECTION_INFLUENCE_POINTS_V1;

    const notificationText =
        `Payment for "${opportunityTitle}" was verified. ` +
        `+${influencePoints} Federation Influence has been added.`;

    const notificationId =
        `federation_influence_paid_connection_${requestId}`;

    const existingNotifications =
        await userNotificationsSupabaseRepo
            .listUserNotifications(
                requesterUid,
                {
                    sourceField:
                        'inProductReviewNotifications',

                    limit: 80
                }
            );

    const existingNotification =
        existingNotifications.find(
            (item) =>
                sanitizeText(
                    item?.id
                ) === notificationId
        ) ||
        null;

    /*
     * Webhook retries must not reset an already-read
     * notification back to unread.
     */
    const notification =
        existingNotification ||
        await userNotificationsSupabaseRepo
            .upsertNotification(
                requesterUid,
                {
                    id:
                        notificationId,

                    title:
                        'Federation Influence awarded',

                    text:
                        notificationText,

                    message:
                        notificationText,

                    body:
                        notificationText,

                    target:
                        'federation-requests',

                    targetType:
                        'federation-requests',

                    target_type:
                        'federation-requests',

                    targetId:
                        requestId,

                    target_id:
                        requestId,

                    color:
                        'var(--amber)',

                    avatarStr:
                        'F',

                    initial:
                        'F',

                    source:
                        'federation-influence',

                    notificationType:
                        'federation-influence-award',

                    applicationField:
                        'federationConnectionRequest',

                    applicationStatus:
                        'paid',

                    influencePoints,

                    influenceEventKey:
                        sanitizeText(
                            event.eventKey
                        ),

                    provider,
                    region,

                    isRead: false,
                    is_read: false,
                    read: false,

                    createdAt:
                        sanitizeText(
                            event.occurredAt ||
                            event.createdAt
                        ) ||
                        new Date().toISOString()
                },
                {
                    source:
                        'payment:federation-paid-connection',

                    sourceField:
                        'inProductReviewNotifications'
                }
            );

    return {
        requesterUid,
        influenceResult,
        notification
    };
}

async function syncStripePaidFederationRequestToAcademyEconomy(
    request = {},
    action = 'stripe_checkout_completed'
) {
    try {
        const requestId =
            sanitizeText(
                request.id
            );

        const ownerUid =
            sanitizeText(
                request.ownerUid
            );

        const leadId =
            sanitizeText(
                request.leadId
            );

        if (
            !requestId ||
            !ownerUid ||
            !leadId
        ) {
            return false;
        }

        const lead =
            await academyFirestoreRepo
                .getLeadMissionLeadById(
                    ownerUid,
                    leadId
                );

        if (!lead) {
            return false;
        }

        const nowIsoValue =
            new Date()
                .toISOString();

        const pricingAmount =
            Math.max(
                0,
                Number(
                    request.pricingAmount ||
                    request.dealPackage
                        ?.pricingAmount ||
                    0
                )
            );

        const platformCommissionRate =
            Math.max(
                0,
                Math.min(
                    100,
                    Number(
                        request.platformCommissionRate ||
                        request.dealPackage
                            ?.platformCommissionRate ||
                        0
                    )
                )
            );

        const platformCommissionAmount =
            Math.max(
                0,
                Number(
                    request.platformCommissionAmount ||
                    request.dealPackage
                        ?.platformCommissionAmount ||
                    0
                )
            );

        const operatorPayoutAmount =
            Math.max(
                0,
                Number(
                    request.operatorPayoutAmount ||
                    request.dealPackage
                        ?.operatorPayoutAmount ||
                    0
                )
            );

        const currency =
            sanitizeText(
                request.currency ||
                request.dealPackage
                    ?.currency ||
                'USD'
            )
                .toUpperCase() ||
            'USD';

        const mirrorId =
            `fedreq_${requestId}`;

        const adminNote =
            sanitizeText(
                request.dealNotes ||
                `Stripe payment confirmed for Federation paid introduction via ${action}.`
            ).slice(0, 900);

        const dealPayload = {
            leadId,

            federationRequestId:
                requestId,

            title:
                sanitizeText(
                    request.opportunityTitle ||
                    'Federation paid introduction'
                ),

            opportunityTitle:
                sanitizeText(
                    request.opportunityTitle ||
                    'Federation paid introduction'
                ),

            dealType:
                'federation_paid_introduction',

            status:
                'paid',

            dealStatus:
                'paid',

            grossValue:
                pricingAmount,

            amount:
                pricingAmount,

            currency,

            platformCommissionRate,
            platformCommissionAmount,
            operatorPayoutAmount,

            paymentStatus:
                'paid',

            payoutStatus:
                'approved',

            commissionStatus:
                'earned',

            stripeCheckoutSessionId:
                sanitizeText(
                    request.stripeCheckoutSessionId
                ),

            stripePaymentIntentId:
                sanitizeText(
                    request.stripePaymentIntentId
                ),

            operatorVisibleNote:
                adminNote,

            sourceDivision:
                'federation',

            sourceFeature:
                'connect',

            sourceRecordId:
                requestId,

            updatedAt:
                nowIsoValue
        };

        const payoutPayload = {
            leadId,

            federationRequestId:
                requestId,

            title:
                sanitizeText(
                    request.opportunityTitle ||
                    'Federation paid introduction payout'
                ),

            basisType:
                'federation_paid_introduction',

            amount:
                operatorPayoutAmount,

            payoutAmount:
                operatorPayoutAmount,

            currency,

            status:
                'approved',

            payoutStatus:
                'approved',

            adminNote,

            sourceDivision:
                'federation',

            sourceFeature:
                'connect',

            sourceRecordId:
                requestId,

            dealGrossValue:
                pricingAmount,

            platformCommissionRate,
            platformCommissionAmount,

            paymentStatus:
                'paid',

            commissionStatus:
                'earned',

            stripeCheckoutSessionId:
                sanitizeText(
                    request.stripeCheckoutSessionId
                ),

            stripePaymentIntentId:
                sanitizeText(
                    request.stripePaymentIntentId
                ),

            approvedAt:
                nowIsoValue,

            updatedAt:
                nowIsoValue
        };

        /*
         * Supabase core is authoritative. These writes
         * complete before any legacy Firestore mirror.
         */
        await academyFirestoreRepo
            .upsertLeadMissionDealV2(
                ownerUid,
                mirrorId,
                dealPayload
            );

        if (
            operatorPayoutAmount > 0 ||
            pricingAmount > 0
        ) {
            await academyFirestoreRepo
                .upsertLeadMissionPayoutV2(
                    ownerUid,
                    mirrorId,
                    payoutPayload
                );
        }

        await academyFirestoreRepo
            .updateLeadMissionLead(
                ownerUid,
                leadId,
                {
                    federationRequestId:
                        requestId,

                    lastFederationRequestStatus:
                        'paid',

                    lastFederationDealStatus:
                        'paid',

                    lastFederationDealValue:
                        pricingAmount,

                    lastFederationOperatorPayout:
                        operatorPayoutAmount,

                    lastFederationPaymentStatus:
                        'paid',

                    lastFederationEconomySyncedAt:
                        nowIsoValue
                }
            );

        /*
         * Firestore remains a best-effort compatibility
         * mirror for older admin/economy readers only.
         */
        try {
            const now =
                Timestamp.now();

            const userRef =
                firestore
                    .collection('users')
                    .doc(ownerUid);

            const legacyLeadRef =
                userRef
                    .collection(
                        'academyLeadMissions'
                    )
                    .doc(leadId);

            const dealRef =
                userRef
                    .collection(
                        'academyLeadDeals'
                    )
                    .doc(mirrorId);

            const payoutRef =
                userRef
                    .collection(
                        'academyLeadPayouts'
                    )
                    .doc(mirrorId);

            const [
                legacyLeadSnap,
                dealSnap,
                payoutSnap
            ] = await Promise.all([
                legacyLeadRef.get(),
                dealRef.get(),
                payoutRef.get()
            ]);

            await dealRef.set({
                ...dealPayload,

                ...(dealSnap.exists
                    ? {}
                    : {
                        createdAt:
                            now
                    }),

                updatedAt:
                    now
            }, {
                merge: true
            });

            if (
                operatorPayoutAmount > 0 ||
                pricingAmount > 0
            ) {
                await payoutRef.set({
                    ...payoutPayload,

                    ...(payoutSnap.exists
                        ? {}
                        : {
                            createdAt:
                                now
                        }),

                    approvedAt:
                        now,

                    updatedAt:
                        now
                }, {
                    merge: true
                });
            }

            if (legacyLeadSnap.exists) {
                await legacyLeadRef.set({
                    federationRequestId:
                        requestId,

                    lastFederationRequestStatus:
                        'paid',

                    lastFederationDealStatus:
                        'paid',

                    lastFederationDealValue:
                        pricingAmount,

                    lastFederationOperatorPayout:
                        operatorPayoutAmount,

                    lastFederationPaymentStatus:
                        'paid',

                    lastFederationEconomySyncedAt:
                        now,

                    updatedAt:
                        now
                }, {
                    merge: true
                });
            }
        } catch (legacyMirrorError) {
            console.warn(
                'Academy economy Firestore compatibility mirror skipped:',
                legacyMirrorError?.message ||
                legacyMirrorError
            );
        }

        return true;
    } catch (error) {
        console.error(
            'sync stripe paid federation request to Academy Supabase economy error:',
            error
        );

        return false;
    }
}


function parseCookieHeader(raw = '') {
    const out = {};

    String(raw || '')
        .split(';')
        .forEach((part) => {
            const idx =
                part.indexOf('=');

            if (idx === -1) {
                return;
            }

            const key =
                part
                    .slice(0, idx)
                    .trim();

            const value =
                part
                    .slice(idx + 1)
                    .trim();

            if (!key) {
                return;
            }

            try {
                out[key] =
                    decodeURIComponent(
                        value
                    );
            } catch (_) {
                /*
                 * Malformed %-encoding must not
                 * crash a Socket.IO handshake.
                 */
                out[key] = value;
            }
        });

    return out;
}

function getSocketToken(socket) {
    const handshakeToken = sanitizeText(socket.handshake?.auth?.token);
    if (handshakeToken) return handshakeToken;

    const cookies = parseCookieHeader(socket.handshake?.headers?.cookie || '');
    return sanitizeText(cookies[AUTH_COOKIE_NAME]);
}

function normalizeServerAuthStatus(value = '') {
    return sanitizeText(value)
        .toLowerCase()
        .replace(/\s+/g, '_');
}

function normalizeServerAuthSessionVersion(
    value
) {
    const parsed =
        Number(value);

    return Number.isFinite(parsed)
        ? Math.max(
            0,
            Math.trunc(parsed)
        )
        : 0;
}

function getServerObjectValue(value) {
    return (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value)
    )
        ? value
        : {};
}

function getServerSupabaseAuthUser(row = {}) {
    if (
        !row ||
        typeof row !== 'object'
    ) {
        return {};
    }

    const rawData =
        getServerObjectValue(
            row.raw_data
        );

    const data =
        getServerObjectValue(
            row.data
        );

    const publicMeta =
        getServerObjectValue(
            row.public_meta
        );

    const merged = {
        ...row,
        ...rawData,
        ...data,
        ...publicMeta
    };

    return {
        ...merged,

        accountStatus:
            sanitizeText(
                row.account_status ||
                merged.accountStatus ||
                merged.userStatus ||
                merged.status ||
                ''
            ),

        isDeleted:
            (
                row.is_deleted === true ||
                merged.isDeleted === true
            ),

        authSessionVersion:
            (
                merged.authSessionVersion !==
                    undefined &&
                merged.authSessionVersion !==
                    null
            )
                ? merged.authSessionVersion
                : 0,

        email:
            sanitizeText(
                row.email ||
                merged.email ||
                merged.emailLower ||
                merged.userEmail ||
                ''
            ),

        username:
            sanitizeText(
                row.username ||
                merged.username ||
                merged.userName ||
                merged.handle ||
                ''
            ),

        fullName:
            sanitizeText(
                row.full_name ||
                merged.fullName ||
                merged.displayName ||
                merged.name ||
                ''
            )
    };
}

function isDeletedServerAccountRecord(userData = {}) {
    if (!userData || typeof userData !== 'object') return false;

    const status = normalizeServerAuthStatus(userData.accountStatus || userData.userStatus || userData.status || '');
    const deletionStatus = normalizeServerAuthStatus(userData.deletionStatus || userData.deleteStatus || '');

    return (
        userData.deleted === true ||
        userData.isDeleted === true ||
        userData.accountDeleted === true ||
        userData.isAccountDeleted === true ||
        userData.disabled === true ||
        userData.isDisabled === true ||
        Boolean(userData.deletedAt || userData.accountDeletedAt || userData.disabledAt) ||
        ['deleted', 'disabled', 'deactivated', 'removed', 'archived'].includes(status) ||
        ['deleted', 'soft_deleted', 'hard_deleted', 'disabled', 'deactivated'].includes(deletionStatus)
    );
}

async function resolveActiveServerAuthUserFromToken(token = '', options = {}) {
    const cleanToken = sanitizeText(token);
    if (!cleanToken) return null;

    try {
        const verified = jwt.verify(cleanToken, process.env.JWT_SECRET);
        const uid = sanitizeText(verified?.id || verified?.uid || verified?.firebaseUid);

        if (!require('./backend/services/yhuBillingQaPreviewPreflight.cjs').qaPreviewTesterAllowed(uid)) return null;
        if (uid.startsWith('yhus-')) {
            const sessionCheck = app.locals.yhuCheckSealedAccountSession;
            try {
                if (typeof sessionCheck !== 'function') throw new Error('Private auth unavailable.');
                const state = await sessionCheck(uid, normalizeServerAuthSessionVersion(verified?.authSessionVersion));
                if (state !== 'active') return null;
            } catch (_) {
                if (options.propagateIdentityErrors === true) {
                    throw Object.assign(new Error('Private identity verification unavailable.'), {yhuIdentityLookupFailed:true});
                }
                return null;
            }
        }

        if (uid === 'local-superdev') {
            return {
                id: uid,
                firebaseUid: uid,
                email: sanitizeText(verified?.email).toLowerCase(),
                username: sanitizeText(verified?.username),
                name: sanitizeText(verified?.name || verified?.username || 'Hustler')
            };
        }

        let userRow;

        try {
            userRow = await yhuUsersSupabaseRepo.getByUid(uid);
        } catch (lookupError) {
            if (options.propagateIdentityErrors === true) {
                lookupError.yhuIdentityLookupFailed = true;
                throw lookupError;
            }

            return null;
        }

        if (!userRow) {
            if (options.propagateIdentityErrors === true) {
                const missingError = new Error('YHU identity mirror not found.');
                missingError.yhuIdentityMissing = true;
                throw missingError;
            }

            return null;
        }

        const userData =
            getServerSupabaseAuthUser(
                userRow
            );

        if (
            isDeletedServerAccountRecord(
                userData
            )
        ) {
            return null;
        }

        /*
         * Keep direct-server routes and Socket.IO
         * aligned with middlewares/auth.js.
         *
         * A password change increments the stored
         * authSessionVersion, immediately invalidating
         * every previously-issued token.
         */
        const tokenAuthSessionVersion =
            normalizeServerAuthSessionVersion(
                verified?.authSessionVersion
            );

        const userAuthSessionVersion =
            normalizeServerAuthSessionVersion(
                userData.authSessionVersion
            );

        if (
            tokenAuthSessionVersion !==
            userAuthSessionVersion
        ) {
            return null;
        }

        return {
            id: uid,
            firebaseUid: uid,
            email: sanitizeText(userData.email || verified?.email).toLowerCase(),
            username: sanitizeText(userData.username || verified?.username),
            name: sanitizeText(
                userData.fullName ||
                userData.displayName ||
                userData.name ||
                verified?.name ||
                userData.username ||
                verified?.username ||
                'Hustler'
            )
        };
    } catch (error) {
        if (options.propagateIdentityErrors === true &&
            (error?.yhuIdentityLookupFailed === true || error?.yhuIdentityMissing === true)) {
            throw error;
        }

        return null;
    }
}

async function verifySocketUser(socket) {
    const token = getSocketToken(socket);
    return resolveActiveServerAuthUserFromToken(token);
}
function getRequestToken(req) {
    const authHeader = sanitizeText(req.headers?.authorization || '');
    if (authHeader.toLowerCase().startsWith('bearer ')) {
        return sanitizeText(authHeader.slice(7));
    }

    const headerToken = sanitizeText(req.headers?.['x-auth-token'] || '');
    if (headerToken) return headerToken;

    const cookies = parseCookieHeader(req.headers?.cookie || '');
    return sanitizeText(cookies[AUTH_COOKIE_NAME]);
}

async function verifyRequestUser(req) {
    const token = getRequestToken(req);
    return resolveActiveServerAuthUserFromToken(token, {
        propagateIdentityErrors: true
    });
}

function buildExpiredServerAuthCookie() {
    const cookieParts = [
        `${AUTH_COOKIE_NAME}=`,
        'HttpOnly',
        'Path=/',
        'SameSite=Strict',
        'Max-Age=0'
    ];

    if (process.env.NODE_ENV === 'production') {
        cookieParts.push('Secure');
    }

    return cookieParts.join('; ');
}

async function requireApiUser(req, res, next) {
    let user;

    try {
        user = await verifyRequestUser(req);
    } catch (error) {
        console.error('YHU API identity verification failed:', error?.message || error);

        const missingIdentity = error?.yhuIdentityMissing === true;

        return res.status(missingIdentity ? 409 : 503).json({
            success: false,
            retryable: !missingIdentity,
            code: missingIdentity
                ? 'yhu_identity_sync_required'
                : 'yhu_auth_lookup_unavailable',
            message: missingIdentity
                ? 'Your account identity needs synchronization. Please contact support.'
                : 'Account verification is temporarily unavailable. Please try again.'
        });
    }

    if (!user?.id) {
        res.setHeader('Set-Cookie', buildExpiredServerAuthCookie());

        return res.status(401).json({
            success: false,
            accountDeleted: true,
            registrationRequired: true,
            message: 'Unauthorized or deleted account.'
        });
    }

    req.user = user;

    if (user.id !== 'local-superdev') {
        yhuUsersSupabaseRepo.patchByUid(
            user.id,
            {
                lastSeenAt: new Date().toISOString()
            },
            {
                source: 'requireApiUser'
            }
        ).catch((patchError) => {
            console.error(
                'YHU Supabase auth activity patch error:',
                patchError?.message || patchError
            );
        });
    }

    return next();
}

// YHU_PRODUCTION_SAFE_LOCAL_SUPERDEV_GATE_V1
let isLocalSuperdevIdentity = () => false;

if (process.env.NODE_ENV !== 'production') {
    try {
        const localHelper = require('./backend/services/localSuperdevAccess');
        if (typeof localHelper.isLocalSuperdevIdentity === 'function') {
            isLocalSuperdevIdentity = localHelper.isLocalSuperdevIdentity;
        }
    } catch (error) {
        const optionalHelperMissing =
            error?.code === 'MODULE_NOT_FOUND' &&
            String(error.message || '').includes('localSuperdevAccess');

        if (!optionalHelperMissing) throw error;
    }
}

function getLocalSuperdevDisplayName(identity = {}) {
    return sanitizeText(
        identity.name ||
        identity.fullName ||
        identity.displayName ||
        process.env.LOCAL_SUPERDEV_NAME ||
        'Local Superdev'
    ) || 'Local Superdev';
}

function buildLocalSuperdevDivisionOverride(division = 'academy') {
    const cleanDivision = sanitizeText(division || 'academy').toLowerCase();

    return {
        active: true,
        unlocked: true,
        source: 'local-superdev',
        reason: 'Local Superdev account has automatic local development access.',
        division: cleanDivision,
        grantedAt: new Date().toISOString()
    };
}

function buildLocalSuperdevApplicationSnapshot({
    division = 'academy',
    userId = '',
    identity = {}
} = {}) {
    const cleanDivision = sanitizeText(division || 'academy').toLowerCase();
    const displayName = getLocalSuperdevDisplayName(identity);
    const email = sanitizeText(identity.email || process.env.LOCAL_SUPERDEV_EMAIL).toLowerCase();
    const username = sanitizeText(identity.username || process.env.LOCAL_SUPERDEV_USERNAME);

    return {
        id: `local-superdev-${cleanDivision}-application`,
        userId: sanitizeText(userId || identity.id || identity.firebaseUid || 'local-superdev'),
        fullName: displayName,
        name: displayName,
        email,
        username,
        status: 'approved',
        applicationStatus: 'approved',
        membershipStatus: 'approved',
        source: 'local-superdev',
        reviewedBy: 'local-dev-system',
        reviewedAt: new Date().toISOString(),
        submittedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
}

function buildLocalSuperdevMemberSnapshot({
    division = 'academy',
    userId = '',
    identity = {}
} = {}) {
    const cleanDivision = sanitizeText(division || 'academy').toLowerCase();
    const displayName = getLocalSuperdevDisplayName(identity);
    const email = sanitizeText(identity.email || process.env.LOCAL_SUPERDEV_EMAIL).toLowerCase();
    const username = sanitizeText(identity.username || process.env.LOCAL_SUPERDEV_USERNAME);

    return {
        id: sanitizeText(userId || identity.id || identity.firebaseUid || 'local-superdev'),
        userId: sanitizeText(userId || identity.id || identity.firebaseUid || 'local-superdev'),
        email,
        emailLower: email,
        username,
        name: displayName,
        fullName: displayName,
        displayName,
        role: 'Local Superdev',
        badge: 'Local Dev',
        category: cleanDivision === 'federation' ? 'Strategic Operator' : cleanDivision === 'plaza' ? 'Plaza Member' : 'Academy Member',
        country: 'Local',
        city: 'Development',
        company: 'YH Universe',
        description: 'Local Superdev account with automatic development access.',
        divisions: [
            cleanDivision === 'federation'
                ? 'Federation'
                : cleanDivision === 'plaza'
                    ? 'Plaza'
                    : 'Academy'
        ],
        status: 'Active',
        approvedAt: new Date().toISOString(),
        source: 'local-superdev',
        referralCode: 'YHF-SUPERDEV-LOCAL'
    };
}
function getAcademyVoiceSignalingRoom(roomId = '') {
    return `academy-voice:${sanitizeText(roomId)}`;
}

async function canUserAccessLiveRoom(userId, roomId) {
    const cleanUserId = sanitizeText(userId);
    const cleanRoomId = sanitizeText(roomId);

    if (!cleanUserId || !cleanRoomId) return false;

    const canAccessRoomPayload = (room = {}) => {
        const status = sanitizeText(room.status || 'live').toLowerCase();

        if (status !== 'live') return false;
        if (room.ended_at || room.endedAt) return false;

        const startedAt = sanitizeText(room.created_at || room.createdAt || room.started_at || room.startedAt || '');
        const startedMs = startedAt ? Date.parse(startedAt) : 0;

        if (Number.isFinite(startedMs) && startedMs > 0) {
            const maxAgeMs = 24 * 60 * 60 * 1000;
            if (Date.now() - startedMs >= maxAgeMs) return false;
        }

        const participantIds = Array.isArray(room.participant_ids || room.participantIds)
            ? (room.participant_ids || room.participantIds).map((value) => String(value)).filter(Boolean)
            : [];

        const hostUserId = sanitizeText(
            room.host_user_id ||
            room.hostUserId ||
            room.created_by_user_id ||
            room.creator_user_id ||
            room.owner_user_id ||
            ''
        );

        if (hostUserId && hostUserId === cleanUserId) return true;

        return participantIds.includes(String(cleanUserId));
    };

    try {
        if (
            realtimeSupabaseRepo &&
            typeof realtimeSupabaseRepo.getLiveRooms === 'function'
        ) {
            const liveRooms = await realtimeSupabaseRepo.getLiveRooms();

            const matchedRoom = (Array.isArray(liveRooms) ? liveRooms : []).find((room) => {
                return sanitizeText(room.id || room.room_id || room.roomId || room.source_document_id) === cleanRoomId;
            });

            if (matchedRoom) {
                return canAccessRoomPayload(matchedRoom);
            }
        }
    } catch (repoError) {
        console.warn('canUserAccessLiveRoom Supabase check failed:', repoError?.message || repoError);
    }

    try {
        const snap = await liveRoomsCol.doc(cleanRoomId).get();

        if (!snap.exists) return false;

        return canAccessRoomPayload({
            id: snap.id,
            ...(snap.data() || {})
        });
    } catch (firestoreError) {
        console.warn('canUserAccessLiveRoom Firestore fallback failed:', firestoreError?.message || firestoreError);
        return false;
    }
}

/* PATCH: Server Academy Member Profile Supabase helpers */
async function getServerAcademyMemberProfileSupabaseSnapshot(userId = '', fallbackRef = null) {
    const cleanUserId = sanitizeText(userId);

    if (!cleanUserId) return null;

    try {
        const snapshot = await academyMemberProfileSupabaseRepo.getProfileSnapshotByUid(cleanUserId, fallbackRef);
        if (snapshot?.exists) return snapshot;
    } catch (error) {
        console.warn('Server academy member profile Supabase read fallback:', error?.message || error);
    }

    if (fallbackRef && typeof fallbackRef.get === 'function') {
        return fallbackRef.get();
    }

    return null;
}

async function syncServerAcademyMemberProfileFromFirestoreUserRef(userId = '', userRef = null) {
    const cleanUserId = sanitizeText(userId);

    if (!cleanUserId || !userRef || typeof userRef.get !== 'function') return null;

    try {
        const snap = await userRef.get();
        if (!snap.exists) return null;

        return academyMemberProfileSupabaseRepo.upsertProfileFromUserData(
            cleanUserId,
            snap.data() || {}
        );
    } catch (error) {
        console.warn('Server academy member profile Supabase write sync skipped:', error?.message || error);
        return null;
    }
}
/* END PATCH: Server Academy Member Profile Supabase helpers */

/* PATCH: yhu_users Supabase safe write sync helper */
async function syncServerYhuUserToSupabase(userRef = null, source = 'server') {
    try {
        return await yhuUsersSupabaseRepo.syncFromFirestoreUserRef(userRef, { source });
    } catch (error) {
        console.warn('yhu_users Supabase sync skipped:', error?.message || error);
        return null;
    }
}
/* END PATCH: yhu_users Supabase safe write sync helper */

async function canUserAccessRoom(userId, roomId) {
    const cleanUserId =
        sanitizeText(userId);

    const cleanRoomId =
        sanitizeText(roomId);

    if (
        !cleanUserId ||
        !cleanRoomId
    ) {
        return false;
    }

    if (
        cleanRoomId ===
            'YH-community' ||
        cleanRoomId ===
            'main-chat'
    ) {
        return true;
    }

    /*
     * Supabase is authoritative for private Academy
     * rooms. A Supabase failure must not silently
     * switch new traffic back to Firestore.
     */
    const room =
        await realtimeSupabaseRepo
            .getChatRoomForSocket(
                cleanRoomId,
                cleanUserId
            );

    if (!room) {
        return canUserAccessLiveRoom(
            cleanUserId,
            cleanRoomId
        );
    }

    const memberIds =
        Array.isArray(
            room.member_ids
        )
            ? room.member_ids
                .map((value) =>
                    String(value)
                )
                .filter(Boolean)
            : [];

    if (
        !memberIds.includes(
            String(
                cleanUserId
            )
        )
    ) {
        return false;
    }

    if (
        room.is_blocked === true &&
        room.is_blocked_by_me !==
            true
    ) {
        return false;
    }

    return true;
}

async function getAcademyCommunityBlockedUserMapV3(
    viewerId = ''
) {
    const cleanViewerId =
        sanitizeText(viewerId);

    const blockedUserMap =
        new Map();

    if (!cleanViewerId) {
        return blockedUserMap;
    }

    const blockedRelationships =
        await realtimeSupabaseRepo
            .listBlockedUsersForMemberV1(
                cleanViewerId
            );

    (
        Array.isArray(
            blockedRelationships
        )
            ? blockedRelationships
            : []
    ).forEach((entry) => {
        const blockedUserId =
            sanitizeText(
                entry?.userId
            );

        if (!blockedUserId) {
            return;
        }

        blockedUserMap.set(
            blockedUserId,
            sanitizeText(
                entry?.roomId
            )
        );
    });

    return blockedUserMap;
}

async function getAcademyProfileAccessBlockStatus(
    viewerId = '',
    targetUserId = ''
) {
    const cleanViewerId =
        sanitizeText(viewerId);

    const cleanTargetUserId =
        sanitizeText(targetUserId);

    if (
        !cleanViewerId ||
        !cleanTargetUserId ||
        cleanViewerId ===
            cleanTargetUserId
    ) {
        return {
            blocked: false,
            roomId: ''
        };
    }

    const blockedUserMap =
        await getAcademyCommunityBlockedUserMapV3(
            cleanViewerId
        );

    return {
        blocked:
            blockedUserMap.has(
                cleanTargetUserId
            ),

        roomId:
            blockedUserMap.get(
                cleanTargetUserId
            ) ||
            ''
    };
}

if (
    typeof academyCommunityRepo
        ?.setCommunityBlockedUserResolverV3 ===
    'function'
) {
    academyCommunityRepo
        .setCommunityBlockedUserResolverV3(
            async (viewerId = '') => {
                const blockedUserMap =
                    await getAcademyCommunityBlockedUserMapV3(
                        viewerId
                    );

                return [
                    ...blockedUserMap.keys()
                ];
            }
        );
}

async function markRoomAsReadForUser(
    userId,
    roomId
) {
    const cleanUserId =
        sanitizeText(userId);

    const cleanRoomId =
        sanitizeText(roomId);

    if (
        !cleanUserId ||
        !cleanRoomId
    ) {
        return false;
    }

    if (
        cleanRoomId ===
            'YH-community' ||
        cleanRoomId ===
            'main-chat'
    ) {
        return true;
    }

    return realtimeSupabaseRepo
        .markRoomAsReadForUser(
            cleanUserId,
            cleanRoomId
        );
}

function getChatRoomStringArray(roomData = {}, key = '') {
    return Array.isArray(roomData?.[key])
        ? roomData[key].map((value) => String(value)).filter(Boolean)
        : [];
}

function getChatRoomMemberIds(roomData = {}) {
    return getChatRoomStringArray(roomData, 'member_ids');
}

function isChatRoomDirectMessage(roomData = {}) {
    const roomType = sanitizeText(roomData.room_type || roomData.type).toLowerCase();
    const memberIds = getChatRoomMemberIds(roomData);

    return roomType === 'dm' || memberIds.length === 2;
}

async function getUserOwnedChatRoomActionContext(
    userId = '',
    roomId = ''
) {
    try {
        const context =
            await realtimeSupabaseRepo
                .getChatRoomActionContextV1(
                    userId,
                    roomId
                );

        return {
            ok: true,

            roomData:
                context.roomData,

            room:
                context.room,

            memberIds:
                context.memberIds,

            otherMemberIds:
                context.otherMemberIds
        };
    } catch (error) {
        return {
            ok: false,

            status:
                Number(
                    error?.statusCode ||
                    error?.status ||
                    500
                ),

            message:
                error?.message ||
                'Failed to load conversation.'
        };
    }
}

function sendChatRoomActionError(res, context) {
    return res.status(context?.status || 500).json({
        success: false,
        message: context?.message || 'Conversation action failed.'
    });
}
function sanitizeChatMessageAttachment(raw = null) {
    if (!raw || typeof raw !== 'object') return null;

    const url = sanitizeText(raw.url);
    if (!url) return null;

    const previewUrl = sanitizeText(raw.previewUrl || raw.preview_url || url) || url;
    const originalName = sanitizeText(raw.originalName || raw.name || 'Attachment') || 'Attachment';
    const kind = sanitizeText(raw.kind || '').toLowerCase();
    const mimeType = sanitizeText(raw.mimeType || raw.mime || '').toLowerCase();
    const category = sanitizeText(raw.category || '').toLowerCase();
    const sizeBytes = Number.isFinite(Number(raw.sizeBytes)) ? Number(raw.sizeBytes) : 0;

    return {
        url,
        previewUrl,
        originalName,
        name: originalName,
        kind,
        mimeType,
        category,
        sizeBytes,
        isAnimated: Boolean(raw.isAnimated) || category === 'gif' || mimeType === 'image/gif' || mimeType === 'image/webp'
    };
}

function mapChatMessageDoc(doc) {
    const data = doc.data() || {};
    const authorId = sanitizeText(
        data.created_by_user_id ||
        data.createdByUserId ||
        data.author_id ||
        data.authorId ||
        data.user_id ||
        data.userId
    );

    return {
        id: doc.id,
        room: sanitizeText(data.room),
        author: sanitizeText(data.author),
        authorId,
        author_id: authorId,
        createdByUserId: authorId,
        created_by_user_id: authorId,
        initial: sanitizeText(data.initial),
        avatar: sanitizeText(data.avatar),
        text: sanitizeText(data.text),
        attachment: sanitizeChatMessageAttachment(data.attachment),
        time: sanitizeText(data.time || mapChatTimestamp(data.created_at)),
        upvotes: Number.isFinite(Number(data.upvotes)) ? Number(data.upvotes) : 0
    };
}

function sanitizeLeadMissionTextArray(value, maxItems = 32) {
    if (!Array.isArray(value)) return [];

    return value
        .map((item) => sanitizeText(item))
        .filter(Boolean)
        .map((item) => item.slice(0, 120))
        .slice(0, maxItems);
}
function sanitizeFederationTextArray(value, maxItems = 32, maxLength = 140) {
    const source = Array.isArray(value)
        ? value
        : String(value || '')
            .split(/[,|\n]/)
            .map((item) => item.trim());

    const seen = new Set();

    return source
        .map((item) => sanitizeText(item).slice(0, maxLength))
        .filter(Boolean)
        .filter((item) => {
            const key = item.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(0, maxItems);
}

function getFederationProfileHaystack(profile = {}) {
    return [
        profile.role,
        profile.primaryCategory,
        profile.level,
        profile.audienceSize,
        profile.capitalRange,
        profile.teamSize,
        profile.skillLevel,
        profile.lookingFor,
        profile.canOffer,
        profile.wantsAccessTo,
        profile.opportunityInsight,
        profile.tenKPlan,
        ...(Array.isArray(profile.roles) ? profile.roles : []),
        ...(Array.isArray(profile.activePlatforms) ? profile.activePlatforms : []),
        ...(Array.isArray(profile.openTo) ? profile.openTo : [])
    ]
        .map((item) => sanitizeText(item).toLowerCase())
        .filter(Boolean)
        .join(' ');
}

function federationProfileHas(profile = {}, keywords = []) {
    const haystack = getFederationProfileHaystack(profile);
    return keywords.some((keyword) => haystack.includes(String(keyword || '').toLowerCase()));
}

function inferFederationCategoryFromProfile(profile = {}) {
    if (federationProfileHas(profile, ['lawyer', 'legal', 'attorney', 'solicitor'])) {
        return 'Lawyers & Legal Strategists';
    }

    if (federationProfileHas(profile, ['politician', 'policy', 'government', 'public office', 'advisor'])) {
        return 'Politicians & Policy Advisors';
    }

    if (federationProfileHas(profile, ['founder', 'business owner', 'ceo', 'executive', 'investor', 'capital'])) {
        return 'Entrepreneurs & Investors';
    }

    if (federationProfileHas(profile, ['influencer', 'creator', 'media', 'content', 'audience'])) {
        return 'Influencers & Media Architects';
    }

    if (federationProfileHas(profile, ['cybersecurity', 'security', 'infosec', 'osint'])) {
        return 'Cybersecurity Experts';
    }

    return 'Operators Across Industries';
}

function getFederationTier(score = 0) {
    const safeScore = Math.max(0, Math.min(100, Number(score) || 0));

    if (safeScore >= 90) return 'CORE';
    if (safeScore >= 70) return 'OPERATOR';
    if (safeScore >= 50) return 'CONTRIBUTOR';

    return 'LOW_PRIORITY';
}

function calculateFederationScore(profile = {}) {
    let roleScore = 0;
    let levelScore = 0;
    let resourceScore = 0;
    let intentScore = 0;
    let thinkingScore = 0;

    if (federationProfileHas(profile, ['founder', 'business owner', 'ceo', 'executive', 'investor'])) {
        roleScore = 25;
    } else if (
        federationProfileHas(profile, [
            'influencer',
            'creator',
            'developer',
            'engineer',
            'automation',
            'ai specialist',
            'cybersecurity',
            'marketer',
            'growth',
            'lawyer',
            'doctor',
            'politician',
            'real estate',
            'athlete'
        ])
    ) {
        roleScore = 20;
    } else if (sanitizeText(profile.role) || (Array.isArray(profile.roles) && profile.roles.length)) {
        roleScore = 12;
    }

    const level = sanitizeText(profile.level).toLowerCase();

    if (level.includes('50k') || level.includes('high-level') || level.includes('strong influence')) {
        levelScore = 25;
    } else if (level.includes('10k') || level.includes('established')) {
        levelScore = 20;
    } else if (level.includes('1k') || level.includes('growing')) {
        levelScore = 15;
    } else if (level.includes('early')) {
        levelScore = 8;
    } else if (level.includes('starting')) {
        levelScore = 3;
    }

    const audience = sanitizeText(profile.audienceSize).toLowerCase();
    if (audience.includes('1m')) resourceScore += 10;
    else if (audience.includes('100k')) resourceScore += 9;
    else if (audience.includes('10k')) resourceScore += 7;
    else if (audience.includes('<10k') || audience.includes('under 10k')) resourceScore += 3;

    const capital = sanitizeText(profile.capitalRange).toLowerCase();
    if (capital.includes('100k')) resourceScore += 10;
    else if (capital.includes('10k')) resourceScore += 8;
    else if (capital.includes('1k')) resourceScore += 5;
    else if (capital.includes('<$1k') || capital.includes('under')) resourceScore += 2;

    const team = sanitizeText(profile.teamSize).toLowerCase();
    if (team.includes('10+')) resourceScore += 5;
    else if (team.includes('3–10') || team.includes('3-10')) resourceScore += 3;
    else if (team.includes('1–3') || team.includes('1-3')) resourceScore += 1;

    const skill = sanitizeText(profile.skillLevel).toLowerCase();
    if (skill.includes('elite')) resourceScore += 5;
    else if (skill.includes('advanced')) resourceScore += 4;
    else if (skill.includes('intermediate')) resourceScore += 2;

    resourceScore = Math.min(resourceScore, 25);

    const openTo = Array.isArray(profile.openTo) ? profile.openTo.map((item) => sanitizeText(item).toLowerCase()) : [];

    if (openTo.some((item) => item.includes('all'))) {
        intentScore = 15;
    } else if (openTo.length >= 3) {
        intentScore = 12;
    } else if (openTo.length >= 1) {
        intentScore = 7;
    }

    if (sanitizeText(profile.lookingFor).length > 20) intentScore += 3;
    if (sanitizeText(profile.canOffer).length > 20) intentScore += 3;

    intentScore = Math.min(intentScore, 15);

    const opportunityLength = sanitizeText(profile.opportunityInsight).length;
    const tenKLength = sanitizeText(profile.tenKPlan).length;

    if (opportunityLength >= 80 && tenKLength >= 80) {
        thinkingScore = 10;
    } else if (opportunityLength >= 40 && tenKLength >= 40) {
        thinkingScore = 7;
    } else if (opportunityLength >= 20 || tenKLength >= 20) {
        thinkingScore = 4;
    }

    return Math.max(0, Math.min(100, roleScore + levelScore + resourceScore + intentScore + thinkingScore));
}

function deriveFederationTags(profile = {}, score = 0) {
    const tags = new Set();

    const addRoleTag = (role = '') => {
        const clean = sanitizeText(role)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');

        if (clean) tags.add(`ROLE_${clean}`);
    };

    (Array.isArray(profile.roles) ? profile.roles : []).forEach(addRoleTag);

    if (sanitizeText(profile.role)) addRoleTag(profile.role);

    if (federationProfileHas(profile, ['founder', 'business owner', 'ceo'])) tags.add('BUILDER');
    if (federationProfileHas(profile, ['investor', 'capital'])) tags.add('CAPITAL');
    if (federationProfileHas(profile, ['influencer', 'creator', 'audience', 'media'])) tags.add('AUDIENCE');
    if (federationProfileHas(profile, ['developer', 'engineer', 'automation', 'ai', 'cybersecurity'])) tags.add('TECHNICAL_OPERATOR');
    if (federationProfileHas(profile, ['lawyer', 'legal'])) tags.add('LEGAL');
    if (federationProfileHas(profile, ['politician', 'policy', 'government'])) tags.add('POLICY');

    if (sanitizeText(profile.audienceSize) && sanitizeText(profile.audienceSize).toLowerCase() !== 'none') {
        tags.add('HAS_AUDIENCE');
    }

    if (sanitizeText(profile.capitalRange) && sanitizeText(profile.capitalRange).toLowerCase() !== 'none') {
        tags.add('HAS_CAPITAL');
    }

    if (sanitizeText(profile.teamSize) && !['none', 'solo'].includes(sanitizeText(profile.teamSize).toLowerCase())) {
        tags.add('HAS_TEAM');
    }

    const openTo = Array.isArray(profile.openTo) ? profile.openTo : [];

    openTo.forEach((item) => {
        const clean = sanitizeText(item)
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');

        if (clean) tags.add(`OPEN_${clean}`);
    });

    tags.add(`TIER_${getFederationTier(score)}`);

    return Array.from(tags).slice(0, 40);
}

function buildFederationProfileMap(body = {}, fallback = {}) {
    const roles = sanitizeFederationTextArray(
        body.roles ||
        body.roleTags ||
        body.currentPositions ||
        body.currentPosition,
        16,
        120
    );

    const role = sanitizeText(body.role || body.profession || roles[0] || fallback.role).slice(0, 180);

    const baseProfile = {
        roles: roles.length ? roles : (role ? [role] : []),
        role,
        primaryCategory: sanitizeText(body.primaryCategory || body.category).slice(0, 180),

        level: sanitizeText(body.level).slice(0, 120),

        audienceSize: sanitizeText(body.audienceSize).slice(0, 120),
        activePlatforms: sanitizeFederationTextArray(body.activePlatforms, 12, 80),
        capitalRange: sanitizeText(body.capitalRange).slice(0, 120),
        teamSize: sanitizeText(body.teamSize).slice(0, 120),
        skillLevel: sanitizeText(body.skillLevel).slice(0, 120),

        lookingFor: sanitizeText(body.lookingFor || body.lookingForContact || body.wantedContactReason).slice(0, 1200),
        canOffer: sanitizeText(body.canOffer || body.valueBring || body.networkValue).slice(0, 1200),
        wantsAccessTo: sanitizeText(body.wantsAccessTo || body.wantedContactTypesRaw || body.introductions).slice(0, 1200),
        openTo: sanitizeFederationTextArray(body.openTo, 12, 80),

        opportunityInsight: sanitizeText(body.opportunityInsight).slice(0, 2500),
        tenKPlan: sanitizeText(body.tenKPlan).slice(0, 2500),
        openToFeature: sanitizeText(body.openToFeature).slice(0, 80),

        profileVersion: 1
    };

    const primaryCategory =
        baseProfile.primaryCategory ||
        inferFederationCategoryFromProfile(baseProfile);

    const profile = {
        ...baseProfile,
        primaryCategory
    };

    const score = calculateFederationScore(profile);
    const tier = getFederationTier(score);
    const tags = deriveFederationTags(profile, score);

    return {
        ...profile,
        score,
        tier,
        tags,
        resources: {
            audienceSize: profile.audienceSize,
            activePlatforms: profile.activePlatforms,
            capitalRange: profile.capitalRange,
            teamSize: profile.teamSize,
            skillLevel: profile.skillLevel
        },
        intent: {
            lookingFor: profile.lookingFor,
            canOffer: profile.canOffer,
            wantsAccessTo: profile.wantsAccessTo,
            openTo: profile.openTo
        },
        thinking: {
            opportunityInsight: profile.opportunityInsight,
            tenKPlan: profile.tenKPlan
        }
    };
}
function mapFirestoreDate(value) {
    if (!value) return null;
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    return value || null;
}

function mapLeadMissionOperatorProfileDoc(doc) {
    const data = doc?.data?.() || {};

    return {
        id: doc.id,
        userId: sanitizeText(data.userId || doc.id),
        firebaseUid: sanitizeText(data.firebaseUid),
        email: sanitizeText(data.email),
        username: sanitizeText(data.username),
        fullName: sanitizeText(data.fullName),
        telegram: sanitizeText(data.telegram),
        country: sanitizeText(data.country),
        city: sanitizeText(data.city),
        timezone: sanitizeText(data.timezone),

        targetCategories: Array.isArray(data.targetCategories) ? data.targetCategories : [],
        strongestNiches: Array.isArray(data.strongestNiches) ? data.strongestNiches : [],
        searchPlatforms: Array.isArray(data.searchPlatforms) ? data.searchPlatforms : [],
        networkTypes: Array.isArray(data.networkTypes) ? data.networkTypes : [],

        hasLeadGenExperience: sanitizeText(data.hasLeadGenExperience),
        knowsInfluentialPeople: sanitizeText(data.knowsInfluentialPeople),
        weeklyLeadCapacity: sanitizeText(data.weeklyLeadCapacity),
        coverageRegion: sanitizeText(data.coverageRegion),

        motivation: sanitizeText(data.motivation),
        strategicValueAnswer: sanitizeText(data.strategicValueAnswer),
        followsInstructions: sanitizeText(data.followsInstructions),
        interestedInFederation: sanitizeText(data.interestedInFederation),
        interestedInPlaza: sanitizeText(data.interestedInPlaza),

        qualityAgreement: data.qualityAgreement === true,
        noFakeLeadsAgreement: data.noFakeLeadsAgreement === true,
        noSpamAgreement: data.noSpamAgreement === true,
        accessRiskAgreement: data.accessRiskAgreement === true,

        completed: data.completed === true,
        status: sanitizeText(data.status || 'active'),
        strategicValue: sanitizeText(data.strategicValue || 'unrated'),
        federationReady: data.federationReady === true,
        plazaReady: data.plazaReady === true,

        createdAt: mapFirestoreDate(data.createdAt),
        submittedAt: mapFirestoreDate(data.submittedAt),
        updatedAt: mapFirestoreDate(data.updatedAt)
    };
}

function normalizeLeadMissionOperatorProfilePayload(body = {}, user = {}) {
    const fullName = sanitizeText(body.fullName || user.name).slice(0, 140);
    const email = sanitizeText(user.email || body.email).toLowerCase().slice(0, 180);
    const telegram = sanitizeText(body.telegram).slice(0, 80);
    const country = sanitizeText(body.country).slice(0, 100);
    const city = sanitizeText(body.city).slice(0, 100);
    const timezone = sanitizeText(body.timezone).slice(0, 80);

    const profile = {
        userId: sanitizeText(user.id),
        firebaseUid: sanitizeText(user.firebaseUid || user.id),
        email,
        username: sanitizeText(user.username).slice(0, 80),
        fullName,
        telegram,
        country,
        city,
        timezone,

        targetCategories: sanitizeLeadMissionTextArray(body.targetCategories),
        strongestNiches: sanitizeLeadMissionTextArray(body.strongestNiches),
        searchPlatforms: sanitizeLeadMissionTextArray(body.searchPlatforms),
        networkTypes: sanitizeLeadMissionTextArray(body.networkTypes),

        hasLeadGenExperience: sanitizeText(body.hasLeadGenExperience).slice(0, 40),
        knowsInfluentialPeople: sanitizeText(body.knowsInfluentialPeople).slice(0, 40),
        weeklyLeadCapacity: sanitizeText(body.weeklyLeadCapacity).slice(0, 80),
        coverageRegion: sanitizeText(body.coverageRegion).slice(0, 140),

        motivation: sanitizeText(body.motivation).slice(0, 2500),
        strategicValueAnswer: sanitizeText(body.strategicValueAnswer).slice(0, 2500),
        followsInstructions: sanitizeText(body.followsInstructions).slice(0, 40),
        interestedInFederation: sanitizeText(body.interestedInFederation).slice(0, 40),
        interestedInPlaza: sanitizeText(body.interestedInPlaza).slice(0, 40),

        qualityAgreement: body.qualityAgreement === true,
        noFakeLeadsAgreement: body.noFakeLeadsAgreement === true,
        noSpamAgreement: body.noSpamAgreement === true,
        accessRiskAgreement: body.accessRiskAgreement === true,

        completed: true,
        status: sanitizeText(body.status || 'active').slice(0, 40) || 'active',
        strategicValue: sanitizeText(body.strategicValue || 'unrated').slice(0, 80) || 'unrated',
        federationReady: body.federationReady === true,
        plazaReady: body.plazaReady === true,

        source: 'academy_lead_missions_recruitment_form',
        profileVersion: 1
    };

    const missing = [];

    if (!profile.userId) missing.push('userId');
    if (!profile.fullName) missing.push('fullName');
    if (!profile.email) missing.push('email');
    if (!profile.telegram) missing.push('telegram');
    if (!profile.country) missing.push('country');
    if (!profile.city) missing.push('city');
    if (!profile.targetCategories.length) missing.push('targetCategories');
    if (!profile.strongestNiches.length) missing.push('strongestNiches');
    if (!profile.searchPlatforms.length) missing.push('searchPlatforms');
    if (!profile.hasLeadGenExperience) missing.push('hasLeadGenExperience');
    if (!profile.knowsInfluentialPeople) missing.push('knowsInfluentialPeople');
    if (!profile.weeklyLeadCapacity) missing.push('weeklyLeadCapacity');
    if (!profile.coverageRegion) missing.push('coverageRegion');
    if (!profile.motivation) missing.push('motivation');
    if (!profile.strategicValueAnswer) missing.push('strategicValueAnswer');
    if (!profile.followsInstructions) missing.push('followsInstructions');

    if (!profile.qualityAgreement) missing.push('qualityAgreement');
    if (!profile.noFakeLeadsAgreement) missing.push('noFakeLeadsAgreement');
    if (!profile.noSpamAgreement) missing.push('noSpamAgreement');
    if (!profile.accessRiskAgreement) missing.push('accessRiskAgreement');

    return {
        profile,
        missing
    };
}


// ==========================================
// 💬 PLAZA BUSINESS CHAT REALTIME UPDATES
// ==========================================
function mapBusinessChatTimestamp(value) {
    if (!value) return '';
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    return sanitizeText(value);
}

function normalizeBusinessChatMessages(messages = []) {
    return (Array.isArray(messages) ? messages : [])
        .map((message, index) => ({
            id: sanitizeText(message && message.id ? message.id : 'message-' + (index + 1)),
            sender: sanitizeText(message && message.sender ? message.sender : 'Member'),
            type: sanitizeText(message && message.type ? message.type : 'message'),
            text: sanitizeText(message && message.text ? message.text : ''),
            createdAt: mapBusinessChatTimestamp(message && message.createdAt ? message.createdAt : '') || new Date().toISOString()
        }))
        .filter((message) => message.text || message.type === 'system');
}

function mapBusinessChatConversationDoc(docSnap) {
    const data = docSnap && typeof docSnap.data === 'function' ? (docSnap.data() || {}) : {};
    const participantIds = Array.isArray(data.participantIds)
        ? data.participantIds.map((item) => sanitizeText(item)).filter(Boolean)
        : [];

    return {
        id: docSnap.id,
        title: sanitizeText(data.title || data.targetLabel || 'Plaza business conversation'),
        queueRole: sanitizeText(data.queueRole || 'personal'),
        linkedRequestId: sanitizeText(data.linkedRequestId || ''),
        linkedInboxId: sanitizeText(data.linkedInboxId || ''),
        targetLabel: sanitizeText(data.targetLabel || ''),
        targetId: sanitizeText(data.targetId || ''),
        contextTitle: sanitizeText(data.contextTitle || ''),
        contextRoute: sanitizeText(data.contextRoute || 'Plaza business conversation'),
        scope: sanitizeText(data.scope || ''),
        sourceDivision: sanitizeText(data.sourceDivision || ''),
        targetDivision: sanitizeText(data.targetDivision || ''),
        businessPurpose: sanitizeText(data.businessPurpose || ''),
        businessIntent: sanitizeText(data.businessIntent || data.intentCategory || ''),
        jobSearchIntent:
            data.jobSearchIntent === true ||
            sanitizeText(data.businessIntent || data.intentCategory || '').toLowerCase() === 'looking_for_jobs' ||
            sanitizeText(data.businessPurpose || '').toLowerCase() === 'looking for jobs',
        participants: Array.isArray(data.participants)
            ? data.participants.map((item) => sanitizeText(item)).filter(Boolean)
            : [],
        participantIds,
        participantDivisions: data.participantDivisions && typeof data.participantDivisions === 'object' ? data.participantDivisions : {},
        participantRoles: data.participantRoles && typeof data.participantRoles === 'object' ? data.participantRoles : {},
        status: sanitizeText(data.status || 'active'),
        moderation: data.moderation && typeof data.moderation === 'object' ? data.moderation : {},
        reports: Array.isArray(data.reports) ? data.reports : [],
        closedBy: data.closedBy && typeof data.closedBy === 'object' ? data.closedBy : {},
        hiddenBy: data.hiddenBy && typeof data.hiddenBy === 'object' ? data.hiddenBy : {},
        blockedBy: data.blockedBy && typeof data.blockedBy === 'object' ? data.blockedBy : {},
        messages: normalizeBusinessChatMessages(data.messages),
        createdAt: mapBusinessChatTimestamp(data.createdAt),
        updatedAt: mapBusinessChatTimestamp(data.updatedAt) || mapBusinessChatTimestamp(data.createdAt)
    };
}

function getBusinessChatRoom(conversationId = '') {
    return 'plaza-business-chat:' + sanitizeText(conversationId);
}

function getBusinessChatUserRoom(userId = '') {
    return 'business-user:' + sanitizeText(userId);
}

/* PATCH: Academy Supabase message delivery and migration bridge v2 */
function getAcademyMessagesUserRoomV2(userId = '') {
    const cleanUserId = sanitizeText(userId);

    return cleanUserId
        ? `academy-messages-user:${cleanUserId}`
        : '';
}

/* PATCH: Realtime notification socket delivery v2 */
function getRealtimeNotificationUserRoomV2(
    userId = ''
) {
    const cleanUserId =
        sanitizeText(userId);

    return cleanUserId
        ? `realtime-notifications-user:${cleanUserId}`
        : '';
}

function emitRealtimeNotificationV2(
    userId = '',
    notification = null,
    notificationAuthority = 'realtime'
) {
    const cleanUserId =
        sanitizeText(userId);

    if (
        !cleanUserId ||
        !notification ||
        typeof notification !== 'object'
    ) {
        return false;
    }

    const userRoom =
        getRealtimeNotificationUserRoomV2(
            cleanUserId
        );

    if (!userRoom) return false;

    io.to(userRoom).emit(
        'realtimeNotification',
        {
            notification,
            notificationAuthority
        }
    );

    return true;
}

global.yhEmitRealtimeNotification =
    emitRealtimeNotificationV2;
/* END PATCH: Realtime notification socket delivery v2 */

function emitAcademyMessageEventV2({
    roomId = '',
    memberIds = [],
    eventName = '',
    payload = null
} = {}) {
    const cleanRoomId = sanitizeText(roomId);
    const cleanEventName = sanitizeText(eventName);

    if (
        !cleanRoomId ||
        !cleanEventName
    ) {
        return false;
    }

    let operator = io.to(cleanRoomId);

    [
        ...new Set(
            (
                Array.isArray(memberIds)
                    ? memberIds
                    : []
            )
                .map(sanitizeText)
                .filter(Boolean)
        )
    ].forEach((memberId) => {
        const userRoom =
            getAcademyMessagesUserRoomV2(
                memberId
            );

        if (userRoom) {
            operator = operator.to(userRoom);
        }
    });

    operator.emit(
        cleanEventName,
        payload
    );

    return true;
}

function isAcademyLegacyMessageMigrationEnabledV2() {
    const value = sanitizeText(
        process.env
            .YHU_REALTIME_FIRESTORE_MIGRATION_READS ||
        'on'
    ).toLowerCase();

    return ![
        'off',
        'false',
        'disabled'
    ].includes(value);
}

async function loadAcademyChatHistoryFromSupabaseV2({
    roomId = '',
    viewerId = '',
    limit = 80,
    allowUnregisteredRoom = false
} = {}) {
    const cleanRoomId = sanitizeText(roomId);
    const cleanViewerId = sanitizeText(viewerId);

    const safeLimit = Math.max(
        1,
        Math.min(
            200,
            Number(limit) || 80
        )
    );

    let history =
        await realtimeSupabaseRepo
            .listChatMessages(
                cleanRoomId,
                cleanViewerId,
                safeLimit,
                {
                    allowUnregisteredRoom
                }
            );

    if (
        history.length ||
        !isAcademyLegacyMessageMigrationEnabledV2() ||
        typeof realtimeSupabaseRepo
            .importLegacyChatMessageV2 !==
            'function'
    ) {
        return history;
    }

    /*
     * Firestore is only a migration source.
     * Legacy rows are never returned directly.
     */
    try {
        const legacySnapshot =
            await legacyChatMessagesCol
                .where(
                    'room',
                    '==',
                    cleanRoomId
                )
                .limit(200)
                .get();

        for (
            const docSnap
            of legacySnapshot.docs
        ) {
            await realtimeSupabaseRepo
                .importLegacyChatMessageV2({
                    messageId:
                        docSnap.id,

                    roomId:
                        cleanRoomId,

                    legacyData:
                        docSnap.data() ||
                        {}
                });
        }

        if (legacySnapshot.size) {
            history =
                await realtimeSupabaseRepo
                    .listChatMessages(
                        cleanRoomId,
                        cleanViewerId,
                        safeLimit,
                        {
                            allowUnregisteredRoom
                        }
                    );
        }
    } catch (migrationError) {
        console.warn(
            'Academy legacy message migration skipped:',
            migrationError?.message ||
            migrationError
        );
    }

    return history;
}
/* END PATCH: Academy Supabase message delivery and migration bridge v2 */

/*
 * Business Chats realtime must use the same authoritative
 * Supabase repository as the active REST API routes.
 *
 * Firestore plazaConversations is legacy storage and must not
 * be used to validate active Supabase Business Chat IDs.
 */
const plazaBusinessMessagesSupabaseRepo =
    require('./backend/repositories/plazaBusinessMessagesSupabaseRepo');

function getBusinessChatParticipantIds(data = {}) {
    return Array.isArray(data.participantIds)
        ? data.participantIds
            .map((item) => sanitizeText(item))
            .filter(Boolean)
        : [];
}

async function getBusinessChatForSocket(
    userId = '',
    conversationId = ''
) {
    const cleanUserId = sanitizeText(userId);
    const cleanConversationId =
        sanitizeText(conversationId);

    if (!cleanUserId || !cleanConversationId) {
        const error =
            new Error(
                'Missing Business Chat conversation.'
            );

        error.statusCode = 400;
        throw error;
    }

    const conversation =
        await plazaBusinessMessagesSupabaseRepo
            .getConversationById(
                cleanConversationId
            );

    if (!conversation) {
        const error =
            new Error(
                'Business Chat conversation not found.'
            );

        error.statusCode = 404;
        throw error;
    }

    const participantIds =
        getBusinessChatParticipantIds(
            conversation
        );

    if (!participantIds.includes(cleanUserId)) {
        const error =
            new Error(
                'You are not part of this Business Chat.'
            );

        error.statusCode = 403;
        throw error;
    }

    return {
        data: conversation,
        participantIds,
        conversation
    };
}

function emitBusinessChatConversation(
    conversation = {}
) {
    const conversationId =
        sanitizeText(conversation.id);

    if (!conversationId) return;

    io.to(
        getBusinessChatRoom(conversationId)
    ).emit(
        'businessChatUpdated',
        {
            success: true,
            conversation
        }
    );

    const participantIds =
        getBusinessChatParticipantIds(
            conversation
        );

    participantIds.forEach(
        (participantId) => {
            io.to(
                getBusinessChatUserRoom(
                    participantId
                )
            ).emit(
                'businessChatUpdated',
                {
                    success: true,
                    conversation
                }
            );
        }
    );
}

async function emitBusinessChatConversationById(
    conversationId = ''
) {
    const cleanConversationId =
        sanitizeText(conversationId);

    if (!cleanConversationId) {
        return null;
    }

    const conversation =
        await plazaBusinessMessagesSupabaseRepo
            .getConversationById(
                cleanConversationId
            );

    if (!conversation) {
        return null;
    }

    emitBusinessChatConversation(
        conversation
    );

    return conversation;
}

global.yhEmitPlazaBusinessConversationUpdated =
    emitBusinessChatConversationById;


// ==========================================
// ⚡ REAL-TIME SOCKET.IO LOGIC
// ==========================================
io.use(async (socket, next) => {
    try {
        socket.data.yhMaintenanceCheckFailed = false;

        socket.data.yhMaintenanceMode =
            !isYHLocalDevelopmentConnection(socket.request) &&
            await adminOperationalSettingsSupabaseRepo
                .isMaintenanceModeEnabled();

        if (!socket.data.yhMaintenanceMode) {
            socket.user = await verifySocketUser(socket);
            if (socket.user?.id?.startsWith('yhus-')) {
                socket.join('yhu-sealed-session:' + socket.user.id);
                socket.use(async (_packet, proceed) => {
                    if (await verifySocketUser(socket)) return proceed();
                    socket.disconnect(true);
                });
            }
        }
    } catch (error) {
        socket.data.yhMaintenanceCheckFailed = true;

        console.error(
            'Socket preconnection check unavailable; disconnecting:',
            error
        );
    }

    next();
});

app.locals.wakeAcademyFeedCounts = postId => signalFeedCountChange(io, postId);

io.on('connection', (socket) => {
    if (socket.data.yhMaintenanceCheckFailed) {
        socket.disconnect(true);
        return;
    }

    if (socket.data.yhMaintenanceMode) {
        socket.emit(
            'maintenanceMode',
            {
                enabled: true,
                message:
                    'Young Hustlers Universe is temporarily under maintenance.'
            }
        );

        socket.disconnect(true);
        return;
    }

    if (!socket.user?.id) {
        socket.emit('socketAuthError', {
            message: 'Unauthorized socket session.'
        });

        socket.disconnect(true);
        return;
    }

    console.log('⚡ A hustler connected:', socket.id, socket.user.id);

    socket.join(getBusinessChatUserRoom(socket.user.id));
    socket.join(getAcademyMessagesUserRoomV2(socket.user.id));
    socket.join(getRealtimeNotificationUserRoomV2(socket.user.id));
    attachFeedCountWatch(socket, academyCommunityRepo.getFeedEngagementWatchIds);

    socket.on('joinBusinessChat', async (payload = {}, ack) => {
        try {
            const conversationId = sanitizeText(
                typeof payload === 'string' ? payload : payload.conversationId
            );

            const { conversation } = await getBusinessChatForSocket(socket.user.id, conversationId);
            socket.join(getBusinessChatRoom(conversation.id));

            if (typeof ack === 'function') {
                ack({ success: true, conversation });
            }

            socket.emit('businessChatSnapshot', {
                success: true,
                conversation
            });
        } catch (error) {
            const message = sanitizeText(error.message || 'Failed to join Business Chat.');
            console.error('joinBusinessChat error:', error);

            if (typeof ack === 'function') {
                ack({ success: false, message });
            }

            socket.emit('businessChatError', { message });
        }
    });

    socket.on('leaveBusinessChat', (payload = {}) => {
        const conversationId = sanitizeText(
            typeof payload === 'string' ? payload : payload.conversationId
        );

        if (conversationId) {
            socket.leave(getBusinessChatRoom(conversationId));
        }
    });

    socket.on('businessChatClientSync', async (payload = {}, ack) => {
        try {
            const conversationId = sanitizeText(payload.conversationId || payload.id || '');
            const { conversation } = await getBusinessChatForSocket(socket.user.id, conversationId);

            socket.join(getBusinessChatRoom(conversation.id));
            emitBusinessChatConversation(conversation);

            if (typeof ack === 'function') {
                ack({ success: true, conversation });
            }
        } catch (error) {
            const message = sanitizeText(error.message || 'Failed to sync Business Chat.');
            console.error('businessChatClientSync error:', error);

            if (typeof ack === 'function') {
                ack({ success: false, message });
            }
        }
    });

    socket.on('joinRoom', async (room) => {
        const roomId = sanitizeText(
            typeof room === 'string'
                ? room
                : room?.roomId ||
                    room?.room
        );

        try {
            if (!roomId) return;

            const allowed =
                await canUserAccessRoom(
                    socket.user.id,
                    roomId
                );

            if (!allowed) {
                socket.emit(
                    'socketRoomError',
                    {
                        roomId,
                        message:
                            'Access denied for this room.'
                    }
                );

                return;
            }

            socket.join(roomId);
            // Clients that already fetch authenticated REST history only subscribe for live updates.
            // The membership check above always applies, and older clients still receive history.
            if (room?.includeHistory === false) return;


            const registeredRoom =
                await realtimeSupabaseRepo
                    .getChatRoomForSocket(
                        roomId,
                        socket.user.id
                    );

            const history =
                await loadAcademyChatHistoryFromSupabaseV2({
                    roomId,
                    viewerId:
                        socket.user.id,
                    limit: 80,

                    allowUnregisteredRoom:
                        !registeredRoom &&
                        allowed
                });

            socket.emit(
                'chatHistory',
                {
                    roomId,

                    messages:
                        Array.isArray(history)
                            ? history
                            : [],

                    source: 'supabase'
                }
            );
        } catch (error) {
            console.error(
                'joinRoom error:',
                error
            );

            socket.emit(
                'socketRoomError',
                {
                    roomId,

                    message:
                        error?.message ||
                        'Failed to load this conversation.'
                }
            );
        }
    });

    socket.on('sendMessage', async (data = {}, ack) => {
        const roomId = sanitizeText(
            data?.room ||
            data?.roomId
        );

        try {
            const text =
                sanitizeText(
                    data?.text
                );

            const attachment =
                sanitizeChatMessageAttachment(
                    data?.attachment
                );

            const hasValidAttachment =
                Boolean(
                    attachment &&
                    (
                        attachment.url.startsWith(
                            '/uploads/academy-messages/'
                        ) ||
                        attachment.url.startsWith(
                            '/assets/academy/gifs/'
                        )
                    ) &&
                    attachment.originalName
                );

            if (
                !roomId ||
                (
                    !text &&
                    !hasValidAttachment
                )
            ) {
                const message =
                    'Message text or attachment is required.';

                if (
                    typeof ack ===
                    'function'
                ) {
                    ack({
                        success: false,
                        message
                    });
                }

                return;
            }

            const allowed =
                await canUserAccessRoom(
                    socket.user.id,
                    roomId
                );

            if (!allowed) {
                const message =
                    'You can no longer access this conversation.';

                socket.emit(
                    'sendMessageError',
                    {
                        roomId,
                        message
                    }
                );

                if (
                    typeof ack ===
                    'function'
                ) {
                    ack({
                        success: false,
                        message
                    });
                }

                return;
            }

            const registeredRoom =
                await realtimeSupabaseRepo
                    .getChatRoomForSocket(
                        roomId,
                        socket.user.id
                    );

            const fallbackText =
                hasValidAttachment
                    ? (
                        attachment.category ===
                            'gif' ||
                        attachment.isAnimated
                            ? `GIF · ${attachment.originalName || 'Clip'}`
                            : `📎 ${attachment.originalName || 'Attachment'}`
                    )
                    : '';

            const result =
                await realtimeSupabaseRepo
                    .createChatMessage({
                        roomId,

                        userId:
                            socket.user.id,

                        text:
                            text ||
                            fallbackText,

                        attachment:
                            hasValidAttachment
                                ? attachment
                                : null,

                        clientMessageId:
                            sanitizeText(
                                data?.clientMessageId ||
                                data?.client_message_id
                            ),

                        allowUnregisteredRoom:
                            !registeredRoom &&
                            allowed,

                        fallbackIdentity:
                            socket.user
                    });

            const {
                deliveryMemberIds = [],
                roomState = null,
                ...outgoing
            } = result;

            const universalRoom = roomState?.room_scope === 'universal' || registeredRoom?.room_scope === 'universal';
            const notificationRecipients =
                Array.from(
                    new Set(
                        (
                            Array.isArray(
                                deliveryMemberIds
                            )
                                ? deliveryMemberIds
                                : []
                        )
                            .map(sanitizeText)
                            .filter(
                                (memberId) =>
                                    memberId &&
                                    memberId !==
                                        socket.user.id
                            )
                    )
                );

            /*
             * The canonical message is already persisted.
             * Deliver and acknowledge it immediately;
             * notification side effects must not delay chat.
             */
            emitAcademyMessageEventV2({
                roomId:
                    outgoing.room ||
                    roomId,

                memberIds:
                    deliveryMemberIds,

                eventName:
                    'receiveMessage',

                payload:
                    { ...outgoing, room_scope: universalRoom ? 'universal' : 'academy' }
            });

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: true,
                    message:
                        outgoing,
                    room:
                        roomState
                });
            }

            if (
                notificationRecipients.length &&
                outgoing.id
            ) {
                const notificationBody =
                    sanitizeText(
                        outgoing.text ||
                        outgoing.attachment
                            ?.originalName ||
                        'Sent you a message.'
                    ).slice(0, 220);

                const notificationResults =
                    await Promise.allSettled(
                        notificationRecipients.map(
                            (recipientUserId) =>
                                realtimeSupabaseRepo
                                    .createNotification({
                                        notificationId:
                                            `chat_message_${outgoing.id}_${recipientUserId}`,
                                        userId:
                                            recipientUserId,
                                        type:
                                            'message',
                                        notificationType:
                                            universalRoom ? 'universal-message' : 'academy-message',
                                        source:
                                            universalRoom ? 'universal-inbox' : 'academy-messages',
                                        title:
                                            `New message from ${sanitizeText(
                                                outgoing.author ||
                                                'a member'
                                            )}`,
                                        body:
                                            notificationBody,
                                        target:
                                            universalRoom ? 'universal-inbox' : 'dm',
                                        targetId:
                                            outgoing.room ||
                                            roomId,
                                        avatarStr:
                                            sanitizeText(
                                                outgoing.initial ||
                                                outgoing.author ||
                                                'M'
                                            )
                                                .charAt(0)
                                                .toUpperCase(),
                                        createdAt:
                                            outgoing.time ||
                                            new Date()
                                                .toISOString(),
                                        metadata: {
                                            roomId:
                                                outgoing.room ||
                                                roomId,
                                            messageId:
                                                outgoing.id,
                                            authorId:
                                                sanitizeText(
                                                    outgoing.authorId ||
                                                    outgoing.author_id ||
                                                    socket.user.id
                                                ),
                                            authorName:
                                                sanitizeText(
                                                    outgoing.author ||
                                                    socket.user.name ||
                                                    'Member'
                                                )
                                        }
                                    })
                        )
                    );

                const notificationFailures =
                    notificationResults.filter(
                        (result) =>
                            result.status ===
                            'rejected'
                    );

                if (
                    notificationFailures.length
                ) {
                    console.warn(
                        'Academy message notification delivery partially failed:',
                        notificationFailures.map(
                            (result) =>
                                result.reason
                                    ?.message ||
                                String(
                                    result.reason ||
                                    'Notification failed.'
                                )
                        )
                    );
                }
            }

        } catch (error) {
            console.error(
                'sendMessage error:',
                error
            );

            const message =
                error?.message ||
                'Message could not be sent.';

            socket.emit(
                'sendMessageError',
                {
                    roomId,
                    message
                }
            );

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: false,
                    message
                });
            }
        }
    });

    socket.on('upvoteMessage', async (payload = {}, ack) => {
        const messageId = sanitizeText(
            typeof payload === 'string'
                ? payload
                : payload?.id ||
                    payload?.messageId
        );

        try {
            if (!messageId) {
                throw new Error(
                    'Message id is required.'
                );
            }

            const result =
                await realtimeSupabaseRepo
                    .upvoteChatMessage({
                        messageId,

                        userId:
                            socket.user.id,

                        upvoted:
                            typeof payload?.upvoted ===
                                'boolean'
                                ? payload.upvoted
                                : null
                    });

            emitAcademyMessageEventV2({
                roomId:
                    result.roomId,

                memberIds:
                    result.deliveryMemberIds,

                eventName:
                    'messageUpvoted',

                payload: {
                    id: messageId,
                    roomId:
                        result.roomId,
                    upvotes:
                        result.upvotes
                }
            });

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: true,
                    id: messageId,
                    roomId:
                        result.roomId,
                    upvotes:
                        result.upvotes,
                    upvoted:
                        result.upvoted
                });
            }
        } catch (error) {
            console.error(
                'upvoteMessage error:',
                error
            );

            const message =
                error?.message ||
                'Message reaction failed.';

            socket.emit(
                'messageUpvoteError',
                {
                    id: messageId,
                    message
                }
            );

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: false,
                    message
                });
            }
        }
    });

    socket.on('editMessage', async (payload = {}, ack) => {
        const messageId =
            sanitizeText(
                payload?.id ||
                payload?.messageId
            );

        try {
            const nextText =
                sanitizeText(
                    payload?.text
                );

            if (
                !messageId ||
                !nextText
            ) {
                throw new Error(
                    'Message text is required.'
                );
            }

            const result =
                await realtimeSupabaseRepo
                    .editChatMessage({
                        messageId,
                        userId:
                            socket.user.id,
                        text:
                            nextText
                    });

            const eventPayload = {
                id: messageId,
                roomId:
                    result.roomId,

                text:
                    result.message?.text ||
                    nextText,

                editedAt:
                    result.editedAt
            };

            emitAcademyMessageEventV2({
                roomId:
                    result.roomId,

                memberIds:
                    result.deliveryMemberIds,

                eventName:
                    'messageEdited',

                payload:
                    eventPayload
            });

            if (result.roomState) {
                emitAcademyMessageEventV2({
                    roomId:
                        result.roomId,

                    memberIds:
                        result.deliveryMemberIds,

                    eventName:
                        'academyRoomStateUpdated',

                    payload: {
                        roomId:
                            result.roomId,
                        room:
                            result.roomState
                    }
                });
            }

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: true,
                    ...eventPayload
                });
            }
        } catch (error) {
            console.error(
                'editMessage error:',
                error
            );

            const message =
                error?.message ||
                'Message edit failed.';

            socket.emit(
                'messageEditError',
                {
                    id: messageId,
                    message
                }
            );

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: false,
                    message
                });
            }
        }
    });

    socket.on('hideMessageForMe', async (payload = {}, ack) => {
        const messageId = sanitizeText(
            typeof payload === 'string'
                ? payload
                : payload?.id ||
                    payload?.messageId
        );

        try {
            if (!messageId) {
                throw new Error(
                    'Message id is required.'
                );
            }

            const result =
                await realtimeSupabaseRepo
                    .hideChatMessageForUser({
                        messageId,
                        userId:
                            socket.user.id
                    });

            const eventPayload = {
                id: messageId,
                roomId:
                    result.roomId
            };

            socket.emit(
                'messageHiddenForMe',
                eventPayload
            );

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: true,
                    ...eventPayload
                });
            }
        } catch (error) {
            console.error(
                'hideMessageForMe error:',
                error
            );

            const message =
                error?.message ||
                'Could not remove this message for you.';

            socket.emit(
                'messageHideError',
                {
                    id: messageId,
                    message
                }
            );

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: false,
                    message
                });
            }
        }
    });

    socket.on('deleteMessage', async (payload = {}, ack) => {
        const messageId = sanitizeText(
            typeof payload === 'string'
                ? payload
                : payload?.id ||
                    payload?.messageId
        );

        try {
            if (!messageId) {
                throw new Error(
                    'Message id is required.'
                );
            }

            const result =
                await realtimeSupabaseRepo
                    .deleteChatMessage({
                        messageId,
                        userId:
                            socket.user.id
                    });

            const eventPayload = {
                id: messageId,
                roomId:
                    result.roomId
            };

            emitAcademyMessageEventV2({
                roomId:
                    result.roomId,

                memberIds:
                    result.deliveryMemberIds,

                eventName:
                    'messageDeleted',

                payload:
                    eventPayload
            });

            if (result.roomState) {
                emitAcademyMessageEventV2({
                    roomId:
                        result.roomId,

                    memberIds:
                        result.deliveryMemberIds,

                    eventName:
                        'academyRoomStateUpdated',

                    payload: {
                        roomId:
                            result.roomId,
                        room:
                            result.roomState
                    }
                });
            }

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: true,
                    ...eventPayload
                });
            }
        } catch (error) {
            console.error(
                'deleteMessage error:',
                error
            );

            const message =
                error?.message ||
                'Message delete failed.';

            socket.emit(
                'messageDeleteError',
                {
                    id: messageId,
                    message
                }
            );

            if (
                typeof ack ===
                'function'
            ) {
                ack({
                    success: false,
                    message
                });
            }
        }
    });


    function isGenericSocketVoiceDisplayNameV3(
        value = ''
    ) {
        const clean =
            sanitizeText(value)
                .toLowerCase();

        return (
            !clean ||
            [
                'hustler',
                'host',
                'member',
                'yh member',
                'academy member'
            ].includes(clean)
        );
    }

    function getSocketVoiceDisplayName() {
        const candidates = [
            socket.data
                ?.academyVoiceDisplayNameV3,
            socket.user?.fullName,
            socket.user?.displayName,
            socket.user?.name,
            socket.user?.username
        ]
            .map(sanitizeText)
            .filter(Boolean);

        return (
            candidates.find(
                (value) =>
                    !isGenericSocketVoiceDisplayNameV3(
                        value
                    )
            ) ||
            candidates[0] ||
            'YH Member'
        );
    }

    async function hydrateSocketVoiceDisplayNameV3() {
        const summary =
            typeof realtimeSupabaseRepo
                ?.getUserSummary ===
                'function'
                ? await realtimeSupabaseRepo
                    .getUserSummary(
                        socket.user?.id
                    )
                    .catch(() => null)
                : null;

        const candidates = [
            summary?.display_name,
            summary?.fullName,
            summary?.username,
            socket.user?.fullName,
            socket.user?.displayName,
            socket.user?.name,
            socket.user?.username
        ]
            .map(sanitizeText)
            .filter(Boolean);

        const displayName =
            candidates.find(
                (value) =>
                    !isGenericSocketVoiceDisplayNameV3(
                        value
                    )
            ) ||
            'YH Member';

        socket.data.academyVoiceDisplayNameV3 =
            displayName;

        return displayName;
    }

    function leaveAcademyVoiceSignalingRoom(reason = 'left') {
        const roomId = sanitizeText(socket.data?.academyVoiceRoomId || '');
        if (!roomId) return;

        const signalingRoom = getAcademyVoiceSignalingRoom(roomId);

        socket.to(signalingRoom).emit('academyVoice:peerLeft', {
            roomId,
            socketId: socket.id,
            userId: socket.user?.id || '',
            reason
        });

        socket.leave(signalingRoom);
        socket.data.academyVoiceRoomId = '';
    }

    function isTargetSocketInAcademyVoiceRoom(roomId = '', targetSocketId = '') {
        const signalingRoom = getAcademyVoiceSignalingRoom(roomId);
        const roomMembers = io.sockets.adapter.rooms.get(signalingRoom);

        return Boolean(roomMembers && roomMembers.has(targetSocketId));
    }


    socket.on('academyVoice:join', async (payload = {}, ack) => {
        const sendAck = (response = {}) => {
            if (typeof ack === 'function') {
                try {
                    ack(response);
                } catch (_) {}
            }
        };

        try {
            const roomId = sanitizeText(payload.roomId || payload.room_id);

            if (!roomId) {
                const response = {
                    success: false,
                    roomId: '',
                    message: 'Missing live voice room id.'
                };

                sendAck(response);
                socket.emit('academyVoice:error', response);
                return;
            }

            let allowed = false;
            let lastAccessMessage = '';

            for (let attempt = 1; attempt <= 4; attempt += 1) {
                allowed = await canUserAccessLiveRoom(socket.user.id, roomId);

                if (allowed) break;

                try {
                    if (
                        typeof realtimeSupabaseRepo !== 'undefined' &&
                        realtimeSupabaseRepo &&
                        typeof realtimeSupabaseRepo.joinLiveRoom === 'function'
                    ) {
                        await realtimeSupabaseRepo.joinLiveRoom({
                            userId: socket.user.id,
                            roomId
                        });
                    }
                } catch (joinError) {
                    lastAccessMessage = sanitizeText(joinError && joinError.message ? joinError.message : '');
                }

                allowed = await canUserAccessLiveRoom(socket.user.id, roomId);

                if (allowed) break;

                await new Promise((resolve) => setTimeout(resolve, attempt * 180));
            }

            if (!allowed) {
                const response = {
                    success: false,
                    roomId,
                    message: lastAccessMessage || 'You must join this live room before voice can connect.'
                };

                sendAck(response);
                socket.emit('academyVoice:error', response);
                return;
            }

            await hydrateSocketVoiceDisplayNameV3();

            const previousRoomId = sanitizeText(socket.data?.academyVoiceRoomId || '');

            if (previousRoomId && previousRoomId !== roomId) {
                leaveAcademyVoiceSignalingRoom('switched-room');
            }

            const signalingRoom = getAcademyVoiceSignalingRoom(roomId);
            const currentSocketIds = Array.from(io.sockets.adapter.rooms.get(signalingRoom) || []);

            const peers = currentSocketIds
                .filter((socketId) => socketId !== socket.id)
                .map((socketId) => {
                    const peerSocket = io.sockets.sockets.get(socketId);

                    return {
                        socketId,
                        userId: sanitizeText(peerSocket?.user?.id),
                        displayName: sanitizeText(
                            peerSocket?.data
                                ?.academyVoiceDisplayNameV3 ||
                            peerSocket?.user?.fullName ||
                            peerSocket?.user?.displayName ||
                            peerSocket?.user?.name ||
                            peerSocket?.user?.username ||
                            'YH Member'
                        )
                    };
                })
                .filter((peer) => peer.socketId);

            socket.join(signalingRoom);
            socket.data.academyVoiceRoomId = roomId;

            const response = {
                success: true,
                roomId,
                socketId: socket.id,
                peers
            };

            sendAck(response);

            socket.emit('academyVoice:joined', response);

            socket.emit('academyVoice:peers', {
                roomId,
                peers
            });

            socket.to(signalingRoom).emit('academyVoice:peerJoined', {
                roomId,
                socketId: socket.id,
                userId: socket.user.id,
                displayName: getSocketVoiceDisplayName()
            });
        } catch (error) {
            console.error('academyVoice:join error:', error);

            const response = {
                success: false,
                roomId: sanitizeText(payload && (payload.roomId || payload.room_id) ? (payload.roomId || payload.room_id) : ''),
                message: error && error.message
                    ? sanitizeText(error.message)
                    : 'Failed to join voice signaling.'
            };

            sendAck(response);
            socket.emit('academyVoice:error', response);
        }
    });

    socket.on('academyVoice:offer', async (payload = {}) => {
        try {
            const roomId = sanitizeText(payload.roomId || payload.room_id);
            const targetSocketId = sanitizeText(payload.targetSocketId);
            const offer = payload.offer;

            if (!roomId || !targetSocketId || !offer) return;
            if (!(await canUserAccessLiveRoom(socket.user.id, roomId))) return;
            if (!isTargetSocketInAcademyVoiceRoom(roomId, targetSocketId)) return;

            io.to(targetSocketId).emit('academyVoice:offer', {
                roomId,
                fromSocketId: socket.id,
                fromUserId: socket.user.id,
                fromDisplayName: getSocketVoiceDisplayName(),
                offer
            });
        } catch (error) {
            console.error('academyVoice:offer error:', error);
        }
    });

    socket.on('academyVoice:answer', async (payload = {}) => {
        try {
            const roomId = sanitizeText(payload.roomId || payload.room_id);
            const targetSocketId = sanitizeText(payload.targetSocketId);
            const answer = payload.answer;

            if (!roomId || !targetSocketId || !answer) return;
            if (!(await canUserAccessLiveRoom(socket.user.id, roomId))) return;
            if (!isTargetSocketInAcademyVoiceRoom(roomId, targetSocketId)) return;

            io.to(targetSocketId).emit('academyVoice:answer', {
                roomId,
                fromSocketId: socket.id,
                fromUserId: socket.user.id,
                fromDisplayName: getSocketVoiceDisplayName(),
                answer
            });
        } catch (error) {
            console.error('academyVoice:answer error:', error);
        }
    });

    socket.on('academyVoice:ice', async (payload = {}) => {
        try {
            const roomId = sanitizeText(payload.roomId || payload.room_id);
            const targetSocketId = sanitizeText(payload.targetSocketId);
            const candidate = payload.candidate;

            if (!roomId || !targetSocketId || !candidate) return;
            if (!(await canUserAccessLiveRoom(socket.user.id, roomId))) return;
            if (!isTargetSocketInAcademyVoiceRoom(roomId, targetSocketId)) return;

            io.to(targetSocketId).emit('academyVoice:ice', {
                roomId,
                fromSocketId: socket.id,
                candidate
            });
        } catch (error) {
            console.error('academyVoice:ice error:', error);
        }
    });

    socket.on('academyVoice:mute', (payload = {}) => {
        const roomId = sanitizeText(payload.roomId || payload.room_id || socket.data?.academyVoiceRoomId || '');
        if (!roomId) return;

        socket.to(getAcademyVoiceSignalingRoom(roomId)).emit('academyVoice:peerMuted', {
            roomId,
            socketId: socket.id,
            userId: socket.user.id,
            muted: payload.muted === true
        });
    });

    socket.on('academyVoice:leave', () => {
        leaveAcademyVoiceSignalingRoom('left');
    });
    socket.on('disconnect', () => {
        leaveAcademyVoiceSignalingRoom('disconnect');
        console.log('❌ A hustler disconnected:', socket.id);
    });
});

// --- 🛡️ SECURITY PACKAGES ---
const rateLimit = require('express-rate-limit');

const ACADEMY_UPLOADS_ROOT = path.resolve(
    sanitizeText(process.env.PERSISTENT_UPLOADS_DIR) || path.join(__dirname, 'public', 'uploads')
);
const ACADEMY_FEED_UPLOAD_DIR = path.join(ACADEMY_UPLOADS_ROOT, 'academy-feed');
const ACADEMY_PROFILE_UPLOAD_DIR = path.join(ACADEMY_UPLOADS_ROOT, 'academy-profile');
const ACADEMY_MESSAGE_UPLOAD_DIR = path.join(ACADEMY_UPLOADS_ROOT, 'academy-messages');
const ACADEMY_FEED_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ACADEMY_FEED_MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const ACADEMY_FEED_UPLOAD_RECEIPT_TTL_MS = 60 * 60 * 1000;
const ACADEMY_PROFILE_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const ACADEMY_MESSAGE_MAX_FILE_BYTES = 50 * 1024 * 1024;

function sanitizeUploadSegment(value = '') {
    return String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80) || 'file';
}

function safeDecodeUploadHeaderValue(value = '') {
    const raw = sanitizeText(value);
    if (!raw) return '';
    try {
        return decodeURIComponent(raw);
    } catch (_) {
        return raw;
    }
}

function getUploadExtFromMime(mime = '') {
    const clean = sanitizeText(mime).toLowerCase().split(';')[0];

    const map = {
        'image/jpeg': '.jpg',
        'image/jpg': '.jpg',
        'image/png': '.png',
        'image/webp': '.webp',
        'image/gif': '.gif',
        'image/avif': '.avif',
        'image/svg+xml': '.svg',
        'video/mp4': '.mp4',
        'video/quicktime': '.mov',
        'video/webm': '.webm',
        'video/ogg': '.ogv',
        'video/x-matroska': '.mkv',
        'application/pdf': '.pdf',
        'text/plain': '.txt',
        'text/csv': '.csv',
        'application/json': '.json',
        'application/zip': '.zip',
        'application/x-zip-compressed': '.zip',
        'application/msword': '.doc',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
        'application/vnd.ms-excel': '.xls',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
        'application/vnd.ms-powerpoint': '.ppt',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation': '.pptx'
    };

    return map[clean] || '';
}

function getAcademyUploadKind(mime = '') {
    const clean = sanitizeText(mime).toLowerCase().split(';')[0];
    if (clean.startsWith('image/')) return 'image';
    if (clean.startsWith('video/')) return 'video';
    return '';
}

/* PATCH: Academy feed binary signature and receipt verification v4 */
function academyFeedBase64UrlEncodeV4(value = '') {
    return Buffer
        .from(String(value || ''), 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/g, '');
}

function academyFeedBase64UrlDecodeV4(value = '') {
    const clean = sanitizeText(value);

    const normalized =
        clean
            .replace(/-/g, '+')
            .replace(/_/g, '/');

    const padding =
        normalized.length % 4
            ? '='.repeat(
                4 -
                (
                    normalized.length %
                    4
                )
            )
            : '';

    return Buffer
        .from(
            normalized + padding,
            'base64'
        )
        .toString('utf8');
}

function detectAcademyFeedMediaSignatureV4(
    buffer = Buffer.alloc(0),
    declaredMimeType = ''
) {
    if (
        !Buffer.isBuffer(buffer) ||
        buffer.length < 4
    ) {
        return null;
    }

    const declaredMime =
        sanitizeText(
            declaredMimeType
        )
            .toLowerCase()
            .split(';')[0];

    const hex =
        buffer
            .subarray(
                0,
                Math.min(
                    buffer.length,
                    32
                )
            )
            .toString('hex');

    if (
        hex.startsWith('ffd8ff')
    ) {
        return {
            kind: 'image',
            mimeType: 'image/jpeg',
            extension: '.jpg'
        };
    }

    if (
        hex.startsWith(
            '89504e470d0a1a0a'
        )
    ) {
        return {
            kind: 'image',
            mimeType: 'image/png',
            extension: '.png'
        };
    }

    const sixByteAscii =
        buffer
            .subarray(
                0,
                Math.min(
                    6,
                    buffer.length
                )
            )
            .toString('ascii');

    if (
        sixByteAscii === 'GIF87a' ||
        sixByteAscii === 'GIF89a'
    ) {
        return {
            kind: 'image',
            mimeType: 'image/gif',
            extension: '.gif'
        };
    }

    if (
        buffer.length >= 12 &&
        buffer
            .subarray(0, 4)
            .toString('ascii') ===
            'RIFF' &&
        buffer
            .subarray(8, 12)
            .toString('ascii') ===
            'WEBP'
    ) {
        return {
            kind: 'image',
            mimeType: 'image/webp',
            extension: '.webp'
        };
    }

    if (
        buffer.length >= 12 &&
        buffer
            .subarray(4, 8)
            .toString('ascii') ===
            'ftyp'
    ) {
        const brand =
            buffer
                .subarray(8, 12)
                .toString('ascii')
                .toLowerCase();

        if (
            [
                'avif',
                'avis'
            ].includes(brand)
        ) {
            return {
                kind: 'image',
                mimeType: 'image/avif',
                extension: '.avif'
            };
        }

        if (
            [
                'heic',
                'heix',
                'hevc',
                'hevx',
                'mif1',
                'msf1'
            ].includes(brand)
        ) {
            return {
                kind: 'image',

                mimeType:
                    declaredMime ===
                    'image/heif'
                        ? 'image/heif'
                        : 'image/heic',

                extension:
                    declaredMime ===
                    'image/heif'
                        ? '.heif'
                        : '.heic'
            };
        }

        if (
            brand ===
            'qt  '
        ) {
            return {
                kind: 'video',
                mimeType: 'video/quicktime',
                extension: '.mov'
            };
        }

        if (
            [
                'isom',
                'iso2',
                'iso3',
                'iso4',
                'iso5',
                'iso6',
                'mp41',
                'mp42',
                'avc1',
                'dash',
                'm4v ',
                'm4v1',
                '3gp4',
                '3gp5'
            ].includes(brand)
        ) {
            return {
                kind: 'video',
                mimeType: 'video/mp4',
                extension: '.mp4'
            };
        }

        return null;
    }

    if (
        hex.startsWith(
            '1a45dfa3'
        )
    ) {
        return {
            kind: 'video',

            mimeType:
                declaredMime ===
                'video/x-matroska'
                    ? 'video/x-matroska'
                    : 'video/webm',

            extension:
                declaredMime ===
                'video/x-matroska'
                    ? '.mkv'
                    : '.webm'
        };
    }

    if (
        buffer
            .subarray(0, 4)
            .toString('ascii') ===
        'OggS'
    ) {
        return {
            kind: 'video',
            mimeType: 'video/ogg',
            extension: '.ogv'
        };
    }

    return null;
}

function createAcademyFeedUploadReceiptV4({
    userId = '',
    media = {}
} = {}) {
    const cleanUserId =
        sanitizeText(userId);

    const secret =
        sanitizeText(
            process.env.JWT_SECRET
        );

    if (
        !cleanUserId ||
        !secret
    ) {
        throw new Error(
            'Academy media receipt signing is unavailable.'
        );
    }

    const issuedAt =
        Date.now();

    const payload = {
        version: 4,

        userId:
            cleanUserId,

        url:
            sanitizeText(
                media.url
            ),

        kind:
            sanitizeText(
                media.kind
            ).toLowerCase(),

        mimeType:
            sanitizeText(
                media.mimeType
            ).toLowerCase(),

        sizeBytes:
            Number(
                media.sizeBytes ||
                0
            ) ||
            0,

        sha256:
            sanitizeText(
                media.sha256
            ),

        issuedAt,

        expiresAt:
            issuedAt +
            ACADEMY_FEED_UPLOAD_RECEIPT_TTL_MS
    };

    const encodedPayload =
        academyFeedBase64UrlEncodeV4(
            JSON.stringify(
                payload
            )
        );

    const signature =
        crypto
            .createHmac(
                'sha256',
                secret
            )
            .update(
                encodedPayload
            )
            .digest('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/g, '');

    return `${encodedPayload}.${signature}`;
}

async function verifyAcademyFeedUploadReceiptV4(
    receipt = '',
    expectedUserId = ''
) {
    const cleanReceipt =
        sanitizeText(receipt);

    const cleanExpectedUserId =
        sanitizeText(
            expectedUserId
        );

    const secret =
        sanitizeText(
            process.env.JWT_SECRET
        );

    if (
        !cleanReceipt ||
        !cleanExpectedUserId ||
        !secret
    ) {
        const error =
            new Error(
                'Invalid Academy media receipt.'
            );

        error.statusCode = 400;
        throw error;
    }

    const [
        encodedPayload,
        providedSignature,
        ...extraParts
    ] = cleanReceipt.split('.');

    if (
        !encodedPayload ||
        !providedSignature ||
        extraParts.length
    ) {
        const error =
            new Error(
                'Invalid Academy media receipt.'
            );

        error.statusCode = 400;
        throw error;
    }

    const expectedSignature =
        crypto
            .createHmac(
                'sha256',
                secret
            )
            .update(
                encodedPayload
            )
            .digest('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/g, '');

    const providedBuffer =
        Buffer.from(
            providedSignature
        );

    const expectedBuffer =
        Buffer.from(
            expectedSignature
        );

    if (
        providedBuffer.length !==
            expectedBuffer.length ||
        !crypto.timingSafeEqual(
            providedBuffer,
            expectedBuffer
        )
    ) {
        const error =
            new Error(
                'Invalid Academy media receipt.'
            );

        error.statusCode = 400;
        throw error;
    }

    let payload;

    try {
        payload =
            JSON.parse(
                academyFeedBase64UrlDecodeV4(
                    encodedPayload
                )
            );
    } catch (_) {
        const error =
            new Error(
                'Invalid Academy media receipt.'
            );

        error.statusCode = 400;
        throw error;
    }

    const url =
        sanitizeText(
            payload?.url
        );

    const fileName =
        path.basename(
            url
        );

    const canonicalUrl =
        fileName
            ? `/uploads/academy-feed/${fileName}`
            : '';

    if (
        Number(
            payload?.version
        ) !== 4 ||
        sanitizeText(
            payload?.userId
        ) !==
            cleanExpectedUserId ||
        !url ||
        url !== canonicalUrl ||
        Number(
            payload?.expiresAt
        ) <= Date.now()
    ) {
        const error =
            new Error(
                'Academy media receipt expired or does not match this user.'
            );

        error.statusCode = 400;
        throw error;
    }

    const kind =
        sanitizeText(
            payload?.kind
        ).toLowerCase();

    const mimeType =
        sanitizeText(
            payload?.mimeType
        ).toLowerCase();

    const sizeBytes =
        Number(
            payload?.sizeBytes ||
            0
        ) ||
        0;

    if (
        ![
            'image',
            'video'
        ].includes(kind) ||
        !mimeType.startsWith(
            `${kind}/`
        ) ||
        !sizeBytes
    ) {
        const error =
            new Error(
                'Invalid Academy media receipt.'
            );

        error.statusCode = 400;
        throw error;
    }

    const filePath =
        path.join(
            ACADEMY_FEED_UPLOAD_DIR,
            fileName
        );

    let stat;

    try {
        if (academyPhotoStorage.isPhotoFilename(fileName)) {
            const storedSize = await academyPhotoStorage.size('feed', fileName);
            if (storedSize === null) throw Object.assign(new Error('Uploaded Academy photo was not found.'), { statusCode: 404 });
            stat = { isFile: () => true, size: storedSize };
        } else {
            stat = await fs.promises.stat(filePath);
        }
    } catch (cause) {
        if (academyPhotoStorage.isPhotoFilename(fileName) && cause.statusCode !== 404) throw cause;
        const error =
            new Error(
                'Uploaded Academy media is no longer available.'
            );

        error.statusCode = 404;
        throw error;
    }

    if (
        !stat.isFile() ||
        stat.size !==
            sizeBytes
    ) {
        const error =
            new Error(
                'Uploaded Academy media failed verification.'
            );

        error.statusCode = 400;
        throw error;
    }

    return {
        receiptVersion: 4,
        url,
        kind,
        mimeType,
        sizeBytes,

        sha256:
            sanitizeText(
                payload?.sha256
            )
    };
}

async function saveAcademyFeedUploadToLocal({
    buffer,
    detectedMedia = {},
    originalName = '',
    userId = ''
}) {
    const safeUserId =
        sanitizeUploadSegment(
            userId ||
            'member'
        );

    const decodedOriginalName =
        safeDecodeUploadHeaderValue(
            originalName ||
            'upload'
        );

    const baseOriginalName =
        path.basename(
            decodedOriginalName ||
            'upload'
        );

    const safeBaseName =
        sanitizeUploadSegment(
            path.basename(
                baseOriginalName,
                path.extname(
                    baseOriginalName
                )
            ) ||
            'upload'
        );

    const canonicalMimeType =
        sanitizeText(
            detectedMedia.mimeType
        ).toLowerCase();

    const canonicalKind =
        sanitizeText(
            detectedMedia.kind
        ).toLowerCase();

    const canonicalExtension =
        sanitizeText(
            detectedMedia.extension
        ).toLowerCase();

    if (
        ![
            'image',
            'video'
        ].includes(
            canonicalKind
        ) ||
        !canonicalMimeType.startsWith(
            `${canonicalKind}/`
        ) ||
        !canonicalExtension.startsWith(
            '.'
        )
    ) {
        throw new Error(
            'Unsupported Academy media signature.'
        );
    }

    const cloudPhoto = canonicalKind === 'image' && academyPhotoStorage.enabled;
    if (canonicalKind === 'image' && process.env.VERCEL === '1' && !cloudPhoto) throw Object.assign(new Error('Persistent photo storage is not configured.'), { statusCode: 503 });
    const fileName = cloudPhoto
        ? await academyPhotoStorage.save('feed', buffer, canonicalMimeType)
        : `${Date.now()}_${safeUserId}_${crypto.randomBytes(6).toString('hex')}_${safeBaseName}${canonicalExtension}`;

    if (!cloudPhoto) {
        await fs.promises.mkdir(ACADEMY_FEED_UPLOAD_DIR, { recursive: true });
        await fs.promises.writeFile(path.join(ACADEMY_FEED_UPLOAD_DIR, fileName), buffer);
    }

    return {
        url:
            `/uploads/academy-feed/${fileName}`,

        kind:
            canonicalKind,

        mimeType:
            canonicalMimeType,

        sizeBytes:
            buffer.length,

        sha256:
            crypto
                .createHash(
                    'sha256'
                )
                .update(
                    buffer
                )
                .digest('hex'),

        originalName:
            baseOriginalName
    };
}

if (
    typeof academyCommunityRepo
        ?.setCommunityMediaReceiptVerifierV4 ===
    'function'
) {
    academyCommunityRepo
        .setCommunityMediaReceiptVerifierV4(
            verifyAcademyFeedUploadReceiptV4
        );
}
/* END PATCH: Academy feed binary signature and receipt verification v4 */
async function saveAcademyMessageUploadToLocal({ buffer, mimeType = '', originalName = '', userId = '' }) {
    const cleanMimeType = sanitizeText(mimeType || 'application/octet-stream').toLowerCase().split(';')[0] || 'application/octet-stream';
    const safeUserId = sanitizeUploadSegment(userId || 'member');

    const decodedOriginalName = safeDecodeUploadHeaderValue(originalName || 'upload');
    const baseOriginalName = path.basename(decodedOriginalName || 'upload');
    const fileExtFromName = path.extname(baseOriginalName).toLowerCase();
    const safeBaseName = sanitizeUploadSegment(path.basename(baseOriginalName, fileExtFromName) || 'upload');

    const fileExt =
        fileExtFromName ||
        getUploadExtFromMime(cleanMimeType) ||
        '.bin';

    const fileName = `${Date.now()}_${safeUserId}_${crypto.randomBytes(6).toString('hex')}_${safeBaseName}${fileExt}`;

    await fs.promises.mkdir(ACADEMY_MESSAGE_UPLOAD_DIR, { recursive: true });

    const filePath = path.join(ACADEMY_MESSAGE_UPLOAD_DIR, fileName);
    await fs.promises.writeFile(filePath, buffer);

    return {
        url: `/uploads/academy-messages/${fileName}`,
        kind: cleanMimeType.startsWith('image/')
            ? 'image'
            : cleanMimeType.startsWith('video/')
                ? 'video'
                : 'file',
        mimeType: cleanMimeType,
        sizeBytes: buffer.length,
        originalName: baseOriginalName || fileName
    };
}

async function saveAcademyProfileUploadToLocal({
    buffer,
    mimeType = '',
    originalName = '',
    userId = '',
    assetKind = ''
}) {
    const cleanMimeType = sanitizeText(mimeType || 'image/jpeg').toLowerCase().split(';')[0] || 'image/jpeg';
    const safeUserId = sanitizeUploadSegment(userId || 'member');
    const safeAssetKind = sanitizeUploadSegment(assetKind || 'profile');

    const decodedOriginalName = safeDecodeUploadHeaderValue(originalName || 'upload');
    const baseOriginalName = path.basename(decodedOriginalName || 'upload');
    const fileExtFromName = path.extname(baseOriginalName).toLowerCase();
    const safeBaseName = sanitizeUploadSegment(
        path.basename(baseOriginalName, fileExtFromName) || safeAssetKind || 'profile'
    );

    const fileExt =
        fileExtFromName ||
        getUploadExtFromMime(cleanMimeType) ||
        '.jpg';

    const fileName = `${Date.now()}_${safeUserId}_${safeAssetKind}_${crypto.randomBytes(6).toString('hex')}_${safeBaseName}${fileExt}`;

    if (academyPhotoStorage.enabled) {
        const detected = detectAcademyFeedMediaSignatureV4(buffer, cleanMimeType);
        if (detected?.kind !== 'image') throw Object.assign(new Error('Unsupported profile image.'), { statusCode: 400 });
        const cloudName = await academyPhotoStorage.save('profile', buffer, detected.mimeType);
        return { url: '/uploads/academy-photo/' + cloudName, kind: 'image', mimeType: detected.mimeType, sizeBytes: buffer.length, originalName: baseOriginalName, storage: 'supabase' };
    }
    if (process.env.VERCEL === '1') throw Object.assign(new Error('Persistent photo storage is not configured.'), { statusCode: 503 });

    try {
        await fs.promises.mkdir(ACADEMY_PROFILE_UPLOAD_DIR, { recursive: true });

        const filePath = path.join(ACADEMY_PROFILE_UPLOAD_DIR, fileName);
        await fs.promises.writeFile(filePath, buffer);

        return {
            url: `/uploads/academy-profile/${fileName}`,
            kind: 'image',
            mimeType: cleanMimeType,
            sizeBytes: buffer.length,
            originalName: baseOriginalName,
            storage: 'local'
        };
    } catch (error) {
        console.warn('academy profile local upload fallback:', error?.message || error);

        /*
          Vercel/serverless deployments may not support persistent local writes.
          For profile assets, return a compact inline data URL fallback so the
          profile save can still persist instead of failing with 500.
        */
        return {
            url: `data:${cleanMimeType};base64,${buffer.toString('base64')}`,
            kind: 'image',
            mimeType: cleanMimeType,
            sizeBytes: buffer.length,
            originalName: baseOriginalName,
            storage: 'inline-data-url'
        };
    }
}


app.use(cors({
    origin:
        yhCorsOriginCallback,

    credentials:
        true
}));

/*
 * Convert deliberate CORS denials into a clean
 * client response instead of exposing an Express
 * development stack trace.
 */
app.use((error, req, res, next) => {
    if (
        error &&
        error.message ===
            'Not allowed by CORS'
    ) {
        return res.status(403).json({
            success: false,
            code: 'cors_origin_denied',
            message:
                'This request origin is not allowed.'
        });
    }

    return next(error);
});

/* PATCH: Server Admin Broadcast Supabase helpers */
async function createServerAdminBroadcastWithSupabaseSync(payload = {}, { stableId = '' } = {}) {
  const collection = firestore.collection('adminBroadcasts');
  const ref = stableId ? collection.doc(stableId) : await collection.add(payload);
  if (stableId) {
    try {
      await ref.create(payload);
    } catch (error) {
      if (error?.code !== 6 && error?.code !== 'already-exists' && error?.code !== 'ALREADY_EXISTS') throw error;
      const saved = await ref.get();
      if (!saved.exists) throw error;
      payload = saved.data();
    }
  }

  try {
    const sourceDocumentPath = `adminBroadcasts/${ref.id}`;

    await adminBroadcastSupabaseRepo.upsertAdminBroadcastRecord(
      adminBroadcastSupabaseRepo.buildAdminBroadcastPayload({
        sourceCollectionPath: 'adminBroadcasts',
        sourceDocumentId: ref.id,
        sourceDocumentPath,
        data: {
          ...(payload && typeof payload === 'object' ? payload : {}),
          id: ref.id,
          dualSyncedFrom: 'server',
          dualSyncedAt: new Date().toISOString()
        }
      })
    );
  } catch (error) {
    console.error('Server Admin Broadcast Supabase dual-sync failed:', error?.message || error);
  }

  return ref;
}
/* END PATCH: Server Admin Broadcast Supabase helpers */

function stripeUnixSecondsToIso(value) {
    const seconds = Number(value);

    if (!Number.isFinite(seconds) || seconds <= 0) {
        return '';
    }

    return new Date(seconds * 1000).toISOString();
}

function getStripeExpandableId(value) {
    if (!value) return '';

    if (typeof value === 'string') {
        return sanitizeText(value);
    }

    if (typeof value === 'object') {
        return sanitizeText(value.id || '');
    }

    return '';
}

async function resolveStripeInvoiceSubscriptionContext(invoice = {}) {
    const parentSubscriptionDetails =
        invoice.parent?.subscription_details &&
        typeof invoice.parent.subscription_details === 'object'
            ? invoice.parent.subscription_details
            : invoice.subscription_details &&
              typeof invoice.subscription_details === 'object'
                ? invoice.subscription_details
                : {};

    let lookupFailed = false;
    let subscription =
        invoice.subscription &&
        typeof invoice.subscription === 'object'
            ? invoice.subscription
            : null;

    let subscriptionId = getStripeExpandableId(
        parentSubscriptionDetails.subscription ||
        invoice.subscription
    );

    let metadata =
        parentSubscriptionDetails.metadata &&
        typeof parentSubscriptionDetails.metadata === 'object'
            ? parentSubscriptionDetails.metadata
            : subscription?.metadata &&
              typeof subscription.metadata === 'object'
                ? subscription.metadata
                : {};

    if (
        subscriptionId &&
        (
            !subscription ||
            !sanitizeText(metadata.kind) ||
            !sanitizeText(metadata.paymentLedgerId)
        )
    ) {
        try {
            const fetchedSubscription =
                await getStripeClient()
                    .subscriptions
                    .retrieve(subscriptionId);

            if (
                fetchedSubscription &&
                typeof fetchedSubscription === 'object'
            ) {
                subscription = fetchedSubscription;

                if (
                    !sanitizeText(metadata.kind) ||
                    !sanitizeText(metadata.paymentLedgerId)
                ) {
                    metadata =
                        fetchedSubscription.metadata &&
                        typeof fetchedSubscription.metadata === 'object'
                            ? fetchedSubscription.metadata
                            : metadata;
                }
            }
        } catch (error) {
            lookupFailed = true;
            console.warn(
                'Stripe invoice subscription lookup skipped:',
                error?.message || error
            );
        }
    }

    subscriptionId =
        subscriptionId ||
        getStripeExpandableId(subscription);

    return {
        lookupFailed,
        subscription,
        subscriptionId,
        metadata,
        customerId:
            getStripeExpandableId(
                subscription?.customer ||
                invoice.customer
            ),
        expiresAt:
            stripeUnixSecondsToIso(
                subscription?.current_period_end ||
                parentSubscriptionDetails.current_period_end ||
                invoice.period_end
            )
    };
}

function mapStripeSubscriptionEntitlementStatus(subscription = {}) {
    const status =
        sanitizeText(
            subscription.status || ''
        ).toLowerCase();

    if (
        status === 'active' ||
        status === 'trialing'
    ) {
        return 'paid';
    }

    if (
        status === 'past_due' ||
        status === 'unpaid' ||
        status === 'incomplete' ||
        status === 'paused'
    ) {
        return 'failed';
    }

    if (status === 'incomplete_expired') {
        return 'expired';
    }

    if (
        status === 'canceled' ||
        status === 'cancelled'
    ) {
        return 'cancelled';
    }

    return '';
}

async function syncStripeRecurringEntitlementFromMetadata({
    metadata = {},
    entitlementStatus = '',
    subscriptionId = '',
    providerPaymentId = '',
    providerStatus = '',
    expiresAt = '',
    invoiceId = '',
    customerId = '',
    eventType = '',
    cancelAtPeriodEnd = false,
    preservePaymentLedger = false
} = {}) {
    const kind =
        sanitizeText(
            metadata.kind || ''
        ).toLowerCase();

    const paymentLedgerId =
        sanitizeText(
            metadata.paymentLedgerId || ''
        );

    const cleanEntitlementStatus =
        sanitizeText(
            entitlementStatus || ''
        ).toLowerCase();

    if (
        !paymentLedgerId ||
        !cleanEntitlementStatus ||
        (
            kind !== 'verified_badge' &&
            kind !== 'academy_learn_from_access'
        )
    ) {
        return false;
    }

    const context = {
        provider:
            'stripe',

        providerPaymentId:
            sanitizeText(
                providerPaymentId ||
                subscriptionId ||
                invoiceId
            ),

        providerSubscriptionId:
            sanitizeText(
                subscriptionId
            ),

        providerStatus:
            sanitizeText(
                providerStatus ||
                cleanEntitlementStatus
            ),

        paymentMethod:
            'card_bank_wallet',

        paymentLedgerId,

        userId:
            sanitizeText(
                metadata.userId
            ),

        userEmail:
            sanitizeText(
                metadata.userEmail
            ),

        verifiedBy:
            'stripe-webhook',

        expiresAt:
            sanitizeText(
                expiresAt
            ),

        metadata: {
            stripeSubscriptionId:
                sanitizeText(
                    subscriptionId
                ),

            stripeInvoiceId:
                sanitizeText(
                    invoiceId
                ),

            stripeCustomerId:
                sanitizeText(
                    customerId
                ),

            stripeEventType:
                sanitizeText(
                    eventType
                ),

            stripeLifecycleStatus:
                cleanEntitlementStatus
        }
    };

    if (kind === 'verified_badge') {
        const payment =
            await resolveYHVerifiedBadgePaymentFromWebhook(
                paymentLedgerId,
                ''
            );

        if (!payment) {
            return false;
        }

        const division = normalizeYHVerifiedBadgeDivision(metadata.badgeDivision);
        const owner = sanitizeText(metadata.userId);
        if (!owner || payment.payerUid !== owner || !division || payment.sourceDivision !== division ||
            payment.provider !== 'stripe' || !subscriptionId) return false;

        // A period-end update is not a renewal payment. Preserve the paid record
        // and the precisely bounded entitlement written by the unsubscribe route.
        if (eventType === 'customer.subscription.updated' && cancelAtPeriodEnd) return true;
        const userSnap = await firestore.collection('users').doc(owner).get();
        const current = userSnap.exists ? userSnap.data()?.verificationBadges?.[division] : null;
        const currentSubscriptionId = sanitizeText(current?.providerSubscriptionId || current?.stripeSubscriptionId);
        if (currentSubscriptionId && currentSubscriptionId !== subscriptionId) return true;
        if (current?.cancelAtPeriodEnd === true && currentSubscriptionId === subscriptionId) return true;

        await syncYHVerifiedBadgePaymentStatus(
            payment,
            cleanEntitlementStatus,
            {
                ...context,
                preservePaymentLedger,

                badgeDivision:
                    sanitizeText(
                        metadata.badgeDivision
                    ),

                billingPlan:
                    sanitizeText(
                        metadata.billingPlan ||
                        'monthly'
                    )
            }
        );

        return true;
    }

    const payment =
        await resolveYHLearnFromPaymentFromWebhook(
            paymentLedgerId,
            ''
        );

    if (!payment) {
        return false;
    }

    await syncYHLearnFromAccessPaymentStatus(
        payment,
        cleanEntitlementStatus,
        {
            ...context,

            accessType:
                sanitizeText(
                    metadata.accessType ||
                    'monthly'
                )
        }
    );

    return true;
}

// Full refunds affect only the exact Stripe-backed entitlement, not gross payment history.
async function reconcileYHFullStripeBadgeRefund({stripe,sourcePaymentId,intentId,chargeId,live}) {
    const payment = await paymentLedgerRepo.getPaymentRecordById(sourcePaymentId);
    if (!payment || !['verified_badge','verified_badge_renewal'].includes(payment.sourceFeature)) return;
    const uid = sanitizeText(payment.payerUid), division = normalizeYHVerifiedBadgeDivision(payment.sourceDivision);
    if (!uid || !division) throw new Error('Stripe badge refund owner missing.');
    return forExistingBillingAccount(uid, async () => {
        const ref = firestore.collection('users').doc(uid);
        const snap = await ref.get();
        const current = snap.exists ? snap.data()?.verificationBadges?.[division] : null;
        const latest = await paymentLedgerRepo.getPaymentRecordById(sourcePaymentId);
        if (latest.payerUid !== uid || latest.sourceDivision !== division) throw new Error('Stripe refund payment owner changed.');
        const proof = await verifyCurrentFullStripeBadgeRefund({stripe,payment:latest,badge:current,intentId,chargeId,live});
        if (!proof) return;
        const badge = await firestore.runTransaction(async tx => {
            const doc = await tx.get(ref);
            const raw = doc.exists ? doc.data()?.verificationBadges?.[division] : null;
            if (!matchRefundBadge(latest,raw,intentId) || raw.expiresAt !== current.expiresAt ||
                raw.providerPaymentId !== current.providerPaymentId || raw.providerSubscriptionId !== current.providerSubscriptionId) {
                throw new Error('Stripe refund entitlement changed; retry required.');
            }
            const now = new Date().toISOString();
            const payload = refundBadgePayload(raw,proof,now);
            tx.set(ref,{verificationBadges:{[division]:payload},updatedAt:now},{merge:true});
            return payload;
        });
        const user = await syncServerYhuUserToSupabase(ref,'payment:stripe-full-badge-refund');
        const mirror = await syncYHVerifiedBadgeStatusToSupabase({userId:uid,userEmail:latest.payerEmail,userName:latest.payerName,division,badge});
        if (!user || !mirror) throw new Error('Stripe refund entitlement mirror unavailable; retry required.');
        const savedRow = await verifiedBadgeSupabaseRepo.getVerifiedBadgeRecord(uid,division);
        const saved = savedRow ? verifiedBadgeSupabaseRepo.mapVerifiedBadgeRecord(savedRow) : null;
        if (!saved || saved.active !== false || saved.status !== 'refunded' || saved.stripeRefundIntentId !== intentId) {
            throw new Error('Stripe refund entitlement mirror not yet reconciled.');
        }
    });
}


app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    let event = null;

    try {
        const stripe = getStripeClient();
        const signature = req.headers['stripe-signature'];
        const webhookSecret = sanitizeText(process.env.STRIPE_WEBHOOK_SECRET);

        if (webhookSecret) {
            event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
        } else {
            if (process.env.NODE_ENV === 'production' || process.env.YHU_STRIPE_REFERRAL_EXPOSURE_ENABLED === '1' ||
                process.env.YHU_STRIPE_BADGE_RENEWALS_ENABLED === '1') {
                return res.status(500).json({
                    success: false,
                    message: 'A Stripe webhook signing secret is required.'
                });
            }

            event = JSON.parse(Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body || '{}'));
        }
    } catch (error) {
        console.error('stripe webhook signature/parse error:', error);
        return res.status(400).send(`Webhook Error: ${error.message}`);
    }

    try {
        if (process.env.YHU_STRIPE_REFERRAL_EXPOSURE_ENABLED === '1' && supportsStripeReferralAdjustment(event.type)) {
            await reconcileStripeReferralAdjustment({
                stripe: getStripeClient(), event, repository: paymentLedgerRepo, onFullRefund:reconcileYHFullStripeBadgeRefund,
                live: process.env.NODE_ENV === 'production'
            });
            return res.json({ received:true });
        }
        if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
            const session = event.data?.object || {};
            const metadata = session.metadata || {};

            if (metadata.kind === 'verified_badge') {
                if (session.payment_status !== 'paid') return res.json({ received: true });
                const userId = sanitizeText(metadata.userId);
                const division = sanitizeText(metadata.badgeDivision);
                const paymentId = sanitizeText(metadata.paymentLedgerId);
                const requestedSession = sanitizeText(session.id);
                if (!userId || !['academy','federation'].includes(division) ||
                    !/^[a-zA-Z0-9_-]{1,180}$/.test(paymentId) ||
                    session.client_reference_id !== paymentId ||
                    !/^cs_(test|live)_[A-Za-z0-9_]{1,200}$/.test(requestedSession)) {
                    return res.status(400).json({ success:false, message:'Invalid badge checkout reference.' });
                }

                // The browser return is optional. A verified Stripe event uses the
                // same current-checkout and entitlement checks as a signed-in return.
                const result = await reconcileCurrentStripeBadgeCheckout({ userId, division, paymentId, requestedSession });
                if (result.accountMissing) return res.json({ received: true });
                if (result.status !== 200) {
                    // Do not acknowledge a paid checkout until the ledger/commission has
                    // posted. Stripe can retry if records or dependencies are catching up.
                    throw new Error('Paid badge reconciliation did not complete (HTTP ' + result.status + ').');
                }
                return res.json({ received: true });
            }
            if (event.type === 'checkout.session.async_payment_succeeded') return res.json({ received: true });

            if (metadata.kind === 'academy_learn_from_access') {
                const paymentLedgerId = sanitizeText(metadata.paymentLedgerId || session.client_reference_id);

                if (paymentLedgerId && session.payment_status === 'paid') {
                    const payment = await resolveYHLearnFromPaymentFromWebhook(paymentLedgerId, '');

                    if (payment) {
                        await syncYHLearnFromAccessPaymentStatus(payment, 'paid', {
                            provider: 'stripe',
                            providerPaymentId: sanitizeText(session.subscription || session.payment_intent || session.id),
                            providerSubscriptionId: sanitizeText(session.subscription || ''),
                            providerStatus: sanitizeText(session.payment_status || 'paid'),
                            paymentMethod: 'card_bank_wallet',
                            paymentLedgerId,
                            accessType: sanitizeText(metadata.accessType || 'monthly'),
                            userId: sanitizeText(metadata.userId),
                            userEmail: sanitizeText(metadata.userEmail),
                            verifiedBy: 'stripe-webhook',
                            metadata: {
                                stripeCheckoutSessionId: sanitizeText(session.id),
                                stripeSubscriptionId: sanitizeText(session.subscription),
                                stripePaymentIntentId: sanitizeText(session.payment_intent),
                                stripeCustomerId: sanitizeText(session.customer),
                                stripePaymentMode: sanitizeText(session.mode || 'subscription')
                            }
                        });

                        await createServerAdminBroadcastWithSupabaseSync({
                            audience: sanitizeText(payment.payerName || payment.payerEmail || 'YH Member'),
                            subject: 'Academy Learn From subscription confirmed',
                            message: `Stripe subscription confirmed for Academy Learn From access payment ${paymentLedgerId}.`,
                            sentAt: new Date().toISOString(),
                            createdBy: 'stripe-webhook'
                        }).catch(() => null);
                    }
                }
            }

            if (metadata.kind === 'federation_paid_intro' || metadata.kind === 'federation_lead_purchase') {
                const requestId = sanitizeText(metadata.requestId || session.client_reference_id);
                const paymentLedgerId = sanitizeText(metadata.paymentLedgerId);

                if (requestId && session.payment_status === 'paid') {
                    const requestRef = firestore.collection('federationConnectionRequests').doc(requestId);
                    const requestSnap = await requestRef.get();

                    if (requestSnap.exists) {
                        const current = requestSnap.data() || {};
                        const now = Timestamp.now();

                        const paymentPatch = {
                            status: 'paid',
                            adminStatus: 'active',
                            paymentStatus: 'paid',
                            paymentLedgerStatus: 'paid',
                            selectedPaymentProvider: 'stripe',
                            paymentProviderLabel: 'Stripe',
                            paymentMethod: 'card_bank_wallet',
                            payoutStatus: sanitizeText(current.payoutStatus).toLowerCase() === 'paid' ? 'paid' : 'approved',
                            commissionStatus: 'earned',
                            stripeCheckoutSessionId: sanitizeText(session.id),
                            stripePaymentIntentId: sanitizeText(session.payment_intent),
                            stripeCustomerId: sanitizeText(session.customer),
                            stripePaymentMode: sanitizeText(session.mode || 'payment'),
                            paidAt: now,
                            updatedAt: now,
                            paymentUpdatedAt: now
                        };
                        const savedFederationPayment = await paymentLedgerRepo.upsertPaymentRecord({
                            id: paymentLedgerId || sanitizeText(current.paymentLedgerId),
                            sourceDivision: 'federation',
                            sourceFeature: metadata.kind === 'federation_lead_purchase' ? 'lead_purchase' : 'paid_intro',
                            sourceRecordId: requestId,

                            payerUid: sanitizeText(current.requesterUid || metadata.requesterUid),
                            payerEmail: sanitizeText(current.requesterEmail).toLowerCase(),
                            payerName: sanitizeText(current.requesterName || 'Federation Member'),

                            provider: 'stripe',
                            providerOptions: ['stripe', 'oxapay'],
                            providerPaymentId: sanitizeText(session.payment_intent || session.id),
                            providerCheckoutUrl: '',
                            providerStatus: sanitizeText(session.payment_status || 'paid'),

                            amount: Math.max(0, Number(current.pricingAmount || 0)),
                            currency: sanitizeText(current.currency || 'USD').toUpperCase() || 'USD',

                            status: 'paid',
                            paymentMethod: 'card_bank_wallet',

                            platformCommissionAmount: Math.max(0, Number(current.platformCommissionAmount || 0)),
                            operatorPayoutAmount: Math.max(0, Number(current.operatorPayoutAmount || 0)),

                            metadata: {
                                requestId,
                                ownerUid: sanitizeText(current.ownerUid || metadata.ownerUid),
                                leadId: sanitizeText(current.leadId || metadata.leadId),
                                stripeCheckoutSessionId: sanitizeText(session.id),
                                stripePaymentIntentId: sanitizeText(session.payment_intent),
                                sourcePaymentMode: sanitizeText(current.sourcePaymentMode || 'lead_purchase')
                            }
                        });

                        paymentPatch.paymentLedgerId = savedFederationPayment.id;

                        await requestRef.set(paymentPatch, { merge: true });

                        const syncedRequest = {
                            id: requestId,
                            ...current,
                            ...paymentPatch
                        };

                        const federationRecord =
                            await syncFederationConnectionRequestToSupabaseRecord(
                                requestId,
                                syncedRequest,
                                {
                                    source: 'stripe-webhook:checkout-session-completed'
                                }
                            );

                        if (!federationRecord) {
                            throw new Error(
                                'Stripe Federation paid request Supabase sync failed.'
                            );
                        }

                        const academyEconomySynced =
                            await syncStripePaidFederationRequestToAcademyEconomy(
                                syncedRequest,
                                'stripe_checkout_completed'
                            );

                        await recordVerifiedFederationPaidConnectionInfluenceV1(
                            syncedRequest,
                            {
                                provider: 'stripe',
                                requestId,

                                requesterUid:
                                    sanitizeText(
                                        current.requesterUid ||
                                        metadata.requesterUid
                                    ),

                                paymentLedgerId:
                                    paymentLedgerId ||
                                    sanitizeText(
                                        current.paymentLedgerId
                                    ),

                                paymentMethod:
                                    'card_bank_wallet',

                                sourcePaymentMode:
                                    metadata.kind ===
                                    'federation_lead_purchase'
                                        ? 'lead_purchase'
                                        : 'paid_intro'
                            }
                        );

                        await createServerAdminBroadcastWithSupabaseSync({
                            audience: sanitizeText(current.requesterName || current.requesterEmail || 'Federation Member'),
                            subject: 'Federation paid introduction payment confirmed',
                            message: academyEconomySynced
                                ? `Stripe payment confirmed for Federation request ${requestId}. Academy earnings mirror was updated.`
                                : `Stripe payment confirmed for Federation request ${requestId}. Academy mirror is waiting for a matched lead.`,
                            sentAt: new Date().toISOString(),
                            createdBy: 'stripe-webhook'
                        }).catch(() => null);
                    }
                }
            }
        }

        if (
            event.type === 'invoice.paid' ||
            event.type === 'invoice.payment_failed'
        ) {
            const invoice =
                event.data?.object || {};

            const subscriptionContext =
                await resolveStripeInvoiceSubscriptionContext(
                    invoice
                );

            if (process.env.YHU_STRIPE_BADGE_RENEWALS_ENABLED === '1' &&
                invoice.billing_reason === 'subscription_cycle' && subscriptionContext.lookupFailed) {
                throw new Error('Stripe renewal subscription could not be resolved; retry required.');
            }
            const separateBadgeRenewals = process.env.YHU_STRIPE_BADGE_RENEWALS_ENABLED === '1' &&
                subscriptionContext.metadata?.kind === 'verified_badge' &&
                subscriptionContext.metadata?.billingPlan === 'monthly';
            if (separateBadgeRenewals && event.type === 'invoice.paid') {
                // Initial checkout has its own verified event. Never credit it
                // again as a renewal, including out-of-order Stripe delivery.
                if (invoice.billing_reason !== 'subscription_cycle') return res.json({received:true});
                const live = process.env.NODE_ENV === 'production';
                if (event.livemode !== live) throw new Error('Stripe renewal webhook mode mismatch.');
                const metadata = subscriptionContext.metadata;
                const payment = await paymentLedgerRepo.getPaymentRecordById(sanitizeText(metadata.paymentLedgerId));
                const rawBadge = !payment.metadata?.stripeSubscriptionId && !sanitizeText(payment.providerPaymentId).startsWith('sub_')
                    ? await verifiedBadgeSupabaseRepo.getVerifiedBadgeRecord(payment.payerUid,payment.sourceDivision)
                    : null;
                const proof = await verifyStripeBadgeRenewal({
                    stripe:getStripeClient(),invoiceId:sanitizeText(invoice.id),
                    subscriptionId:subscriptionContext.subscriptionId,
                    payment,badge:rawBadge ? verifiedBadgeSupabaseRepo.mapVerifiedBadgeRecord(rawBadge) : null,
                    invoiceOwner:sanitizeText(metadata.userId),
                    division:sanitizeText(metadata.badgeDivision),live
                });
                await paymentLedgerRepo.recordVerifiedStripeBadgeRenewal({payment,proof});
                if (proof.isCurrentPeriod) {
                    await syncStripeRecurringEntitlementFromMetadata({
                        metadata, entitlementStatus:'paid',subscriptionId:proof.subscriptionId,
                        providerPaymentId:proof.subscriptionId,providerStatus:'renewal_verified',
                        expiresAt:proof.expiresAt,invoiceId:proof.invoiceId,customerId:proof.customerId,
                        eventType:event.type,preservePaymentLedger:true
                    });
                }
                return res.json({received:true});
            }

            const lifecycleStatus =
                event.type === 'invoice.paid'
                    ? 'paid'
                    : 'failed';

            await syncStripeRecurringEntitlementFromMetadata({
                metadata:
                    subscriptionContext.metadata,

                entitlementStatus:
                    lifecycleStatus,

                subscriptionId:
                    subscriptionContext.subscriptionId,

                providerPaymentId:
                    subscriptionContext.subscriptionId ||
                    sanitizeText(invoice.id),

                providerStatus:
                    event.type === 'invoice.paid'
                        ? 'invoice_paid'
                        : 'invoice_payment_failed',

                expiresAt:
                    subscriptionContext.expiresAt,

                invoiceId:
                    sanitizeText(
                        invoice.id
                    ),

                customerId:
                    subscriptionContext.customerId,

                eventType:
                    event.type,
                preservePaymentLedger:separateBadgeRenewals
            });
        }

        if (
            event.type === 'customer.subscription.updated' ||
            event.type === 'customer.subscription.deleted'
        ) {
            const subscription =
                event.data?.object || {};

            const metadata =
                subscription.metadata &&
                typeof subscription.metadata === 'object'
                    ? subscription.metadata
                    : {};

            const lifecycleStatus =
                event.type === 'customer.subscription.deleted'
                    ? 'cancelled'
                    : mapStripeSubscriptionEntitlementStatus(
                        subscription
                    );

            const preservePaymentLedger = process.env.YHU_STRIPE_BADGE_RENEWALS_ENABLED === '1' &&
                metadata.kind === 'verified_badge' && metadata.billingPlan === 'monthly';
            if (preservePaymentLedger && lifecycleStatus === 'paid') return res.json({received:true});
            if (lifecycleStatus) {
                await syncStripeRecurringEntitlementFromMetadata({
                    preservePaymentLedger,
                    metadata,

                    entitlementStatus:
                        lifecycleStatus,

                    subscriptionId:
                        sanitizeText(
                            subscription.id
                        ),

                    providerPaymentId:
                        getStripeExpandableId(
                            subscription.latest_invoice
                        ) ||
                        sanitizeText(
                            subscription.id
                        ),

                    providerStatus:
                        event.type ===
                        'customer.subscription.deleted'
                            ? 'subscription_deleted'
                            : `subscription_${sanitizeText(
                                subscription.status ||
                                lifecycleStatus
                            ).toLowerCase()}`,

                    expiresAt:
                        stripeUnixSecondsToIso(
                            subscription.current_period_end
                        ),

                    customerId:
                        getStripeExpandableId(
                            subscription.customer
                        ),

                    eventType:
                        event.type,
                    cancelAtPeriodEnd:
                        subscription.cancel_at_period_end === true
                });
            }
        }

        if (event.type === 'checkout.session.expired') {
            const session = event.data?.object || {};
            const metadata = session.metadata || {};

            if (metadata.kind === 'verified_badge') {
                const paymentLedgerId = sanitizeText(
                    metadata.paymentLedgerId ||
                    session.client_reference_id
                );

                if (paymentLedgerId) {
                    const payment =
                        await resolveYHVerifiedBadgePaymentFromWebhook(
                            paymentLedgerId,
                            ''
                        );

                    if (
                        payment &&
                        sanitizeText(
                            payment.status
                        ).toLowerCase() !== 'paid'
                    ) {
                        await syncYHVerifiedBadgePaymentStatus(
                            payment,
                            'expired',
                            {
                                provider: 'stripe',
                                providerPaymentId: sanitizeText(session.id),
                                providerStatus: 'checkout_expired',
                                paymentMethod: 'card_bank_wallet',
                                paymentLedgerId,
                                badgeDivision: sanitizeText(metadata.badgeDivision),
                                billingPlan: sanitizeText(metadata.billingPlan || 'monthly'),
                                userId: sanitizeText(metadata.userId),
                                userEmail: sanitizeText(metadata.userEmail),
                                metadata: {
                                    stripeCheckoutSessionId:
                                        sanitizeText(session.id),

                                    stripeEventType:
                                        event.type
                                }
                            }
                        );
                    }
                }
            }

            if (metadata.kind === 'academy_learn_from_access') {
                const paymentLedgerId = sanitizeText(
                    metadata.paymentLedgerId ||
                    session.client_reference_id
                );

                if (paymentLedgerId) {
                    const payment =
                        await resolveYHLearnFromPaymentFromWebhook(
                            paymentLedgerId,
                            ''
                        );

                    if (
                        payment &&
                        sanitizeText(
                            payment.status
                        ).toLowerCase() !== 'paid'
                    ) {
                        await syncYHLearnFromAccessPaymentStatus(
                            payment,
                            'expired',
                            {
                                provider: 'stripe',
                                providerPaymentId: sanitizeText(session.id),
                                providerStatus: 'checkout_expired',
                                paymentMethod: 'card_bank_wallet',
                                paymentLedgerId,
                                accessType: sanitizeText(
                                    metadata.accessType ||
                                    'monthly'
                                ),
                                userId: sanitizeText(metadata.userId),
                                userEmail: sanitizeText(metadata.userEmail),
                                metadata: {
                                    stripeCheckoutSessionId:
                                        sanitizeText(session.id),

                                    stripeEventType:
                                        event.type
                                }
                            }
                        );
                    }
                }
            }

            if (
                metadata.kind === 'federation_paid_intro' ||
                metadata.kind === 'federation_lead_purchase'
            ) {
                const requestId = sanitizeText(
                    metadata.requestId ||
                    session.client_reference_id
                );

                if (requestId) {
                    const requestRef =
                        firestore
                            .collection(
                                'federationConnectionRequests'
                            )
                            .doc(requestId);

                    const requestSnap =
                        await requestRef.get();

                    if (requestSnap.exists) {
                        const current =
                            requestSnap.data() || {};

                        const currentPaymentStatus =
                            sanitizeText(
                                current.paymentStatus ||
                                'not_started'
                            ).toLowerCase();

                        if (currentPaymentStatus !== 'paid') {
                            const paymentLedgerId =
                                sanitizeText(
                                    metadata.paymentLedgerId ||
                                    current.paymentLedgerId
                                );

                            let ledgerIsPaid = false;
                            let paymentLedgerStatus = 'expired';

                            if (paymentLedgerId) {
                                try {
                                    const existingPayment =
                                        await paymentLedgerRepo
                                            .getPaymentRecordById(
                                                paymentLedgerId
                                            );

                                    ledgerIsPaid =
                                        sanitizeText(
                                            existingPayment.status
                                        ).toLowerCase() === 'paid';

                                    if (!ledgerIsPaid) {
                                        const updatedPayment =
                                            await paymentLedgerRepo
                                                .updatePaymentRecordStatus(
                                                    paymentLedgerId,
                                                    {
                                                        status:
                                                            'expired',

                                                        provider:
                                                            'stripe',

                                                        providerStatus:
                                                            'checkout_expired',

                                                        paymentMethod:
                                                            'card_bank_wallet',

                                                        metadata: {
                                                            stripeCheckoutSessionId:
                                                                sanitizeText(
                                                                    session.id
                                                                ),

                                                            stripeEventType:
                                                                event.type,

                                                            requestId,

                                                            ownerUid:
                                                                sanitizeText(
                                                                    current.ownerUid ||
                                                                    metadata.ownerUid
                                                                ),

                                                            leadId:
                                                                sanitizeText(
                                                                    current.leadId ||
                                                                    metadata.leadId
                                                                )
                                                        }
                                                    }
                                                );

                                        paymentLedgerStatus =
                                            sanitizeText(
                                                updatedPayment.status ||
                                                'expired'
                                            ).toLowerCase() ||
                                            'expired';
                                    } else {
                                        paymentLedgerStatus =
                                            'paid';
                                    }
                                } catch (error) {
                                    console.warn(
                                        'Federation Stripe expired ledger sync skipped:',
                                        error?.message || error
                                    );
                                }
                            }

                            if (!ledgerIsPaid) {
                                const now =
                                    Timestamp.now();

                                const expiryPatch = {
                                    paymentStatus:
                                        'checkout_expired',

                                    paymentLedgerStatus,

                                    stripeCheckoutExpiredAt:
                                        now,

                                    paymentUpdatedAt:
                                        now,

                                    updatedAt:
                                        now
                                };

                                await requestRef.set(
                                    expiryPatch,
                                    {
                                        merge: true
                                    }
                                );

                                await syncFederationConnectionRequestToSupabaseRecord(
                                    requestId,
                                    {
                                        id: requestId,
                                        ...current,
                                        ...expiryPatch
                                    },
                                    {
                                        source:
                                            'stripe-webhook:checkout-session-expired'
                                    }
                                );
                            }
                        }
                    }
                }
            }
        }

        return res.json({ received: true });
    } catch (error) {
        console.error('stripe webhook handler error:', error);
        return res.status(500).json({
            success: false,
            message: 'Stripe webhook handling failed.'
        });
    }
});

app.post('/api/oxapay/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(String(req.body || ''), 'utf8');

    try {
        const hmacHeader = req.headers.hmac || req.headers.HMAC || req.headers['HMAC'];

        if (!verifyOxaPayWebhookSignature(rawBody, hmacHeader)) {
            return res.status(400).send('Invalid HMAC signature');
        }

        let payload = null;

        try {
            payload = JSON.parse(rawBody.toString('utf8') || '{}');
        } catch (_) {
            return res.status(400).send('Invalid JSON data');
        }

        const oxapayStatus = sanitizeText(payload.status).toLowerCase();
        const oxapayType = sanitizeText(payload.type).toLowerCase();
        const trackId = sanitizeText(payload.track_id);
        const orderId = sanitizeText(payload.order_id);
        const requestIdFromOrder = extractFederationRequestIdFromOrderId(orderId);
        const isCompactFederationOrder = isCompactFederationOxaPayOrder(orderId);

        if (oxapayType !== 'invoice') {
            return res.status(200).send('ok');
        }

        const learnFromPaymentIdFromOrder = extractYHLearnFromPaymentIdFromOrderId(orderId);
        const learnFromPayment = isCompactFederationOrder ? null : await resolveYHLearnFromPaymentFromWebhook(learnFromPaymentIdFromOrder, trackId);

        if (learnFromPayment) {
            const learnFromStatus =
                oxapayStatus === 'paid'
                    ? 'paid'
                    : oxapayStatus === 'paying'
                        ? 'pending'
                        : ['expired', 'failed', 'cancelled', 'canceled'].includes(oxapayStatus)
                            ? (oxapayStatus === 'canceled' ? 'cancelled' : oxapayStatus)
                            : '';

            if (learnFromStatus) {
                await syncYHLearnFromAccessPaymentStatus(learnFromPayment, learnFromStatus, {
                    provider: 'oxapay',
                    providerPaymentId: trackId,
                    providerStatus: sanitizeText(payload.status),
                    paymentMethod: 'crypto',
                    paymentLedgerId: learnFromPayment.id,
                    accessType: learnFromPayment.metadata?.accessType || 'one_time',
                    userId: learnFromPayment.payerUid || learnFromPayment.metadata?.userId,
                    verifiedBy: 'oxapay-webhook',
                    metadata: {
                        oxapayTrackId: trackId,
                        oxapayOrderId: orderId,
                        oxapayStatus: sanitizeText(payload.status),
                        oxapayCurrency: sanitizeText(payload.currency),
                        oxapayValue: Number(payload.value || 0),
                        oxapaySentValue: Number(payload.sent_value || 0),
                        oxapayPayload: payload
                    }
                });

                if (learnFromStatus === 'paid') {
                    await createServerAdminBroadcastWithSupabaseSync({
                        audience: sanitizeText(learnFromPayment.payerName || learnFromPayment.payerEmail || 'YH Member'),
                        subject: 'Academy Learn From crypto payment confirmed',
                        message: `OxaPay payment confirmed for Academy Learn From access payment ${learnFromPayment.id}.`,
                        sentAt: new Date().toISOString(),
                        createdBy: 'oxapay-webhook'
                    }).catch(() => null);
                }
            }

            return res.status(200).send('ok');
        }

        const badgePaymentIdFromOrder = extractYHVerifiedBadgePaymentIdFromOrderId(orderId);
        const badgePayment = isCompactFederationOrder ? null : await resolveYHVerifiedBadgePaymentFromWebhook(badgePaymentIdFromOrder, trackId);

        if (badgePayment) {
            const badgeStatus =
                oxapayStatus === 'paid'
                    ? 'paid'
                    : oxapayStatus === 'paying'
                        ? 'pending'
                        : ['expired', 'failed', 'cancelled', 'canceled'].includes(oxapayStatus)
                            ? (oxapayStatus === 'canceled' ? 'cancelled' : oxapayStatus)
                            : '';

            if (badgeStatus) {
                await syncYHVerifiedBadgePaymentStatus(badgePayment, badgeStatus, {
                    provider: 'oxapay',
                    providerPaymentId: trackId,
                    providerStatus: sanitizeText(payload.status),
                    paymentMethod: 'crypto',
                    paymentLedgerId: badgePayment.id,
                    badgeDivision: badgePayment.sourceDivision || badgePayment.metadata?.badgeDivision,
                    userId: badgePayment.payerUid || badgePayment.metadata?.userId,
                    verifiedBy: 'oxapay-webhook',
                    metadata: {
                        oxapayTrackId: trackId,
                        oxapayOrderId: orderId,
                        oxapayStatus: sanitizeText(payload.status),
                        oxapayCurrency: sanitizeText(payload.currency),
                        oxapayValue: Number(payload.value || 0),
                        oxapaySentValue: Number(payload.sent_value || 0),
                        oxapayPayload: payload
                    }
                });

                if (badgeStatus === 'paid') {
                    await createServerAdminBroadcastWithSupabaseSync({
                        audience: sanitizeText(badgePayment.payerName || badgePayment.payerEmail || 'YH Member'),
                        subject: 'Verified badge crypto payment confirmed',
                        message: `OxaPay payment confirmed for ${sanitizeText(badgePayment.metadata?.badgeCode || 'YH')} badge payment ${badgePayment.id}.`,
                        sentAt: new Date().toISOString(),
                        createdBy: 'oxapay-webhook'
                    }).catch(() => null);
                }
            }

            return res.status(200).send('ok');
        }

        let requestSnap = null;
        let requestRef = null;

        if (requestIdFromOrder) {
            requestRef = firestore.collection('federationConnectionRequests').doc(requestIdFromOrder);
            requestSnap = await requestRef.get();
        }

        if ((!requestSnap || !requestSnap.exists) && trackId) {
            const querySnap = await firestore
                .collection('federationConnectionRequests')
                .where('oxapayTrackId', '==', trackId)
                .limit(1)
                .get();

            if (!querySnap.empty) {
                requestSnap = querySnap.docs[0];
                requestRef = requestSnap.ref;
            }
        }

        if (isCompactFederationOrder && !matchesCompactFederationOxaPayInvoice(requestSnap, orderId, trackId)) {
            return res.status(503).send('Federation invoice could not be matched');
        }
        if (!requestSnap || !requestSnap.exists || !requestRef) {
            return res.status(200).send('ok');
        }

        const requestId = requestSnap.id;
        const current = requestSnap.data() || {};
        const now = Timestamp.now();

        const isPaid = oxapayStatus === 'paid';
        const isPaying = oxapayStatus === 'paying';

        if (isPaid) {
            const paymentPatch = {
                status: 'paid',
                adminStatus: 'active',
                paymentStatus: 'paid',
                paymentLedgerStatus: 'paid',
                selectedPaymentProvider: 'oxapay',
                paymentProviderLabel: 'OxaPay',
                paymentMethod: 'crypto',
                payoutStatus: sanitizeText(current.payoutStatus).toLowerCase() === 'paid' ? 'paid' : 'approved',
                commissionStatus: 'earned',
                oxapayTrackId: trackId,
                oxapayOrderId: orderId,
                oxapayStatus: sanitizeText(payload.status),
                oxapayCurrency: sanitizeText(payload.currency),
                oxapayValue: Number(payload.value || 0),
                oxapaySentValue: Number(payload.sent_value || 0),
                paidAt: isCompactFederationOrder && current.paidAt && isFederationLeadPurchasePaid(current) ? current.paidAt : now,
                updatedAt: now,
                paymentUpdatedAt: now
            };

            const savedFederationPayment = await paymentLedgerRepo.upsertPaymentRecord({
                id: sanitizeText(current.paymentLedgerId),
                sourceDivision: 'federation',
                sourceFeature: 'lead_purchase',
                sourceRecordId: requestId,

                payerUid: sanitizeText(current.requesterUid),
                payerEmail: sanitizeText(current.requesterEmail).toLowerCase(),
                payerName: sanitizeText(current.requesterName || 'Federation Member'),

                provider: 'oxapay',
                providerOptions: ['stripe', 'oxapay'],
                providerPaymentId: trackId,
                providerCheckoutUrl: '',
                providerStatus: sanitizeText(payload.status),

                amount: Math.max(0, Number(current.pricingAmount || payload.amount || 0)),
                currency: sanitizeText(current.currency || 'USD').toUpperCase() || 'USD',

                cryptoAmount: Number(payload.value || payload.sent_value || 0),
                cryptoCurrency: sanitizeText(payload.currency).toUpperCase(),
                cryptoNetwork: sanitizeText(payload.txs?.[0]?.network || ''),

                status: 'paid',
                paymentMethod: 'crypto',

                platformCommissionAmount: Math.max(0, Number(current.platformCommissionAmount || 0)),
                operatorPayoutAmount: Math.max(0, Number(current.operatorPayoutAmount || 0)),

                metadata: {
                    requestId,
                    ownerUid: sanitizeText(current.ownerUid),
                    leadId: sanitizeText(current.leadId),
                    oxapayTrackId: trackId,
                    oxapayOrderId: orderId,
                    oxapayPayload: payload,
                    sourcePaymentMode: sanitizeText(current.sourcePaymentMode || 'lead_purchase')
                }
            });

            paymentPatch.paymentLedgerId = savedFederationPayment.id;

            await requestRef.set(paymentPatch, { merge: true });

            const syncedRequest = {
                id: requestId,
                ...current,
                ...paymentPatch
            };

            const federationRecord =
                await syncFederationConnectionRequestToSupabaseRecord(
                    requestId,
                    syncedRequest,
                    {
                        source: 'oxapay-webhook:invoice-paid'
                    }
                );

            if (!federationRecord) {
                throw new Error(
                    'OxaPay Federation paid request Supabase sync failed.'
                );
            }

            const academyEconomySynced =
                await syncStripePaidFederationRequestToAcademyEconomy(
                    syncedRequest,
                    'oxapay_invoice_paid'
                );

            await recordVerifiedFederationPaidConnectionInfluenceV1(
                syncedRequest,
                {
                    provider: 'oxapay',
                    requestId,

                    requesterUid:
                        sanitizeText(
                            current.requesterUid
                        ),

                    paymentLedgerId:
                        sanitizeText(
                            current.paymentLedgerId
                        ),

                    paymentMethod:
                        'crypto',

                    sourcePaymentMode:
                        sanitizeText(
                            current.sourcePaymentMode ||
                            'lead_purchase'
                        )
                }
            );

            await createServerAdminBroadcastWithSupabaseSync({
                audience: sanitizeText(current.requesterName || current.requesterEmail || 'Federation Member'),
                subject: 'Federation lead purchase crypto payment confirmed',
                message: academyEconomySynced
                    ? `OxaPay payment confirmed for Federation lead purchase ${requestId}. Academy earnings mirror was updated.`
                    : `OxaPay payment confirmed for Federation lead purchase ${requestId}. Academy mirror is waiting for a matched lead.`,
                sentAt: new Date().toISOString(),
                createdBy: 'oxapay-webhook'
            }, isCompactFederationOrder ? { stableId: 'federation_oxapay_paid_' + orderId } : {}).catch(() => null);
        } else if (isPaying && !isFederationLeadPurchasePaid(current)) {
            await requestRef.set({
                paymentStatus: 'paying',
                paymentLedgerStatus: 'pending',
                selectedPaymentProvider: 'oxapay',
                paymentProviderLabel: 'OxaPay',
                paymentMethod: 'crypto',
                oxapayTrackId: trackId,
                oxapayOrderId: orderId,
                oxapayStatus: sanitizeText(payload.status),
                updatedAt: now,
                paymentUpdatedAt: now
            }, { merge: true });

            await paymentLedgerRepo.upsertPaymentRecord({
                id: sanitizeText(current.paymentLedgerId),
                sourceDivision: 'federation',
                sourceFeature: 'lead_purchase',
                sourceRecordId: requestId,

                payerUid: sanitizeText(current.requesterUid),
                payerEmail: sanitizeText(current.requesterEmail).toLowerCase(),
                payerName: sanitizeText(current.requesterName || 'Federation Member'),

                provider: 'oxapay',
                providerOptions: ['stripe', 'oxapay'],
                providerPaymentId: trackId,
                providerStatus: sanitizeText(payload.status),

                amount: Math.max(0, Number(current.pricingAmount || payload.amount || 0)),
                currency: sanitizeText(current.currency || 'USD').toUpperCase() || 'USD',

                cryptoAmount: Number(payload.value || payload.sent_value || 0),
                cryptoCurrency: sanitizeText(payload.currency).toUpperCase(),
                cryptoNetwork: sanitizeText(payload.txs?.[0]?.network || ''),

                status: 'pending',
                paymentMethod: 'crypto',

                platformCommissionAmount: Math.max(0, Number(current.platformCommissionAmount || 0)),
                operatorPayoutAmount: Math.max(0, Number(current.operatorPayoutAmount || 0)),

                metadata: {
                    requestId,
                    ownerUid: sanitizeText(current.ownerUid),
                    leadId: sanitizeText(current.leadId),
                    oxapayTrackId: trackId,
                    oxapayOrderId: orderId,
                    oxapayPayload: payload,
                    sourcePaymentMode: sanitizeText(current.sourcePaymentMode || 'lead_purchase')
                }
            });
        }

        return res.status(200).send('ok');
    } catch (error) {
        console.error('oxapay webhook handler error:', error);
        return res.status(500).send('OxaPay webhook handling failed');
    }
});

app.use(express.json({ limit: '12mb' }));
app.use(express.urlencoded({ extended: true, limit: '12mb' }));
app.use((req, res, next) => {
    const p = String(req.path || '');

// Never cache the dashboard / academy shells and their core scripts.
if (
    p === '/dashboard' ||
    p === '/dashboard/' ||
    p === '/academy' ||
    p === '/academy/' ||
    p === '/plaza' ||
    p === '/plaza/' ||
    p === '/business-chats' ||
    p === '/business-chats/' ||
    p === '/collections' ||
    p === '/collections/' ||
    p.startsWith('/collections/') ||
    p.startsWith('/collections-login/') ||
    p.startsWith('/collections-assets/') ||
    p === '/js/dashboard-mobile-fix.js' ||
    p === '/js/yh-shared-core.js' ||
    p === '/js/yh-shared-runtime.js'
) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
}

    next();
});

const YH_MAINTENANCE_ADMIN_ASSET_PATHS =
    new Set([
        '/admin-login.css',
        '/admin-react-panel.css',
        '/images/logo.png',
        '/images/landing/new%20bg.png',
        '/images/landing/new bg.png'
    ]);

function isYHLocalDevelopmentConnection(req = {}) {
    if (isProductionYHServer) {
        return false;
    }

    const remoteAddress = String(
        req?.socket?.remoteAddress || ''
    ).trim();

    return [
        '127.0.0.1',
        '::1',
        '::ffff:127.0.0.1'
    ].includes(remoteAddress);
}

let yhMaintenanceReadErrorLoggedAt = 0;

function isYHMaintenanceBypassRequest(req = {}) {
    const method =
        String(
            req.method || 'GET'
        )
            .trim()
            .toUpperCase();

    const pathName =
        String(
            req.path || ''
        )
            .replace(/\/+$/, '') ||
        '/';

    if (method === 'OPTIONS') {
        return true;
    }

    if (
        pathName === '/admin' ||
        pathName.startsWith(
            '/admin/'
        )
    ) {
        return true;
    }

    if (
        pathName === '/api/admin' ||
        pathName.startsWith(
            '/api/admin/'
        )
    ) {
        return true;
    }

    /* YHU_ADMIN_PHASE2_GUARDED_CUTOVER_V2: Vite static assets for Admin during maintenance */
    if (
        ['GET', 'HEAD'].includes(method) &&
        /^\/assets\/[A-Za-z0-9_./-]+\.(?:js|css|woff2?|png|svg|jpe?g|webp|gif)$/.test(pathName) &&
        !pathName.includes('..')
    ) {
        return true;
    }

    if (
        YH_MAINTENANCE_ADMIN_ASSET_PATHS
            .has(pathName)
    ) {
        return true;
    }

    return false;
}

function sendYHMaintenanceResponse(
    req,
    res
) {
    const method =
        String(
            req.method || 'GET'
        )
            .trim()
            .toUpperCase();

    const pathName =
        String(
            req.path || ''
        );

    const accept =
        String(
            req.headers?.accept ||
            ''
        )
            .toLowerCase();

    const wantsJson =
        pathName === '/api' ||
        pathName.startsWith(
            '/api/'
        ) ||
        accept.includes(
            'application/json'
        ) ||
        ![
            'GET',
            'HEAD'
        ].includes(method);

    sendPrivateNoStoreHeaders(
        res
    );

    res.setHeader(
        'Retry-After',
        '300'
    );

    if (wantsJson) {
        return res
            .status(503)
            .json({
                success: false,
                code:
                    'maintenance_mode',
                maintenanceMode:
                    true,
                message:
                    'Young Hustlers Universe is temporarily under maintenance. Please try again shortly.'
            });
    }

    return res
        .status(503)
        .type('html')
        .send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow,noarchive">
  <title>Under Maintenance | Young Hustlers Universe</title>

  <style>
    :root {
      color-scheme: dark;
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      min-height: 100%;
      margin: 0;
    }

    body {
      position: relative;
      isolation: isolate;
      min-height: 100vh;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      overflow-x: hidden;
      padding:
        max(24px, env(safe-area-inset-top))
        18px
        max(24px, env(safe-area-inset-bottom));
      background: #02050d;
      color: #f8fafc;
      font-family:
        Poppins, ui-sans-serif, system-ui,
        -apple-system, 'Segoe UI', sans-serif;
    }

    .landing-preview {
      position: fixed;
      inset: -12px;
      z-index: 0;
      overflow: hidden;
      pointer-events: none;
      user-select: none;
      filter: blur(5px) saturate(.75) brightness(.75);
      transform: scale(1.025);
      background:
        url('/images/landing/new%20bg.png')
          center top / cover no-repeat,
        #02050d;
    }

    .preview-brand {
      position: absolute;
      top: 5%;
      left: 6%;
      display: flex;
      align-items: center;
      gap: 12px;
      color: #fff;
      font-size: 15px;
      font-weight: 800;
    }

    .preview-brand img {
      width: 42px;
      height: 42px;
      object-fit: contain;
    }

    .preview-hero {
      position: absolute;
      top: 24%;
      left: 8%;
      width: min(530px, 84%);
    }

    .preview-hero h2 {
      margin: 0 0 20px;
      color: #fff;
      font-size: clamp(36px, 5vw, 76px);
      line-height: 1;
      letter-spacing: -.035em;
      font-weight: 900;
    }

    .preview-hero h2 span {
      color: #38bdf8;
    }

    .preview-hero p {
      margin: 0;
      color: #cbd5e1;
      font-size: 16px;
      line-height: 1.7;
    }

    .preview-auth {
      position: absolute;
      top: 72%;
      left: 30%;
      width: min(700px, 65%);
      min-height: 230px;
      border: 1px solid rgba(56,189,248,.25);
      border-radius: 24px;
      background: rgba(12,24,43,.85);
      padding: 32px;
      text-align: center;
    }

    .preview-auth strong {
      display: block;
      font-size: 24px;
      margin-bottom: 24px;
    }

    .preview-auth span {
      display: block;
      width: min(320px, 90%);
      height: 36px;
      margin: 12px auto;
      border: 1px solid rgba(56,189,248,.35);
      border-radius: 20px;
    }

    .maintenance-overlay {
      position: fixed;
      inset: 0;
      z-index: 1;
      background: rgba(2,6,23,.70);
      pointer-events: none;
    }

    main {
      position: relative;
      z-index: 2;
      width: min(550px, 100%);
      padding: clamp(30px, 5vw, 54px)
               clamp(22px, 5vw, 44px);
      text-align: center;
      border: 1px solid rgba(125,180,255,.27);
      border-radius: 28px;
      background:
        radial-gradient(
          circle at 50% 0%,
          rgba(56,189,248,.12),
          transparent 58%
        ),
        rgba(9,18,35,.97);
      box-shadow:
        0 32px 100px rgba(0,0,0,.65),
        inset 0 1px 0 rgba(255,255,255,.035);
    }

    @media (max-width: 620px) {
      .preview-brand {
        font-size: 12px;
      }

      .preview-hero {
        top: 20%;
        left: 7%;
      }

      .preview-hero h2 {
        font-size: clamp(34px, 9vw, 54px);
      }

      .preview-auth {
        top: 72%;
        left: 9%;
        width: 82%;
        padding: 20px;
      }

      main {
        border-radius: 22px;
      }
    }

    .logo {
      width: 72px;
      height: 72px;
      display: block;
      object-fit: contain;
      margin: 0 auto 24px;
    }

    .eyebrow {
      color: #8bb3ff;
      font-size: 11px;
      letter-spacing: .2em;
      text-transform: uppercase;
      font-weight: 800;
    }

    h1 {
      font-size: clamp(30px, 6vw, 46px);
      line-height: 1.18;
      letter-spacing: -.035em;
      margin: 18px 0;
      font-weight: 800;
    }

    p {
      color: #b9c8dd;
      font-size: clamp(14px, 2.5vw, 16px);
      line-height: 1.8;
      margin: 0 auto;
      max-width: 510px;
    }

    .supporting {
      margin-top: 12px;
      font-size: 14px;
      color: #91a5bd;
    }

    .status {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 12px 18px;
      margin-top: 30px;
      border: 1px solid rgba(77,139,255,.24);
      background: rgba(77,139,255,.08);
      border-radius: 100px;
      font-size: 12px;
      color: #c5dcff;
      font-weight: 700;
    }

    .status-dot {
      width: 8px;
      height: 8px;
      background: #f59e0b;
      border-radius: 50%;
    }

    .foot {
      margin-top: 30px;
      font-size: 12px;
      color: #7587a1;
    }

    @media (prefers-reduced-motion: no-preference) {
      .status-dot {
        animation: pulse 2.4s ease-in-out infinite;
      }
    }

    @keyframes pulse {
      50% {
        opacity: .45;
      }
    }
  </style>
</head>

<body>
  <div class="landing-preview" aria-hidden="true">
    <div class="preview-brand">
      <img src="/images/logo.png" alt="">
      <span>Young Hustlers Universe</span>
    </div>

    <div class="preview-hero">
      <h2>
        The Future<br>
        of Global<br>
        <span>Networking</span>
      </h2>
      <p>
        The old world ran on information.<br>
        The next one runs on trust, access,
        and verified people.
      </p>
    </div>

    <div class="preview-auth">
      <strong>Access Terminal</strong>
      <span></span>
      <span></span>
    </div>
  </div>

  <div class="maintenance-overlay" aria-hidden="true"></div>

  <main role="main" aria-labelledby="maintenance-title">
    <img
      class="logo"
      src="/images/logo.png"
      alt="Young Hustlers Universe logo"
      width="72"
      height="72"
    >

    <div class="eyebrow">
      Young Hustlers Universe
    </div>

    <h1 id="maintenance-title">
      We're making things better.
    </h1>

    <p>
      Sorry, Young Hustlers Universe is currently undergoing
      maintenance. We're making improvements behind the
      scenes to give you a better experience.
    </p>

    <p class="supporting">
      The platform is temporarily unavailable.
      We'll be back as soon as maintenance is complete.
    </p>

    <div class="status" role="status">
      <span class="status-dot" aria-hidden="true"></span>
      Under maintenance
    </div>

    <div class="foot">
      Thank you for your patience.
    </div>
  </main>

  <script>
    // Passive status check; no interactive controls.
    setInterval(async function () {
      try {
        const result = await fetch('/', {
          method: 'HEAD',
          cache: 'no-store'
        });

        if (result.ok) {
          window.location.replace('/');
        }
      } catch (_) {
        // Remain on maintenance notice.
      }
    }, 20000);
  </script>
</body>
</html>`);
}

app.use(
    async (
        req,
        res,
        next
    ) => {
        if (
            isYHLocalDevelopmentConnection(req) ||
            isYHMaintenanceBypassRequest(req)
        ) {
            return next();
        }

        try {
            const maintenanceMode =
                await adminOperationalSettingsSupabaseRepo
                    .isMaintenanceModeEnabled();

            if (
                !maintenanceMode
            ) {
                return next();
            }

            return sendYHMaintenanceResponse(
                req,
                res
            );
        } catch (error) {
            const now =
                Date.now();

            if (
                now -
                yhMaintenanceReadErrorLoggedAt >
                30000
            ) {
                yhMaintenanceReadErrorLoggedAt =
                    now;

                console.error(
                    'Maintenance mode read unavailable; blocking member request:',
                    error
                );
            }

            return sendYHMaintenanceResponse(req, res);
        }
    }
);

function serveAcademyPhoto(purpose) {
    return async (req, res, next) => {
        const fileName = req.params.fileName;
        if (!academyPhotoStorage.isPhotoFilename(fileName)) return next();
        res.set('Cache-Control', 'private, no-store');
        try {
            const target = await academyPhotoStorage.signedRead(purpose, fileName);
            if (!target) return res.sendStatus(404);
            return res.redirect(302, target);
        } catch (error) {
            return res.sendStatus(error.statusCode === 400 ? 400 : 503);
        }
    };
}

app.get('/uploads/academy-feed/:fileName', serveAcademyPhoto('feed'));
app.get('/uploads/academy-photo/:fileName', serveAcademyPhoto('profile'));

app.use('/uploads/academy/profile', express.static(ACADEMY_PROFILE_UPLOAD_DIR, {
    etag: true,
    lastModified: true,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
}));

app.use('/uploads/academy-profile', express.static(ACADEMY_PROFILE_UPLOAD_DIR, {
    etag: true,
    lastModified: true,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
}));

/*
 * Old profile records can outlive their local upload file.
 * Existing files are still served by express.static above;
 * only a missing image reaches this safe visual fallback.
 */
app.get(
    [
        '/uploads/academy/profile/:fileName',
        '/uploads/academy-profile/:fileName'
    ],
    (req, res, next) => {
        const fileName = sanitizeText(
            req.params?.fileName || ''
        );

        if (
            !/\.(jpg|jpeg|png|webp|gif|avif)$/i.test(
                fileName
            )
        ) {
            return next();
        }

        res.setHeader(
            'Cache-Control',
            'no-store'
        );

        res.setHeader(
            'X-YH-Profile-Asset-Fallback',
            'true'
        );

        return res.sendFile(
            path.join(
                __dirname,
                'public',
                'images',
                'logo.avif'
            )
        );
    }
);

app.use('/uploads', express.static(ACADEMY_UPLOADS_ROOT, {
    etag: true,
    lastModified: true,
    setHeaders: (res) => {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
}));

const COLLECTIONS_ACCESS_COOKIE_NAME = 'yh_collections_access_token';
const COLLECTIONS_ACCESS_TTL_MS = 12 * 60 * 60 * 1000;

function sendPrivateNoStoreHeaders(res) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
}

function getCollectionsLoginUrlKey() {
    return sanitizeText(process.env.YH_COLLECTIONS_LOGIN_URL_KEY || '');
}

function getCollectionsLoginPassword() {
    return sanitizeText(process.env.YH_COLLECTIONS_LOGIN_PASSWORD || '');
}

function getCollectionsAccessTokenSecret() {
    return sanitizeText(process.env.YH_COLLECTIONS_ACCESS_TOKEN_SECRET || '');
}

function safeTimingCompareText(left = '', right = '') {
    const a = Buffer.from(sanitizeText(left), 'utf8');
    const b = Buffer.from(sanitizeText(right), 'utf8');

    if (!a.length || !b.length || a.length !== b.length) return false;

    try {
        return crypto.timingSafeEqual(a, b);
    } catch (_) {
        return false;
    }
}

function isValidCollectionsLoginUrlKey(value = '') {
    const expected = getCollectionsLoginUrlKey();
    const received = sanitizeText(value);

    return Boolean(expected && received && safeTimingCompareText(expected, received));
}

function isValidCollectionsLoginPassword(value = '') {
    const expected = getCollectionsLoginPassword();
    const received = sanitizeText(value);

    return Boolean(expected && received && safeTimingCompareText(expected, received));
}

function createCollectionsAccessToken() {
    const secret = getCollectionsAccessTokenSecret();

    if (!secret) {
        const error = new Error('YH_COLLECTIONS_ACCESS_TOKEN_SECRET is not configured.');
        error.statusCode = 503;
        throw error;
    }

    const payload = Buffer.from(JSON.stringify({
        scope: 'yh_collections',
        iat: Date.now(),
        exp: Date.now() + COLLECTIONS_ACCESS_TTL_MS
    })).toString('base64url');

    const signature = crypto
        .createHmac('sha256', secret)
        .update(payload)
        .digest('base64url');

    return `${payload}.${signature}`;
}

function verifyCollectionsAccessToken(token = '') {
    const secret = getCollectionsAccessTokenSecret();
    const cleanToken = sanitizeText(token);

    if (!secret || !cleanToken || !cleanToken.includes('.')) return false;

    const [payload, signature] = cleanToken.split('.');

    if (!payload || !signature) return false;

    const expectedSignature = crypto
        .createHmac('sha256', secret)
        .update(payload)
        .digest('base64url');

    if (!safeTimingCompareText(expectedSignature, signature)) return false;

    try {
        const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));

        return (
            decoded &&
            decoded.scope === 'yh_collections' &&
            Number(decoded.exp || 0) > Date.now()
        );
    } catch (_) {
        return false;
    }
}

function getCollectionsAccessCookie(req = {}) {
    const cookies = parseCookieHeader(req.headers?.cookie || '');
    return sanitizeText(cookies[COLLECTIONS_ACCESS_COOKIE_NAME] || '');
}

function hasCollectionsAccessSession(req = {}) {
    return verifyCollectionsAccessToken(getCollectionsAccessCookie(req));
}

function getCollectionsCookieOptions(req = {}) {
    const forwardedProto = sanitizeText(req.headers?.['x-forwarded-proto'] || '').toLowerCase();
    const secure = req.secure === true || forwardedProto === 'https';

    return {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        maxAge: COLLECTIONS_ACCESS_TTL_MS
    };
}

function sendPrivateCollectionsFile(req, res, fileName = '') {
    if (!hasCollectionsAccessSession(req)) {
        return res.status(404).send('Not found');
    }

    const privateCollectionsDir = path.join(__dirname, 'private', 'collections');
    const safeFileName = sanitizeText(fileName).replace(/[^a-zA-Z0-9._-]/g, '');
    const filePath = path.join(privateCollectionsDir, safeFileName);

    if (!filePath.startsWith(privateCollectionsDir)) {
        return res.status(404).send('Not found');
    }

    sendPrivateNoStoreHeaders(res);

    return res.sendFile(filePath);
}

app.get('/collections-login/:loginAccessKey', (req, res) => {
    const loginAccessKey = sanitizeText(req.params.loginAccessKey || '');

    if (!isValidCollectionsLoginUrlKey(loginAccessKey)) {
        return res.status(404).send('Not found');
    }

    sendPrivateNoStoreHeaders(res);
    return sendYHReactShell(req, res);
});

app.post('/collections-login/:loginAccessKey', async (req, res) => {
    const loginAccessKey = sanitizeText(req.params.loginAccessKey || '');

    if (!isValidCollectionsLoginUrlKey(loginAccessKey)) {
        return res.status(404).json({
            success: false,
            message: 'Not found.'
        });
    }

    const password = sanitizeText(req.body?.password || '');

    if (!isValidCollectionsLoginPassword(password)) {
        return res.status(403).json({
            success: false,
            message: 'Invalid Collections password.'
        });
    }

    const token = createCollectionsAccessToken();

    res.cookie(COLLECTIONS_ACCESS_COOKIE_NAME, token, getCollectionsCookieOptions(req));

    return res.json({
        success: true,
        redirectUrl: `/collections/${encodeURIComponent(loginAccessKey)}`
    });
});

app.post('/collections-logout', (req, res) => {
    res.clearCookie(COLLECTIONS_ACCESS_COOKIE_NAME, {
        path: '/'
    });

    return res.json({
        success: true
    });
});

app.get('/collections', (req, res) => {
    return res.status(404).send('Not found');
});

app.get('/collections/:loginAccessKey', (req, res) => {
    const loginAccessKey = sanitizeText(req.params.loginAccessKey || '');

    if (!isValidCollectionsLoginUrlKey(loginAccessKey)) {
        return res.status(404).send('Not found');
    }

    if (!hasCollectionsAccessSession(req)) {
        return res.redirect(`/collections-login/${encodeURIComponent(loginAccessKey)}`);
    }

    sendPrivateNoStoreHeaders(res);
    return sendYHReactShell(req, res);
});

app.get('/collections-assets/collections.css', (req, res) => {
    return sendPrivateCollectionsFile(req, res, 'collections.css');
});

app.get('/collections-assets/collections.js', (req, res) => {
    return sendPrivateCollectionsFile(req, res, 'collections.js');
});

app.use(async (req, res, next) => {
    const pathName = String(req.path || '').replace(/\/+$/, '') || '/';

    if (pathName !== '/plaza' && pathName !== '/plaza.html') {
        return next();
    }

    let user;

    try {
        user = await verifyRequestUser(req);
    } catch (error) {
        console.error('YHU Plaza identity verification failed:', error?.message || error);
        const missingIdentity = error?.yhuIdentityMissing === true;

        return res.status(missingIdentity ? 409 : 503).send(
            missingIdentity
                ? 'Your account identity needs synchronization. Please contact support.'
                : 'Account verification is temporarily unavailable. Please try again.'
        );
    }

    if (!user?.id) {
        return res.redirect('/?redirect=plaza');
    }

    return next();
});

const YH_AI_NURTURE_STATIC_ASSET_PATHS = new Set([
    '/internal/ai-nurture.html',
    '/internal/ai-nurture.css',
    '/internal/ai-nurture.js'
]);

app.use((req, res, next) => {
    const pathName =
        String(req.path || '')
            .replace(/\/+$/, '') ||
        '/';

    /*
     * Only protect the physical AI Nurture files here.
     *
     * Do NOT intercept the clean:
     *   /internal/ai-nurture
     *
     * route, because that route intentionally shows
     * the access form when there is no valid session.
     */
    if (
        !YH_AI_NURTURE_STATIC_ASSET_PATHS
            .has(pathName)
    ) {
        return next();
    }

    if (
        !aiNurtureGate
            .isGateEnabled() ||
        !aiNurtureGate
            .hasValidSession(req)
    ) {
        return res
            .status(404)
            .send('Not Found');
    }

    /*
     * Sensitive internal-console resources should
     * never be cached by browsers/proxies.
     */
    sendPrivateNoStoreHeaders(res);

    return next();
});

/*
 * Browser fallback favicon.
 *
 * Most YHU pages explicitly use /images/logo.avif,
 * but browsers and private/internal pages may still
 * request /favicon.ico automatically.
 *
 * Reuse the existing YHU PNG logo rather than keeping
 * a separate duplicate favicon asset.
 */
app.get('/favicon.ico', (req, res) => {
    res.setHeader(
        'Cache-Control',
        'public, max-age=86400'
    );

    return res.sendFile(
        path.join(
            __dirname,
            'public',
            'images',
            'logo.png'
        )
    );
});


/* YHU_LEGACY_REFERENCE_QUARANTINE
 *
 * Legacy HTML/JS/CSS owners are intentionally retained
 * on disk for migration/reference auditing only.
 *
 * They must never regain runtime ownership now that
 * Vite/React is the canonical frontend.
 */

const YHU_LEGACY_REFERENCE_REDIRECTS = new Map([
    ['/apply.html', '/'],
    ['/dashboard.html', '/dashboard'],
    ['/academy.html', '/academy'],
    ['/plaza.html', '/plaza'],
    ['/federation.html', '/federation'],
    ['/business-chats.html', '/business-chats'],
    ['/privacy.html', '/privacy'],
    ['/terms.html', '/terms'],
    ['/child-safety.html', '/child-safety'],
    ['/delete-account.html', '/delete-account']
]);

app.use((req, res, next) => {
    const pathName =
        String(req.path || '')
            .replace(/\/+$/, '') ||
        '/';

    const target =
        YHU_LEGACY_REFERENCE_REDIRECTS
            .get(pathName);

    if (!target) {
        return next();
    }

    const originalUrl =
        String(req.originalUrl || '');

    const queryIndex =
        originalUrl.indexOf('?');

    const query =
        queryIndex >= 0
            ? originalUrl.slice(queryIndex)
            : '';

    return res.redirect(
        302,
        `${target}${query}`
    );
});

const YHU_LEGACY_REFERENCE_ASSETS =
    new Set([
        '/js/apply.js',
        '/js/dashboard.js',
        '/js/academy.js',
        '/js/plaza.js',
        '/js/federation.js',
        '/js/business-chats.js',
        '/css/plaza.css',
        '/css/federation.css',
        '/css/business-chats.css'
    ]);

app.use((req, res, next) => {
    const pathName =
        String(req.path || '')
            .replace(/\/+$/, '') ||
        '/';

    if (
        !YHU_LEGACY_REFERENCE_ASSETS
            .has(pathName)
    ) {
        return next();
    }

    res.setHeader(
        'Cache-Control',
        'no-store'
    );

    return res
        .status(404)
        .send('Not Found');
});


// Canonical marketing entry point; uses the normal web maintenance policy.
app.get('/download', (req, res) => {
    return res.sendFile(path.join(__dirname, 'public', 'download.html'));
});

// Academy Embed legacy URL now served by React before public static files.
app.get('/academy-embed.html', (req, res) => {
    return sendYHReactShell(req, res);
});

app.use(express.static(path.join(__dirname, 'public'), {
    etag: true,
    lastModified: true,
    setHeaders: (res, filePath) => {
        const normalized = String(filePath || '').replace(/\\/g, '/');

        if (
            normalized.endsWith('/public/js/dashboard-mobile-fix.js') ||
            normalized.endsWith('/public/js/yh-shared-core.js') ||
            normalized.endsWith('/public/js/yh-shared-runtime.js')
        ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
            res.setHeader('Surrogate-Control', 'no-store');
        }
    }
}));

// Anti-Spam (Rate Limiting)
const AUTH_OTP_RATE_LIMIT_PATHS = new Set([
    '/verify-otp',
    '/resend-otp',
    '/forgot-password',
    '/verify-forgot-otp',
    '/reset-password'
]);

const AUTH_WRITE_RATE_LIMIT_PATHS = new Set([
    '/register',
    '/login',
    '/change-password'
]);

const PUBLIC_LANDING_RATE_LIMIT_PATHS = new Set([
    '/public/landing-feed'
]);

const authOtpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 120,
    message: { success: false, message: "Please wait a moment and try again." },
    standardHeaders: true,
    legacyHeaders: false
});

const authWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    message: { success: false, message: "Please wait a moment and try again." },
    standardHeaders: true,
    legacyHeaders: false
});

const publicLandingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 240,
    message: { success: false, message: "Please wait a moment and try again." },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => String(req.method || '').toUpperCase() !== 'GET'
});

const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 240,
    message: { success: false, message: "Please wait a moment and try again." },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => {
        const path = String(req.path || '').trim().toLowerCase();

        // Do not rate-limit admin routes.
        // Anyone who already knows the secret admin URL and correct credentials
        // should not be blocked by the generic public API limiter.
        if (path === '/admin/login' || path.startsWith('/admin/')) return true;

        // OTP / password recovery routes use their own relaxed limiter.
        if (AUTH_OTP_RATE_LIMIT_PATHS.has(path)) return true;

        // Register/login should not share the same bucket as public polling routes.
        if (AUTH_WRITE_RATE_LIMIT_PATHS.has(path)) return true;

        // Public landing live polling uses its own dedicated limiter.
        if (PUBLIC_LANDING_RATE_LIMIT_PATHS.has(path)) return true;

        // Academy UI reads (feed, member search, membership status) are normal in-app polling.
        // The generic limiter is too aggressive here and causes 429 spam in the console.
        const method = String(req.method || '').trim().toUpperCase();

        if (
            method === 'POST' &&
            /^\/academy\/community\/members\/[^/]+\/follow$/.test(path)
        ) {
            return true;
        }

        if (method === 'GET') {
            if (path === '/academy/membership-status') return true;
            if (path === '/academy/home') return true;
            if (path === '/academy/community/members') return true;
            if (path === '/academy/community/niches') return true;
            if (path === '/academy/feed' || path.startsWith('/academy/feed/')) return true;

            // Realtime inbox/bootstrap reads are normal authenticated UI hydration.
            // They can run during iframe boot and tab restoration, so they must not
            // consume the generic public API limiter bucket.
            if (path === '/realtime/bootstrap') return true;
            if (path === '/realtime/rooms') return true;

            // Wallet, payment, payout, subscription, and Academy Learn From reads are normal dashboard state reads.
            // They can fire during dashboard boot, Wallet open, Settings open, Academy boot, and iframe sync.
            if (path === '/payments/options') return true;
            if (path === '/payments/my-ledger') return true;
            if (path === '/payments/subscriptions') return true;
            if (path === '/payments/academy/learn-from-access') return true;
            if (path === '/payouts/options') return true;
            if (path === '/payouts/balance') return true;
            if (path === '/payouts/my-ledger') return true;

            if (path === '/plaza/feed' || path.startsWith('/plaza/feed/')) return true;
            if (path === '/plaza/opportunities' || path.startsWith('/plaza/opportunities/')) return true;
            if (path === '/plaza/directory' || path.startsWith('/plaza/directory/')) return true;
            if (path === '/plaza/regions' || path.startsWith('/plaza/regions/')) return true;
            if (path === '/plaza/bridge' || path.startsWith('/plaza/bridge/')) return true;
            if (path === '/plaza/requests' || path.startsWith('/plaza/requests/')) return true;
            if (path === '/plaza/messages' || path.startsWith('/plaza/messages/')) return true;

            // Federation Dashboard reads are normal authenticated UI state reads.
            // They can fire during iframe boot, tab sync, and dashboard refresh, so they should not share the generic API limiter.
            if (path === '/federation/application-status') return true;
            if (path === '/federation/me') return true;
            if (path === '/federation/directory') return true;
            if (path === '/federation/command') return true;
            if (path === '/federation/referrals') return true;
            if (path === '/federation/deal-rooms') return true;
            if (path === '/federation/connect/opportunities') return true;
            if (path === '/federation/connect/my-requests') return true;
            if (path === '/federation/influence') return true;

            // Normal authenticated Dashboard / Academy hydration reads.
            // These are read-only UI state requests and must not consume
            // the generic public API limiter bucket.
            if (path === '/universe/profile') return true;
            if (path === '/contacts') return true;
            if (path === '/universe/referrals/me') return true;
            if (path === '/universe/tutorials') return true;

            if (path === '/academy/profile') return true;
            if (path === '/academy/progression') return true;
            if (path === '/academy/champions') return true;
            if (path === '/academy/leaderboard') return true;
            if (path === '/academy/squad') return true;
            if (path === '/academy/squad/leaderboard') return true;
            if (path === '/academy/squad/contributors') return true;
            if (path === '/academy/squad/missions') return true;

            if (path === '/plaza/application-status') return true;
            if (path === '/plaza/reputation') return true;

            if (path === '/realtime/notifications') return true;
            if (path === '/member/system-notifications') return true;

            if (path === '/universe/collections' || path.startsWith('/universe/collections/')) return true;
        }

        return false;
    }
});

app.use('/api/verify-otp', authOtpLimiter);
app.use('/api/resend-otp', authOtpLimiter);
app.use('/api/forgot-password', authOtpLimiter);
app.use('/api/verify-forgot-otp', authOtpLimiter);
app.use('/api/reset-password', authOtpLimiter);

app.use('/api/register', authWriteLimiter);
app.use('/api/login', authWriteLimiter);
app.use(
    '/api/change-password',
    authWriteLimiter
);
app.use(
    '/api/public/landing-feed',
    publicLandingLimiter
);

app.use('/api', apiLimiter);

// --- MVC ROUTING ---
const viewRoutes = require('./routes/viewRoutes');
const apiRoutes = require('./routes/apiRoutes');
const { createAdminRouters } = require('./routes/admin-auth-routes');
const { startAiNurtureWorker } = require('./backend/services/aiNurtureWorker');
const academyMemberProfileSupabaseRepo = require('./backend/repositories/academyMemberProfileSupabaseRepo');

const { pageRouter: adminPageRouter, apiRouter: adminApiRouter } = createAdminRouters({
    onMaintenanceModeChanged: async (enabled) => {
        if (!enabled) {
            return;
        }

        io.of('/').emit(
            'maintenanceMode',
            {
                enabled: true,
                message:
                    'Young Hustlers Universe is temporarily under maintenance.'
            }
        );

        publicLandingNamespace.emit(
            'maintenanceMode',
            {
                enabled: true,
                message:
                    'Young Hustlers Universe is temporarily under maintenance.'
            }
        );

        io.of('/')
            .disconnectSockets(true);

        publicLandingNamespace
            .disconnectSockets(true);
    }
});

app.use(adminApiRouter);
app.use(adminPageRouter);


/* YHU_REACT_SPA_CUTOVER */

const YHU_REACT_DIST_DIR =
    path.join(
        __dirname,
        'frontend',
        'dist'
    );

const YHU_REACT_INDEX_FILE =
    path.join(
        YHU_REACT_DIST_DIR,
        'index.html'
    );

const YHU_HOMEPAGE_SHELL_NAME = 'home-entry.html';

app.get('/' + YHU_HOMEPAGE_SHELL_NAME, redirectLegacyYhuPage('/'));

app.use(
    express.static(
        YHU_REACT_DIST_DIR,
        {
            index: false,
            fallthrough: true
        }
    )
);

function sendYHReactShell(req, res) {
    sendPrivateNoStoreHeaders(res);

    return res.sendFile(
        YHU_REACT_INDEX_FILE
    );
}

function redirectLegacyYhuPage(targetPath) {
    return (req, res) => {
        const originalUrl =
            String(
                req.originalUrl ||
                ''
            );

        const queryIndex =
            originalUrl.indexOf('?');

        const query =
            queryIndex >= 0
                ? originalUrl.slice(
                    queryIndex
                )
                : '';

        return res.redirect(
            302,
            `${targetPath}${query}`
        );
    };
}

/*
 * Compatibility for old bookmarks and payment return URLs.
 */
app.get(
    '/apply.html',
    redirectLegacyYhuPage('/')
);

app.get(
    '/dashboard.html',
    redirectLegacyYhuPage('/dashboard')
);

app.get(
    '/academy.html',
    redirectLegacyYhuPage('/academy')
);

app.get(
    '/plaza.html',
    redirectLegacyYhuPage('/plaza')
);

app.get(
    '/federation.html',
    redirectLegacyYhuPage('/federation')
);

app.get(
    '/business-chats.html',
    redirectLegacyYhuPage('/business-chats')
);

app.get(
    '/apply',
    redirectLegacyYhuPage('/')
);

/*
 * React landing/auth ownership.
 */
app.get('/', (_req, res) => {
    sendPrivateNoStoreHeaders(res);
    return res.sendFile(path.join(YHU_REACT_DIST_DIR, YHU_HOMEPAGE_SHELL_NAME));
});

app.get(
    /^\/(?:login|register|forgot-password)\/?$/,
    sendYHReactShell
);

/*
 * React application/workspace ownership.
 *
 * dashboard-v3 and academy-embed remain separate.
 */
app.get(
    /^\/(?:dashboard|messages|academy(?:\/.*)?|plaza(?:\/.*)?|federation(?:\/.*)?|business-chats(?:\/.*)?|profile|wallet|settings)\/?$/,
    sendYHReactShell
);

function sendYHSoftProtectedShell(req, res, fileName) {
    sendPrivateNoStoreHeaders(res);
    return res.sendFile(path.join(__dirname, 'public', fileName));
}

// Legacy Academy embed retired.
// Current Academy experience is owned by the unified /dashboard workspace.
// Route intentionally disabled pending final regression validation.

app.get(/^\/(?:privacy|terms|child-safety|delete-account)\/?$/, sendYHReactShell);

app.get('/academy-embed', (req, res) => sendYHReactShell(req, res));

app.use('/', viewRoutes);
app.post(
    '/api/academy/messages/uploads',
    requireApiUser,
    express.raw({
        type: ['*/*'],
        limit: '55mb'
    }),
    async (req, res) => {
        try {
            const mimeType = sanitizeText(
                req.headers?.['x-file-mime'] ||
                req.headers?.['content-type'] ||
                'application/octet-stream'
            ).toLowerCase().split(';')[0] || 'application/octet-stream';

            const originalName = safeDecodeUploadHeaderValue(req.headers?.['x-file-name'] || 'upload');

            const buffer = Buffer.isBuffer(req.body)
                ? req.body
                : typeof req.body === 'string'
                    ? Buffer.from(req.body)
                    : Buffer.alloc(0);

            if (!buffer.length) {
                return res.status(400).json({
                    success: false,
                    message: 'No file data received.'
                });
            }

            if (buffer.length > ACADEMY_MESSAGE_MAX_FILE_BYTES) {
                return res.status(400).json({
                    success: false,
                    message: 'File must be 50MB or smaller.'
                });
            }

            const attachment = await saveAcademyMessageUploadToLocal({
                buffer,
                mimeType,
                originalName,
                userId: req.user.id
            });

            return res.status(201).json({
                success: true,
                attachment
            });
        } catch (error) {
            console.error('academy message upload error:', error);
            return res.status(500).json({
                success: false,
                message: 'Failed to upload message file.'
            });
        }
    }
);

app.post(
    '/api/academy/feed/uploads',
    requireApiUser,
    express.raw({
        type: [
            'image/*',
            'video/*',
            'application/octet-stream'
        ],
        limit: '100mb'
    }),
    async (req, res) => {
        try {
            const transportMimeType =
                sanitizeText(
                    req.headers?.['content-type']
                )
                    .toLowerCase()
                    .split(';')[0];

            const declaredMimeType =
                sanitizeText(
                    req.headers?.['x-file-mime']
                )
                    .toLowerCase()
                    .split(';')[0];

            const originalName =
                safeDecodeUploadHeaderValue(
                    req.headers?.['x-file-name'] ||
                    'upload'
                );

            const requestedKind =
                sanitizeText(
                    req.headers?.['x-media-kind']
                ).toLowerCase();

            const buffer =
                Buffer.isBuffer(req.body)
                    ? req.body
                    : typeof req.body ===
                        'string'
                        ? Buffer.from(
                            req.body
                        )
                        : Buffer.alloc(0);

            if (!buffer.length) {
                return res
                    .status(400)
                    .json({
                        success: false,
                        message:
                            'No file data received.'
                    });
            }

            const detectedMedia =
                detectAcademyFeedMediaSignatureV4(
                    buffer,
                    declaredMimeType ||
                    transportMimeType
                );

            if (!detectedMedia) {
                return res
                    .status(400)
                    .json({
                        success: false,
                        message:
                            'Unsupported or invalid image/video file.'
                    });
            }

            if (
                requestedKind &&
                requestedKind !==
                    detectedMedia.kind
            ) {
                return res
                    .status(400)
                    .json({
                        success: false,
                        message:
                            'Uploaded file does not match the selected media type.'
                    });
            }

            const declaredKind =
                getAcademyUploadKind(
                    declaredMimeType
                );

            const transportKind =
                getAcademyUploadKind(
                    transportMimeType
                );

            if (
                declaredKind &&
                declaredKind !==
                    detectedMedia.kind
            ) {
                return res
                    .status(400)
                    .json({
                        success: false,
                        message:
                            'Declared file type does not match the uploaded file.'
                    });
            }

            if (
                transportKind &&
                transportKind !==
                    detectedMedia.kind
            ) {
                return res
                    .status(400)
                    .json({
                        success: false,
                        message:
                            'Transport file type does not match the uploaded file.'
                    });
            }

            const maxBytes =
                detectedMedia.kind ===
                'video'
                    ? ACADEMY_FEED_MAX_VIDEO_BYTES
                    : ACADEMY_FEED_MAX_IMAGE_BYTES;

            if (
                buffer.length >
                maxBytes
            ) {
                return res
                    .status(400)
                    .json({
                        success: false,

                        message:
                            detectedMedia.kind ===
                            'video'
                                ? 'Video must be 100MB or smaller.'
                                : 'Image must be 10MB or smaller.'
                    });
            }

            const media =
                await saveAcademyFeedUploadToLocal({
                    buffer,
                    detectedMedia,
                    originalName,

                    userId:
                        req.user.id
                });

            const receipt =
                createAcademyFeedUploadReceiptV4({
                    userId:
                        req.user.id,
                    media
                });

            return res
                .status(201)
                .set(
                    'Cache-Control',
                    'no-store'
                )
                .json({
                    success: true,

                    media: {
                        ...media,
                        receipt
                    }
                });
        } catch (error) {
            console.error(
                'academy feed upload error:',
                error
            );

            const statusCode =
                Number(
                    error?.statusCode ||
                    error?.status ||
                    500
                );

            return res
                .status(
                    statusCode >= 400 &&
                    statusCode < 600
                        ? statusCode
                        : 500
                )
                .json({
                    success: false,

                    message:
                        error?.message ||
                        'Failed to upload media.'
                });
        }
    }
);

app.post(
    '/api/academy/profile/uploads',
    requireApiUser,
    express.raw({
        type: ['image/*', 'application/octet-stream'],
        limit: '12mb'
    }),
    async (req, res) => {
        try {
            const transportMimeType = sanitizeText(req.headers?.['content-type'])
                .toLowerCase()
                .split(';')[0];

            const declaredMimeType = sanitizeText(req.headers?.['x-file-mime'])
                .toLowerCase()
                .split(';')[0];

            const mimeType = declaredMimeType || transportMimeType;
            const originalName = safeDecodeUploadHeaderValue(req.headers?.['x-file-name'] || 'profile.jpg');
            const assetKind = sanitizeText(req.headers?.['x-asset-kind'] || 'profile').toLowerCase();

            const buffer = Buffer.isBuffer(req.body)
                ? req.body
                : typeof req.body === 'string'
                    ? Buffer.from(req.body)
                    : Buffer.alloc(0);

            if (!buffer.length) {
                return res.status(400).json({
                    success: false,
                    message: 'No image data received.'
                });
            }

            if (!mimeType.startsWith('image/')) {
                return res.status(400).json({
                    success: false,
                    message: 'Only image uploads are supported for profile assets.'
                });
            }

            if (buffer.length > ACADEMY_PROFILE_MAX_IMAGE_BYTES) {
                return res.status(400).json({
                    success: false,
                    message: 'Profile image must be 10MB or smaller.'
                });
            }

            const media = await saveAcademyProfileUploadToLocal({
                buffer,
                mimeType,
                originalName,
                userId: req.user.id,
                assetKind
            });

            return res.status(201).json({
                success: true,
                media
            });
        } catch (error) {
            console.error('academy profile upload error:', error);
            const status = [400, 503].includes(error?.statusCode) ? error.statusCode : 500;
            return res.status(status).json({
                success: false,
                message: 'Failed to upload profile image.'
            });
        }
    }
);

app.get('/api/realtime/profile-access/:targetUserId', requireApiUser, async (req, res) => {
    try {
        const viewerId = sanitizeText(req.user?.id);
        const targetUserId = sanitizeText(req.params.targetUserId);

        if (!viewerId || !targetUserId) {
            return res.status(400).json({
                success: false,
                message: 'Missing profile access target.'
            });
        }

        const access = await getAcademyProfileAccessBlockStatus(viewerId, targetUserId);

        if (access.blocked) {
            return res.status(403).json({
                success: false,
                blocked: true,
                roomId: access.roomId,
                message: 'This profile is not available.'
            });
        }

        return res.json({
            success: true,
            allowed: true,
            blocked: false
        });
    } catch (error) {
        console.error('academy profile access check error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to verify profile access.'
        });
    }
});

app.patch('/api/realtime/rooms/:roomId/hide', requireApiUser, async (req, res) => {
    try {
        const roomId =
            sanitizeText(
                req.params.roomId
            );

        const userId =
            sanitizeText(
                req.user?.id
            );

        const room =
            await realtimeSupabaseRepo
                .hideRoomForUser({
                    userId,
                    roomId,
                    hidden: true
                });

        return res.json({
            success: true,
            roomId,
            room,
            hidden: true,
            deletedForCurrentUserOnly:
                true
        });
    } catch (error) {
        console.error(
            'hide realtime room error:',
            error
        );

        const statusCode =
            Number(
                error?.statusCode ||
                error?.status ||
                500
            );

        return res
            .status(
                statusCode >= 400 &&
                statusCode < 600
                    ? statusCode
                    : 500
            )
            .json({
                success: false,
                message:
                    error?.message ||
                    'Failed to delete conversation from your inbox.'
            });
    }
});

app.patch('/api/realtime/rooms/:roomId/restrict', requireApiUser, async (req, res) => {
    try {
        const roomId =
            sanitizeText(
                req.params.roomId
            );

        const userId =
            sanitizeText(
                req.user?.id
            );

        const restricted =
            req.body?.restricted !==
            false;

        const room =
            await realtimeSupabaseRepo
                .setRoomRestricted({
                    userId,
                    roomId,
                    restricted
                });

        io.to(roomId).emit(
            'roomAccessUpdated',
            {
                roomId,
                action:
                    restricted
                        ? 'restrict'
                        : 'unrestrict',
                restricted,
                restrictedByUserId:
                    userId
            }
        );

        return res.json({
            success: true,
            roomId,
            restricted,
            room
        });
    } catch (error) {
        console.error(
            'restrict realtime room error:',
            error
        );

        const statusCode =
            Number(
                error?.statusCode ||
                error?.status ||
                500
            );

        return res
            .status(
                statusCode >= 400 &&
                statusCode < 600
                    ? statusCode
                    : 500
            )
            .json({
                success: false,
                message:
                    error?.message ||
                    'Failed to restrict conversation.'
            });
    }
});

app.patch('/api/realtime/rooms/:roomId/block', requireApiUser, async (req, res) => {
    try {
        const roomId =
            sanitizeText(
                req.params.roomId
            );

        const userId =
            sanitizeText(
                req.user?.id
            );

        const blocked =
            req.body?.blocked !==
            false;

        const room =
            await realtimeSupabaseRepo
                .setRoomBlocked({
                    userId,
                    roomId,
                    blocked
                });

        const blockedUserIds =
            Array.isArray(
                room?.blocked_user_ids
            )
                ? room.blocked_user_ids
                : [];

        io.to(roomId).emit(
            'roomAccessUpdated',
            {
                roomId,

                action:
                    blocked
                        ? 'block'
                        : 'unblock',

                blocked,

                blockedByUserId:
                    userId,

                blockedUserIds
            }
        );

        return res.json({
            success: true,
            roomId,
            blocked,
            blockedUserIds,
            room
        });
    } catch (error) {
        console.error(
            'block realtime room error:',
            error
        );

        const statusCode =
            Number(
                error?.statusCode ||
                error?.status ||
                500
            );

        return res
            .status(
                statusCode >= 400 &&
                statusCode < 600
                    ? statusCode
                    : 500
            )
            .json({
                success: false,
                message:
                    error?.message ||
                    'Failed to update block status.'
            });
    }
});

app.post('/api/realtime/rooms/:roomId/read', requireApiUser, async (req, res) => {
    try {
        const roomId = sanitizeText(req.params.roomId);
        const userId = sanitizeText(req.user?.id);

        if (!roomId || !userId) {
            return res.status(400).json({
                success: false,
                message: 'Missing room or user.'
            });
        }

        const allowed = await canUserAccessRoom(userId, roomId);
        if (!allowed) {
            return res.status(403).json({
                success: false,
                message: 'Access denied for this room.'
            });
        }

        await markRoomAsReadForUser(userId, roomId);

        return res.json({
            success: true,
            roomId,
            read: true
        });
    } catch (error) {
        console.error('mark room as read error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to mark room as read.'
        });
    }
});

app.get('/api/academy/lead-missions/operator-profile', requireApiUser, async (req, res) => {
    try {
        const userId = sanitizeText(req.user?.id);

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const snap = await leadMissionOperatorsCol.doc(userId).get();

        if (!snap.exists) {
            return res.json({
                success: true,
                exists: false,
                profile: null
            });
        }

        return res.json({
            success: true,
            exists: true,
            profile: mapLeadMissionOperatorProfileDoc(snap)
        });
    } catch (error) {
        console.error('get lead mission operator profile error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load Lead Missions profile.'
        });
    }
});

app.post('/api/academy/lead-missions/operator-profile', requireApiUser, async (req, res) => {
    try {
        const userId = sanitizeText(req.user?.id);

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const { profile, missing } = normalizeLeadMissionOperatorProfilePayload(req.body || {}, req.user || {});

        if (missing.length) {
            return res.status(400).json({
                success: false,
                message: `Please complete the required Lead Missions profile fields: ${missing.join(', ')}.`,
                missing
            });
        }

        const ref = leadMissionOperatorsCol.doc(userId);
        const snap = await ref.get();
        const now = Timestamp.now();

        const payload = {
            ...profile,
            createdAt: snap.exists ? (snap.data()?.createdAt || now) : now,
            submittedAt: snap.exists ? (snap.data()?.submittedAt || now) : now,
            updatedAt: now
        };

        await ref.set(payload, { merge: true });

        const savedSnap = await ref.get();

        return res.json({
            success: true,
            exists: true,
            profile: mapLeadMissionOperatorProfileDoc(savedSnap)
        });
    } catch (error) {
        console.error('save lead mission operator profile error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to save Lead Missions profile.'
        });
    }
});
function mapFederationMemberUserRecord(rawUserId = '', rawUser = {}) {
    const user =
        rawUser &&
        typeof rawUser === 'object' &&
        !Array.isArray(rawUser)
            ? rawUser
            : {};

    const userId =
        sanitizeText(
            rawUserId
        );

    const application =
        user.federationApplication && typeof user.federationApplication === 'object'
            ? user.federationApplication
            : {};

    const name = sanitizeText(
        application.fullName ||
        application.name ||
        user.fullName ||
        user.name ||
        user.displayName ||
        user.username ||
        'Federation Member'
    );

    const role = sanitizeText(
        application.role ||
        application.profession ||
        user.profession ||
        user.role ||
        'Approved Federation Member'
    );

    const category = sanitizeText(
        application.primaryCategory ||
        user.primaryCategory ||
        user.category ||
        'Strategic Operator'
    );

    const country = sanitizeText(application.country || user.country || '');
    const city = sanitizeText(application.city || user.city || '');

    return {
        id: userId,
        userId,
        email: sanitizeText(user.email || application.email || '').toLowerCase(),
        emailLower: sanitizeText(user.email || application.email || '').toLowerCase(),
        name,
        role,
        badge: sanitizeText(user.federationBadge || application.badge || 'Verified'),
        verificationBadges: buildYHVerificationBadges(user),
        referralCode: sanitizeText(
            user.federationReferralCode ||
            ''
        ),
        category,
        country,
        city,
        company: sanitizeText(application.company || user.company || ''),
        description: sanitizeText(
            application.networkValue ||
            application.valueBring ||
            application.background ||
            user.bio ||
            'Approved Federation member with verified strategic access.'
        ).slice(0, 240),
        avatar: sanitizeText(
            user.avatar ||
            user.profilePhoto ||
            user.photoURL ||
            application.avatar ||
            application.profilePhoto ||
            application.photoURL ||
            ''
        ),
        profilePhoto: sanitizeText(
            user.profilePhoto ||
            user.avatar ||
            user.photoURL ||
            application.profilePhoto ||
            application.avatar ||
            application.photoURL ||
            ''
        ),
        photoURL: sanitizeText(
            user.photoURL ||
            user.avatar ||
            user.profilePhoto ||
            application.photoURL ||
            application.avatar ||
            application.profilePhoto ||
            ''
        ),
        coverPhoto: sanitizeText(
            user.coverPhoto ||
            user.cover_photo ||
            application.coverPhoto ||
            application.cover_photo ||
            ''
        ),
        approvedAt: mapFederationConnectTimestamp(user.federationApprovedAt || user.updatedAt || application.reviewedAt),
        source: 'server'
    };
}

function mapFederationMemberUserDoc(docSnap) {
    if (
        !docSnap ||
        typeof docSnap.data !== 'function'
    ) {
        return mapFederationMemberUserRecord(
            '',
            {}
        );
    }

    return mapFederationMemberUserRecord(
        docSnap.id,
        docSnap.data() || {}
    );
}

function normalizePlazaAccessStatus(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    if (!raw) return '';
    if (raw === 'approved' || raw === 'active') return 'approved';
    if (raw === 'under review' || raw === 'pending' || raw === 'pending review' || raw === 'review') return 'under review';
    if (raw === 'screening' || raw === 'in screening') return 'screening';
    if (raw === 'shortlisted' || raw === 'shortlist') return 'shortlisted';
    if (raw === 'waitlisted' || raw === 'waitlist') return 'waitlisted';
    if (raw === 'rejected' || raw === 'denied' || raw === 'not approved') return 'rejected';

    return raw;
}

function isPlazaApprovedServerUser(user = {}) {
    const status = normalizePlazaAccessStatus(
        user.plazaApplication?.status ||
        user.plazaAccessStatus ||
        user.plazaMembershipStatus ||
        user.plazaApplicationStatus ||
        ''
    );

    return user.hasPlazaAccess === true || status === 'approved';
}

function buildPlazaMemberSnapshot(userId = '', user = {}, requestUser = {}) {
    return {
        id: userId,
        name: sanitizeText(user.fullName || user.name || user.displayName || requestUser.name || 'Plaza Member'),
        email: sanitizeText(user.email || requestUser.email || '').toLowerCase(),
        divisions: ['Plaza'],
        status: 'Active'
    };
}

async function getPlazaAccessSnapshotForUser(userId = '', requestUser = {}) {
    const normalizedUserId = sanitizeText(userId);

    if (!normalizedUserId) {
        return {
            hasApplication: false,
            canEnterPlaza: false,
            applicationStatus: '',
            application: null,
            member: null
        };
    }

    if (isLocalSuperdevIdentity({ ...requestUser, id: normalizedUserId, firebaseUid: normalizedUserId })) {
        const application = buildLocalSuperdevApplicationSnapshot({
            division: 'plaza',
            userId: normalizedUserId,
            identity: requestUser
        });

        return {
            hasApplication: true,
            canEnterPlaza: true,
            applicationStatus: 'approved',
            application,
            divisionOverride: buildLocalSuperdevDivisionOverride('plaza'),
            member: buildLocalSuperdevMemberSnapshot({
                division: 'plaza',
                userId: normalizedUserId,
                identity: requestUser
            })
        };
    }

    const userRow =
        await yhuUsersSupabaseRepo
            .getByUid(
                normalizedUserId
            );

    const user =
        userRow
            ? getServerSupabaseAuthUser(
                userRow
            )
            : {};

    const application =
        user.plazaApplication && typeof user.plazaApplication === 'object'
            ? user.plazaApplication
            : null;

    const status = normalizePlazaAccessStatus(
        application?.status ||
        user.plazaAccessStatus ||
        user.plazaMembershipStatus ||
        user.plazaApplicationStatus ||
        ''
    );

    const approved = isPlazaApprovedServerUser(user);
    const divisionOverride = getUserDivisionOverride(user, 'plaza');

    return {
        hasApplication: Boolean(application || status),
        canEnterPlaza: approved,
        applicationStatus: status,
        application,
        divisionOverride,
        member: approved ? buildPlazaMemberSnapshot(normalizedUserId, user, requestUser) : null
    };
}

async function requirePlazaApiAccess(req, res, next) {
    try {
        const snapshot = await getPlazaAccessSnapshotForUser(req.user?.id, req.user);

        if (snapshot.canEnterPlaza === true) {
            return next();
        }

        return res.status(403).json({
            success: false,
            message: 'Plaza access requires admin approval.',
            plazaAccessRequired: true,
            applicationStatus: snapshot.applicationStatus || '',
            hasApplication: snapshot.hasApplication === true
        });
    } catch (error) {
        console.error('requirePlazaApiAccess error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to verify Plaza access.'
        });
    }
}
function isFederationApprovedServerUser(user = {}) {
    const status = sanitizeText(
        user.federationMembershipStatus ||
        user.federationApplicationStatus ||
        user.federationApplication?.status ||
        ''
    ).toLowerCase();

    return user.hasFederationAccess === true || status === 'approved';
}

function buildFederationReferralCode(userId = '', name = '') {
    const base = sanitizeText(name || userId || 'MEMBER')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '')
        .slice(0, 8) || 'MEMBER';

    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `YHF-${base}-${suffix}`;
}

async function getFederationUserState(req, { ensureReferralCode = false } = {}) {
    const userId =
        sanitizeText(
            req.user?.id
        );

    let userRef = null;

    if (isLocalSuperdevIdentity({ ...(req.user || {}), id: userId, firebaseUid: userId })) {
        const application = buildLocalSuperdevApplicationSnapshot({
            division: 'federation',
            userId,
            identity: req.user
        });

        const member = buildLocalSuperdevMemberSnapshot({
            division: 'federation',
            userId,
            identity: req.user
        });

        return {
            userId,
            userRef,
            user: {
                id: userId,
                email: sanitizeText(req.user?.email || process.env.LOCAL_SUPERDEV_EMAIL).toLowerCase(),
                username: sanitizeText(req.user?.username || process.env.LOCAL_SUPERDEV_USERNAME),
                name: getLocalSuperdevDisplayName(req.user),
                fullName: getLocalSuperdevDisplayName(req.user),
                displayName: getLocalSuperdevDisplayName(req.user),
                federationApplication: application,
                federationApplicationStatus: 'approved',
                federationMembershipStatus: 'approved',
                hasFederationAccess: true,
                divisionApplicationOverrides: {
                    federation: buildLocalSuperdevDivisionOverride('federation')
                }
            },
            application,
            approved: true,
            member
        };
    }

    const userRow =
        await yhuUsersSupabaseRepo
            .getByUid(
                userId
            );

    const user =
        userRow
            ? getServerSupabaseAuthUser(
                userRow
            )
            : {};

    const application =
        user.federationApplication && typeof user.federationApplication === 'object'
            ? user.federationApplication
            : null;

    const approved =
        isFederationApprovedServerUser(
            user
        );

    let member =
        approved
            ? mapFederationMemberUserRecord(
                userId,
                user
            )
            : null;

if (ensureReferralCode && approved && member && !member.referralCode) {
    const nextCode =
        buildFederationReferralCode(
            userId,
            member.name
        );

    const nowIso =
        new Date().toISOString();

    await yhuUsersSupabaseRepo
        .patchByUid(
            userId,
            {
                federationReferralCode:
                    nextCode,

                updatedAt:
                    nowIso
            },
            {
                source:
                    'server:federation-referral-code'
            }
        );

    user.federationReferralCode =
        nextCode;

    user.updatedAt =
        nowIso;

    member = {
        ...member,
        referralCode:
            nextCode
    };
}

    return {
        userId,
        userRef,
        user,
        application,
        approved,
        member
    };
}

async function requireFederationApiAccess(req, res, next) {
    try {
        const fedState =
            await getFederationUserState(req);

        if (fedState.approved === true) {
            req.federationState = fedState;
            return next();
        }

        const applicationStatus =
            sanitizeText(
                fedState.user?.federationMembershipStatus ||
                fedState.user?.federationApplicationStatus ||
                fedState.application?.status ||
                ''
            );

        return res.status(403).json({
            success: false,
            message:
                'Federation access requires admin approval.',
            federationAccessRequired: true,
            applicationStatus,
            hasApplication:
                Boolean(
                    fedState.application ||
                    applicationStatus
                )
        });
    } catch (error) {
        console.error(
            'requireFederationApiAccess error:',
            error
        );

        return res.status(500).json({
            success: false,
            message:
                'Failed to verify Federation access.'
        });
    }
}

function mapFederationRequestDoc(docSnap) {
    const mapped = mapFederationSupabaseRequestRecord({
        source_document_id: docSnap.id,
        data: federationConnectSupabaseRepo.normalizeValue(docSnap.data() || {})
    });
    return { ...mapped, sourceDatabase: 'firestore', source: 'firestore' };
}

function normalizeFederationDealRoomType(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    if (raw === 'partnership') return 'partnership';
    if (raw === 'collaboration' || raw === 'collab') return 'collaboration';
    if (raw === 'joint_venture' || raw === 'joint venture' || raw === 'jv') return 'joint_venture';
    if (raw === 'operator_hiring' || raw === 'operator hiring' || raw === 'hiring') return 'operator_hiring';
    if (raw === 'investment' || raw === 'investor') return 'investment';
    if (raw === 'service_deal' || raw === 'service deal' || raw === 'service') return 'service_deal';

    return 'partnership';
}

function normalizeFederationDealRoomStatus(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    if (raw === 'pending_admin_review' || raw === 'pending review' || raw === 'review') return 'pending_admin_review';
    if (raw === 'approved') return 'approved';
    if (raw === 'in_discussion' || raw === 'discussion') return 'in_discussion';
    if (raw === 'commission_due') return 'commission_due';
    if (raw === 'commission_paid') return 'commission_paid';
    if (raw === 'closed') return 'closed';
    if (raw === 'rejected') return 'rejected';

    return 'pending_admin_review';
}

function mapFederationDealRoomDoc(docSnap) {
    const data = docSnap.data() || {};

    return {
        id: docSnap.id,
        title: sanitizeText(data.title || 'Federation Deal Room'),
        roomType: normalizeFederationDealRoomType(data.roomType || data.type),
        description: sanitizeText(data.description || data.text || ''),
        partnerNeed: sanitizeText(data.partnerNeed || ''),
        expectedValueAmount: Math.max(0, Number(data.expectedValueAmount || 0)),
        currency: sanitizeText(data.currency || 'USD').toUpperCase() || 'USD',
        platformCommissionRate: Math.max(0, Math.min(100, Number(data.platformCommissionRate || 20))),
        platformCommissionAmount: Math.max(0, Number(data.platformCommissionAmount || 0)),
        adminStatus: normalizeFederationDealRoomStatus(data.adminStatus),
        dealStatus: sanitizeText(data.dealStatus || 'proposed'),
        commissionStatus: sanitizeText(data.commissionStatus || 'pending'),
        sourceDivision: sanitizeText(data.sourceDivision || 'federation'),
        sourceFeature: sanitizeText(data.sourceFeature || 'deal_rooms'),
        creatorUid: sanitizeText(data.creatorUid),
        creatorName: sanitizeText(data.creatorName || 'Federation Member'),
        creatorEmail: sanitizeText(data.creatorEmail).toLowerCase(),
        participantUids: Array.isArray(data.participantUids)
            ? data.participantUids.map((item) => sanitizeText(item)).filter(Boolean)
            : [],
        linkedPlazaOpportunityId: sanitizeText(data.linkedPlazaOpportunityId),
        academyMissionNeed: sanitizeText(data.academyMissionNeed),
        adminNotes: sanitizeText(data.adminNotes),
        createdAt: mapFederationConnectTimestamp(data.createdAt),
        updatedAt: mapFederationConnectTimestamp(data.updatedAt)
    };
}

let federationCanonicalUsersInFlight = null;
function listFederationCanonicalServerUserRecords() {
    // Coalesce simultaneous Federation-only reads; do not reuse stale snapshots later.
    if (!federationCanonicalUsersInFlight) {
        federationCanonicalUsersInFlight = listCanonicalServerUserRecords(true).finally(() => {
            federationCanonicalUsersInFlight = null;
        });
    }
    return federationCanonicalUsersInFlight;
}

async function listCanonicalServerUserRecords(federationRead = false) {
    const canonicalUsers =
        await yhuUsersSupabaseRepo
            .listCanonicalUsers({
                limit: 5000,
                federationRead
            });

    return canonicalUsers
        .map((item) => {
            const uid =
                sanitizeText(
                    item?.uid
                );

            const user =
                item?.row
                    ? getServerSupabaseAuthUser(
                        item.row
                    )
                    : {};

            return {
                uid,
                user
            };
        })
        .filter(
            item =>
                Boolean(item.uid)
        );
}

async function getFederationReferralSnapshot(member = {}) {
    return buildFederationReferralSnapshot(member, await listFederationCanonicalServerUserRecords());
}

function buildFederationReferralSnapshot(member, canonicalUsers) {
    const referralCode = sanitizeText(member.referralCode).toUpperCase();
    const memberEmail = sanitizeText(member.email).toLowerCase();
    const memberUserId = sanitizeText(member.userId || member.id);

    const referredApplications = [];

    canonicalUsers
        .slice(0, 500)
        .forEach(({ uid, user }) => {
            const app =
                user.federationApplication &&
                typeof user.federationApplication === 'object'
                    ? user.federationApplication
                    : null;

            if (!app) return;

            const byCode =
                referralCode &&
                sanitizeText(
                    app.referralCodeUsed ||
                    app.referredByCode
                ).toUpperCase() === referralCode;

            const byEmail =
                memberEmail &&
                sanitizeText(
                    app.referredByEmail
                ).toLowerCase() === memberEmail;

            const byMemberId =
                memberUserId &&
                sanitizeText(
                    app.referredByMemberId ||
                    app.referredByUserId
                ) === memberUserId;

            if (
                !byCode &&
                !byEmail &&
                !byMemberId
            ) {
                return;
            }

            referredApplications.push({
                id:
                    sanitizeText(
                        app.id ||
                        `FED-APP-${uid}`
                    ),

                userId:
                    uid,

                fullName:
                    sanitizeText(
                        app.fullName ||
                        app.name ||
                        user.fullName ||
                        user.name ||
                        'Federation Applicant'
                    ),

                email:
                    sanitizeText(
                        app.email ||
                        user.email ||
                        ''
                    ).toLowerCase(),

                role:
                    sanitizeText(
                        app.role ||
                        app.profession ||
                        ''
                    ),

                primaryCategory:
                    sanitizeText(
                        app.primaryCategory ||
                        ''
                    ),

                country:
                    sanitizeText(
                        app.country ||
                        user.country ||
                        ''
                    ),

                city:
                    sanitizeText(
                        app.city ||
                        user.city ||
                        ''
                    ),

                status:
                    sanitizeText(
                        app.status ||
                        user.federationApplicationStatus ||
                        'Under Review'
                    ),

                createdAt:
                    mapFederationConnectTimestamp(
                        app.createdAt ||
                        app.submittedAt ||
                        user.createdAt
                    ),

                submittedAt:
                    mapFederationConnectTimestamp(
                        app.submittedAt ||
                        app.createdAt
                    )
            });
        });

    referredApplications.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    return {
        referralCode,
        inviteUrlPath: `/?ref=${encodeURIComponent(referralCode)}`,
        total: referredApplications.length,
        pending: referredApplications.filter((item) =>
            ['pending', 'under review', 'screening'].includes(String(item.status || '').toLowerCase())
        ).length,
        shortlisted: referredApplications.filter((item) =>
            String(item.status || '').toLowerCase() === 'shortlisted'
        ).length,
        approved: referredApplications.filter((item) =>
            String(item.status || '').toLowerCase() === 'approved'
        ).length,
        recent: referredApplications.slice(0, 10)
    };
}
app.get('/api/federation/me', requireApiUser, async (req, res) => {
    try {
        const includeReferrals = req.query?.includeReferrals !== '0';
        const fedState = await getFederationUserState(req);
        const user = fedState.user || {};

        const currentUser = {
            id: fedState.userId,
            email: sanitizeText(user.email || req.user?.email || '').toLowerCase(),
            emailLower: sanitizeText(user.email || req.user?.email || '').toLowerCase(),
            name: sanitizeText(
                user.fullName ||
                user.name ||
                user.displayName ||
                req.user?.name ||
                req.user?.username ||
                'Federation Member'
            ),
            username: sanitizeText(user.username || req.user?.username || '')
        };

        const rawStatus = sanitizeText(
            user.federationMembershipStatus ||
            user.federationApplicationStatus ||
            fedState.application?.status ||
            ''
        );

        let referrals = null;
        if (includeReferrals && fedState.approved) {
            try {
                const referralState = fedState.member?.referralCode
                    ? fedState
                    : await getFederationUserState(req, { ensureReferralCode: true });
                if (referralState.approved && referralState.member?.referralCode) {
                    fedState.member = referralState.member;
                    referrals = await getFederationReferralSnapshot(referralState.member);
                }
            } catch (error) {
                // Membership and application details stay available during referral data failures.
                console.error('federation me referral snapshot error:', error?.message || error);
            }
        }

        return res.json({
            success: true,
            currentUser,
            application: fedState.application,
            applications: fedState.application ? [fedState.application] : [],
            applicationStatus: rawStatus,
            canEnterFederation: fedState.approved,
            member: fedState.member,
            divisionOverride: getUserDivisionOverride(user, 'federation'),
            referrals
        });
    } catch (error) {
        console.error('federation me error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load Federation member state.'
        });
    }
});

const { buildFederationDirectoryFilter } = require('./backend/services/federationDirectoryFilter');
const isVisibleFederationDirectoryCard = buildFederationDirectoryFilter();

function buildFederationDirectoryResult(canonicalUsers) {
    return canonicalUsers
        .filter(isVisibleFederationDirectoryCard)
        .slice(0, 200)
        .map(({ uid, user }) => mapFederationMemberUserRecord(uid, user))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
}

app.get('/api/federation/directory', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const members = buildFederationDirectoryResult(await listFederationCanonicalServerUserRecords());

        return res.json({
            success: true,
            members
        });
    } catch (error) {
        console.error('federation directory error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load Federation directory.'
        });
    }
});


/* PATCH: Federation Supabase public write dual-sync helpers batch 1 */
function federationDualSyncText(value = '', fallback = '') {
    if (value === null || value === undefined) return fallback;
    return String(value).trim();
}

function federationDualSyncNowIso() {
    return new Date().toISOString();
}

async function syncFederationConnectionRequestToSupabaseRecord(requestId = '', data = {}, options = {}) {
    const cleanRequestId = federationDualSyncText(requestId || data?.id);

    if (!cleanRequestId || !federationConnectSupabaseRepo?.buildFederationPayload) {
        return null;
    }

    try {
        const normalized = federationConnectSupabaseRepo.normalizeValue({
            ...(data && typeof data === 'object' ? data : {}),
            id: cleanRequestId,
            updatedAt: data?.updatedAt || federationDualSyncNowIso()
        });

        const payload = federationConnectSupabaseRepo.buildFederationPayload({
            sourceCollectionPath: 'federationConnectionRequests',
            sourceDocumentId: cleanRequestId,
            sourceDocumentPath: `federationConnectionRequests/${cleanRequestId}`,
            data: {
                ...normalized,
                id: cleanRequestId,
                sourceDatabase: 'supabase',
                dualSyncedFrom: federationDualSyncText(options.source || 'federation-public-write')
            }
        });

        return await federationConnectSupabaseRepo.upsertFederationRecord(payload);
    } catch (error) {
        console.error('Federation connection request Supabase dual-sync failed:', error?.message || error);
        return null;
    }
}

async function syncFederationDealRoomToSupabaseRecord(roomId = '', data = {}, options = {}) {
    const cleanRoomId = federationDualSyncText(roomId || data?.id);

    if (!cleanRoomId || !federationConnectSupabaseRepo?.buildFederationPayload) {
        return null;
    }

    try {
        const normalized = federationConnectSupabaseRepo.normalizeValue({
            ...(data && typeof data === 'object' ? data : {}),
            id: cleanRoomId,
            roomId: data?.roomId || cleanRoomId,
            updatedAt: data?.updatedAt || federationDualSyncNowIso()
        });

        const payload = federationConnectSupabaseRepo.buildFederationPayload({
            sourceCollectionPath: 'federationDealRooms',
            sourceDocumentId: cleanRoomId,
            sourceDocumentPath: `federationDealRooms/${cleanRoomId}`,
            data: {
                ...normalized,
                id: cleanRoomId,
                roomId: normalized.roomId || cleanRoomId,
                sourceDatabase: 'supabase',
                dualSyncedFrom: federationDualSyncText(options.source || 'federation-public-write')
            }
        });

        return await federationConnectSupabaseRepo.upsertFederationRecord(payload);
    } catch (error) {
        console.error('Federation deal room Supabase dual-sync failed:', error?.message || error);
        return null;
    }
}
/* END PATCH: Federation Supabase public write dual-sync helpers batch 1 */

/* PATCH: Federation Supabase read overrides batch 1 */
function getFederationSupabaseRecordPayload(row = {}) {
    const data = row && row.data && typeof row.data === 'object' ? row.data : {};

    return {
        ...data,
        id: sanitizeText(row.source_document_id || data.id || row.id),
        sourceDatabase: 'supabase',
        source: 'supabase',
        createdAt: sanitizeText(data.createdAt || data.submittedAt || row.created_at_source || row.created_at || ''),
        updatedAt: sanitizeText(data.updatedAt || data.reviewedAt || row.updated_at_source || row.updated_at || '')
    };
}

function mapFederationSupabaseRequestRecord(row = {}) {
    const data = getFederationSupabaseRecordPayload(row);

    return {
        ...data,
        id: sanitizeText(row.source_document_id || data.id || row.id),
        leadId: sanitizeText(data.leadId),
        ownerUid: sanitizeText(data.ownerUid || data.ownerUserId || data.sellerUid || data.sellerId),
        requesterUid: sanitizeText(data.requesterUid || data.requesterId || data.buyerUid || data.buyerId || data.userId),
        requesterName: sanitizeText(data.requesterName || data.memberName || data.buyerName || ''),
        requesterEmail: sanitizeText(data.requesterEmail || data.email || '').toLowerCase(),
        targetUserId: sanitizeText(data.targetUserId || data.targetUid || data.providerUid || row.target_user_id),
        providerUid: sanitizeText(data.providerUid || data.providerId || row.target_user_id),
        providerName: sanitizeText(data.providerName || data.targetName || ''),
        opportunityTitle: sanitizeText(data.opportunityTitle || data.leadTitle || data.title || row.title),
        status: sanitizeText(data.status || row.status || 'pending_admin_match'),
        adminStatus: sanitizeText(data.adminStatus || data.reviewStatus || row.review_status || 'pending_review'),
        paymentStatus: sanitizeText(data.paymentStatus || ''),
        budgetRange: sanitizeText(data.budgetRange || 'not_sure'),
        urgency: sanitizeText(data.urgency || 'normal'),
        preferredIntroType: sanitizeText(data.preferredIntroType || 'admin_brokered'),
        requestReason: sanitizeText(data.requestReason || data.reason || ''),
        intendedUse: sanitizeText(data.intendedUse || ''),
        notes: sanitizeText(data.notes || data.adminNote || ''),
        createdAt: sanitizeText(data.createdAt || row.created_at_source || ''),
        updatedAt: sanitizeText(data.updatedAt || row.updated_at_source || '')
    };
}

function mapFederationSupabaseDealRoomRecord(row = {}) {
    const data = getFederationSupabaseRecordPayload(row);

    return {
        ...data,
        id: sanitizeText(row.source_document_id || data.id || row.id),
        title: sanitizeText(data.title || data.roomTitle || row.title),
        roomType: normalizeFederationDealRoomType(data.roomType || data.type || row.category),
        description: sanitizeText(data.description || row.body || ''),
        partnerNeed: sanitizeText(data.partnerNeed || ''),
        expectedValueAmount: Number(data.expectedValueAmount || 0),
        currency: sanitizeText(data.currency || 'USD').toUpperCase() || 'USD',
        platformCommissionRate: Number(data.platformCommissionRate || 0),
        platformCommissionAmount: Number(data.platformCommissionAmount || 0),
        adminStatus: sanitizeText(data.adminStatus || row.review_status || 'pending_admin_review'),
        dealStatus: sanitizeText(data.dealStatus || data.status || row.status || 'proposed'),
        commissionStatus: sanitizeText(data.commissionStatus || 'not_priced'),
        creatorUid: sanitizeText(data.creatorUid || data.ownerUid || row.owner_user_id),
        creatorName: sanitizeText(data.creatorName || ''),
        creatorEmail: sanitizeText(data.creatorEmail || '').toLowerCase(),
        participantUids: Array.isArray(data.participantUids)
            ? data.participantUids.map((item) => sanitizeText(item)).filter(Boolean)
            : [sanitizeText(row.owner_user_id), sanitizeText(row.target_user_id)].filter(Boolean),
        linkedPlazaOpportunityId: sanitizeText(data.linkedPlazaOpportunityId || ''),
        academyMissionNeed: sanitizeText(data.academyMissionNeed || ''),
        adminNotes: sanitizeText(data.adminNotes || data.adminNote || ''),
        createdAt: sanitizeText(data.createdAt || row.created_at_source || ''),
        updatedAt: sanitizeText(data.updatedAt || row.updated_at_source || '')
    };
}

function mergeFederationRowsById(primary = [], secondary = []) {
    const merged = [];
    const positions = new Map();

    [...primary, ...secondary].forEach((item) => {
        const id = sanitizeText(item && item.id);
        if (!id) return;

        const existingIndex = positions.get(id);

        if (existingIndex === undefined) {
            positions.set(id, merged.length);
            merged.push(item);
            return;
        }

        const existing = merged[existingIndex];
        const incomingTime = Date.parse(String(item.updatedAt || '')) || 0;
        const existingTime = Date.parse(String(existing.updatedAt || '')) || 0;

        if (incomingTime > existingTime) {
            merged[existingIndex] = item;
        }
    });

    return merged;
}

async function listFederationSupabaseRequestsForUser(userId = '', limit = 100) {
    const uid = sanitizeText(userId);
    if (!uid) return [];
    const keys = ['requesterUid', 'requesterId', 'buyerUid', 'buyerId', 'userId'];
    const groups = await Promise.all(keys.map(key =>
        federationConnectSupabaseRepo.listFederationRecords('connection_request', {
            dataContains: { [key]: uid }, limit
        })
    ));
    const rows = groups.flat().filter(row => {
        const data = row?.data || {};
        const requester = keys.map(key => sanitizeText(data[key])).find(Boolean);
        return requester === uid;
    });
    return mergeFederationRowsById(rows.map(mapFederationSupabaseRequestRecord), [])
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, limit);
}

async function listFederationFirebaseRequestsForUser(userId = '', limit = 100) {
    const cleanUserId = sanitizeText(userId);

    if (!cleanUserId) return [];

    const snap = await firestore
        .collection('federationConnectionRequests')
        .where('requesterUid', '==', cleanUserId)
        .limit(limit)
        .get();

    const requests = [];
    snap.forEach((docSnap) => requests.push(mapFederationRequestDoc(docSnap)));

    return requests;
}

async function listFederationMergedRequestsForUser(userId = '', limit = 100) {
    const results = await Promise.allSettled([
        listFederationSupabaseRequestsForUser(userId, limit),
        listFederationFirebaseRequestsForUser(userId, limit)
    ]);
    if (results.every(result => result.status === 'rejected')) {
        const error = new Error('Federation requests could not be loaded from either data source.');
        error.statusCode = 503;
        throw error;
    }
    results.forEach((result, index) => {
        if (result.status === 'rejected') {
            console.error('Federation requests read fallback:', index === 0 ? 'Supabase' : 'Firestore', result.reason?.message);
        }
    });
    if (results[0].status === 'rejected') {
        const error = new Error('Federation requests are temporarily unavailable from the primary data source.');
        error.statusCode = 503;
        throw error;
    }
    const primary = results[0].value;
    const fallback = results[1].status === 'fulfilled' ? results[1].value : [];
    return mergeFederationRowsById(primary, fallback)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, limit);
}

async function listFederationSupabaseDealRoomsForUser(userId = '', limit = 100, signal) {
    const uid = sanitizeText(userId);
    if (!uid) return [];
    const filters = [
        { dataContains: { participantUids: [uid] }, limit },
        { dataContains: { creatorUid: uid }, limit },
        { ownerUserId: uid, limit },
        { targetUserId: uid, limit }
    ];
    const groups = await Promise.all(filters.map(filter =>
        federationConnectSupabaseRepo.listFederationRecords('deal_room', { ...filter, signal })
    ));
    const rows = groups.flat().filter(row => {
        const data = row?.data || {};
        if (Array.isArray(data.participantUids)) {
            return data.participantUids.some(id => sanitizeText(id) === uid);
        }
        // Older records without participant lists retain creator/owner/target access.
        return [data.creatorUid, data.ownerUid, row.owner_user_id, row.target_user_id]
            .some(id => sanitizeText(id) === uid);
    });
    return mergeFederationRowsById(rows.map(mapFederationSupabaseDealRoomRecord), [])
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, limit);
}

async function listFederationFirebaseDealRoomsForUser(userId = '', limit = 100) {
    const cleanUserId = sanitizeText(userId);

    if (!cleanUserId) return [];

    const snap = await firestore
        .collection('federationDealRooms')
        .where('participantUids', 'array-contains', cleanUserId)
        .limit(limit)
        .get();

    const rooms = [];
    snap.forEach((docSnap) => rooms.push(mapFederationDealRoomDoc(docSnap)));

    return rooms;
}

async function boundedFederationDealRoomRead(read, timeoutMs) {
    const controller = new AbortController();
    let timer;
    try {
        const deadline = new Promise((_, reject) => {
            timer = setTimeout(() => {
                reject(new Error('Federation Deal Rooms data source timed out.'));
                controller.abort();
            }, timeoutMs);
        });
        return await Promise.race([Promise.resolve().then(() => read(controller.signal)), deadline]);
    } finally {
        clearTimeout(timer);
    }
}

async function listFederationMergedDealRoomsForUser(userId = '', limit = 100, timeoutMs = 6500) {
    const results = await Promise.allSettled([
        boundedFederationDealRoomRead(signal => listFederationSupabaseDealRoomsForUser(userId, limit, signal), timeoutMs),
        boundedFederationDealRoomRead(() => listFederationFirebaseDealRoomsForUser(userId, limit), timeoutMs)
    ]);
    if (results.every(result => result.status === 'rejected')) {
        const error = new Error('Federation Deal Rooms could not be loaded from either data source.');
        error.statusCode = 503;
        throw error;
    }
    results.forEach((result, index) => {
        if (result.status === 'rejected') {
            console.error('Federation Deal Rooms read fallback:', index === 0 ? 'Supabase' : 'Firestore', result.reason?.message);
        }
    });
    const primary = results[0].status === 'fulfilled' ? results[0].value : [];
    const fallback = results[1].status === 'fulfilled' ? results[1].value : [];
    const rooms = mergeFederationRowsById(primary, fallback)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, limit);
    return { rooms, partial: results.some(result => result.status === 'rejected') };
}

app.get('/api/federation/command', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const fedState = req.federationState;

        if (!fedState.approved) {
            return res.status(403).json({
                success: false,
                message: 'Federation access is required.'
            });
        }

        const [canonicalUsers, requests, connectOpportunitiesCount] = await Promise.all([
            listFederationCanonicalServerUserRecords(),
            listFederationMergedRequestsForUser(fedState.userId, 100).catch(error => {
                console.error('federation command requests unavailable:', error?.message || error);
                return null;
            }),
            countSupabaseFederationReadyLeadMissions().catch(error => {
                console.error('federation command opportunities count unavailable:', error?.message || error);
                return null;
            })
        ]);

        const members =
            canonicalUsers
                .filter(
                    ({ user }) =>
                        user.hasFederationAccess === true
                )
                .slice(0, 300)
                .map(
                    ({ uid, user }) =>
                        mapFederationMemberUserRecord(
                            uid,
                            user
                        )
                );

        const countries = new Set(members.map((member) => member.country).filter(Boolean));
        const categories = new Set(members.map((member) => member.category).filter(Boolean));

        let overview;
        if (req.query?.includeOverview === '1') {
            res.set('Cache-Control', 'private, no-store');
            // These protected detail reads use the same canonical scan as the stats.
            // Keep optional failures local so Command can still render and retry them separately.
            overview = {};
            try {
                overview.members = buildFederationDirectoryResult(canonicalUsers);
            } catch (error) {
                console.error('federation command directory unavailable:', error?.message || error);
            }
            if (fedState.member?.referralCode) {
                try {
                    overview.referrals = buildFederationReferralSnapshot(fedState.member, canonicalUsers);
                } catch (error) {
                    console.error('federation command referrals unavailable:', error?.message || error);
                }
            }
            if (requests && sanitizeText(req.user?.id) === fedState.userId) {
                overview.requests = requests;
            }
        }

        return res.json({
            success: true,
            source: 'supabase-merged',
            ...(overview ? { overview } : {}),
            command: {
                member: fedState.member,
                stats: {
                    approvedMembers: members.length,
                    countriesActive: countries.size,
                    sectorsLive: categories.size,
                    connectOpportunities: connectOpportunitiesCount,
                    myRequests: requests?.length ?? null,
                    pendingRequests: requests?.filter((item) =>
                        ['pending_admin_match', 'pending_review'].includes(String(item.status || '').toLowerCase())
                    ).length ?? null,
                    completedRequests: requests?.filter((item) =>
                        String(item.status || '').toLowerCase() === 'completed'
                    ).length ?? null
                }
            }
        });
    } catch (error) {
        console.error('federation command Supabase override error:', error);

        return res.status(500).json({
            success: false,
            source: 'supabase-merged',
            message: 'Failed to load Federation command.'
        });
    }
});

app.get('/api/federation/deal-rooms', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const fedState = req.federationState;

        if (!fedState?.approved) {
            return res.status(403).json({
                success: false,
                message: 'Federation access is required.'
            });
        }

        const { rooms, partial } = await listFederationMergedDealRoomsForUser(fedState.userId, 100);

        return res.json({
            success: true,
            source: 'supabase-merged',
            rooms,
            partial
        });
    } catch (error) {
        console.error('federation deal rooms Supabase override error:', error);

        return res.status(error?.statusCode === 503 ? 503 : 500).json({
            success: false,
            source: 'supabase-merged',
            message: 'Failed to load Federation Deal Rooms.'
        });
    }
});

app.get('/api/federation/requests', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const requesterUid = sanitizeText(req.user?.id);

        if (!requesterUid) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const fedState = await getFederationUserState(req);

        if (!fedState.approved) {
            return res.status(403).json({
                success: false,
                message: 'Federation access is required.'
            });
        }

        const requests = await listFederationMergedRequestsForUser(fedState.userId, 100);

        return res.json({
            success: true,
            source: 'supabase-merged',
            requests
        });
    } catch (error) {
        console.error('federation requests Supabase override error:', error);

        return res.status(500).json({
            success: false,
            source: 'supabase-merged',
            message: 'Failed to load Federation requests.'
        });
    }
});

app.get('/api/federation/connect/my-requests', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const requesterUid = sanitizeText(req.user?.id);

        if (!requesterUid) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const requests = await listFederationMergedRequestsForUser(requesterUid, 100);

        return res.json({
            success: true,
            source: 'supabase-merged',
            requests
        });
    } catch (error) {
        console.error('federation connect my-requests Supabase override error:', error);

        return res.status(error?.statusCode === 503 ? 503 : 500).json({
            success: false,
            source: 'supabase-merged',
            message: 'Failed to load your Federation Connect requests.'
        });
    }
});
/* END PATCH: Federation Supabase read overrides batch 1 */


app.get('/api/federation/referrals', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const fedState = req.federationState?.member?.referralCode
            ? req.federationState
            : await getFederationUserState(req, { ensureReferralCode: true });

        if (!fedState.approved) {
            return res.status(403).json({
                success: false,
                message: 'Federation access is required.'
            });
        }

        if (!fedState.member?.referralCode) throw new Error('Federation referral code unavailable.');
        const referrals = await getFederationReferralSnapshot(fedState.member);
        const includeAccess = req.query?.includeAccess === '1';
        if (includeAccess) res.set('Cache-Control', 'private, no-store');

        return res.json({
            success: true,
            referrals,
            ...(includeAccess ? {
                access: { canEnterFederation: true, member: fedState.member }
            } : {})
        });
    } catch (error) {
        console.error('federation referrals error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load Federation referrals.'
        });
    }
});


app.post('/api/federation/deal-rooms', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const fedState = await getFederationUserState(req);

        if (!fedState.approved) {
            return res.status(403).json({
                success: false,
                message: 'Federation access is required.'
            });
        }

        const body = req.body || {};
        const title = sanitizeText(body.title).slice(0, 140);
        const description = sanitizeText(body.description || body.text).slice(0, 1600);

        if (!title) {
            return res.status(400).json({
                success: false,
                message: 'Deal room title is required.'
            });
        }

        if (!description) {
            return res.status(400).json({
                success: false,
                message: 'Deal room description is required.'
            });
        }

        const expectedValueAmount =
            Math.max(
                0,
                Number(
                    body.expectedValueAmount ||
                    0
                )
            );

        /*
        * Federation Deal Room commission is a
        * server-owned economic rule.
        *
        * Never accept platform commission from
        * the member-controlled request body.
        */
        const platformCommissionRate = 20;

        const platformCommissionAmount =
            expectedValueAmount > 0
                ? Math.round(
                    (
                        expectedValueAmount *
                        platformCommissionRate
                    ) / 100
                )
                : 0;

        const now = Timestamp.now();

        const payload = {
            title,
            roomType: normalizeFederationDealRoomType(body.roomType || body.type),
            description,
            partnerNeed: sanitizeText(body.partnerNeed).slice(0, 900),
            expectedValueAmount,
            currency: sanitizeText(body.currency || 'USD').toUpperCase().slice(0, 8) || 'USD',
            platformCommissionRate,
            platformCommissionAmount,

            adminStatus: 'pending_admin_review',
            dealStatus: 'proposed',
            commissionStatus: platformCommissionAmount > 0 ? 'pending' : 'not_priced',

            sourceDivision: 'federation',
            sourceFeature: 'deal_rooms',

            creatorUid: fedState.userId,
            creatorName: sanitizeText(fedState.member?.name || req.user?.name || req.user?.username || 'Federation Member'),
            creatorEmail: sanitizeText(fedState.member?.email || req.user?.email || '').toLowerCase(),
            participantUids: [fedState.userId],

            linkedPlazaOpportunityId: sanitizeText(body.linkedPlazaOpportunityId),
            academyMissionNeed: sanitizeText(body.academyMissionNeed).slice(0, 900),
            adminNotes: '',

            createdAt: now,
            updatedAt: now
        };

        const ref = await firestore.collection('federationDealRooms').add(payload);
        const freshSnap = await ref.get();

        /* PATCH: Federation Supabase deal room create sync batch 1 */
        const federationDealRoomSupabaseRecord = await syncFederationDealRoomToSupabaseRecord(
            ref.id,
            mapFederationDealRoomDoc(freshSnap),
            { source: 'api/federation/deal-rooms' }
        );
        /* END PATCH: Federation Supabase deal room create sync batch 1 */


        return res.status(201).json({
            success: true,
            room: mapFederationDealRoomDoc(freshSnap)
        });
    } catch (error) {
        console.error('federation deal rooms create error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to create Federation Deal Room.'
        });
    }
});


app.get('/api/federation/connect/opportunities', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const opportunities = await listSupabaseFederationConnectOpportunities(80);

        const strategicRank = {
            strategic: 5,
            high: 4,
            medium: 3,
            watch: 2,
            standard: 1
        };

        opportunities.sort((a, b) => {
            const rankA = strategicRank[String(a.strategicValue || '').toLowerCase()] || 0;
            const rankB = strategicRank[String(b.strategicValue || '').toLowerCase()] || 0;

            if (rankA !== rankB) return rankB - rankA;

            return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
        });

        return res.json({
            success: true,
            source: 'supabase',
            opportunities
        });
    } catch (error) {
        console.error('federation connect Supabase opportunities error:', error?.message || error);

        return res.json({
            success: true,
            source: 'supabase-error-fallback',
            opportunities: [],
            warning: 'Federation Connect opportunities could not be loaded from Supabase.'
        });
    }
});

app.get('/api/federation/connect/requests/:requestId/unlocked-lead', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const requestId = sanitizeText(req.params.requestId);
        const requesterUid = sanitizeText(req.user?.id);

        if (!requestId || !requesterUid) {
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
                message: 'Federation request not found.'
            });
        }

        const request = requestSnap.data() || {};

        if (sanitizeText(request.requesterUid) !== requesterUid) {
            return res.status(403).json({
                success: false,
                message: 'You can only unlock lead details for your own paid request.'
            });
        }

        if (
            isFederationSelfPurchaseRequest(
                request,
                requesterUid
            )
        ) {
            return res.status(409).json({
                success: false,
                message:
                    'You cannot unlock a Federation lead that you own.'
            });
        }

        if (!isFederationLeadPurchasePaid(request)) {
            return res.status(402).json({
                success: false,
                message: 'Payment must be confirmed before lead details can unlock.'
            });
        }

        const paymentLedgerId =
            sanitizeText(request.paymentLedgerId);

        if (!paymentLedgerId) {
            return res.status(402).json({
                success: false,
                message: 'A verified payment ledger is required before unlocking lead details.'
            });
        }

        let payment = null;

        try {
            payment = await paymentLedgerRepo.getPaymentRecordById(
                paymentLedgerId
            );
        } catch (error) {
            if (Number(error?.statusCode || 0) !== 404) {
                throw error;
            }
        }

        const paymentProvider =
            sanitizeText(payment?.provider).toLowerCase();

        const providerPaymentId =
            sanitizeText(payment?.providerPaymentId);

        const providerReferenceMatches =
            Boolean(providerPaymentId) &&
            (
                (
                    paymentProvider === 'stripe' &&
                    (
                        providerPaymentId === sanitizeText(request.stripePaymentIntentId) ||
                        providerPaymentId === sanitizeText(request.stripeCheckoutSessionId)
                    )
                ) ||
                (
                    paymentProvider === 'oxapay' &&
                    providerPaymentId === sanitizeText(request.oxapayTrackId)
                )
            );

        const metadata =
            payment?.metadata &&
            typeof payment.metadata === 'object'
                ? payment.metadata
                : {};

        const expectedAmount =
            Number(request.pricingAmount || 0);

        const paidAmount =
            Number(payment?.amount || 0);

        const verifiedPayment =
            sanitizeText(payment?.status).toLowerCase() === 'paid' &&
            sanitizeText(payment?.sourceDivision).toLowerCase() === 'federation' &&
            sanitizeText(payment?.sourceFeature).toLowerCase() === 'lead_purchase' &&
            sanitizeText(payment?.sourceRecordId) === requestId &&
            sanitizeText(payment?.payerUid) === requesterUid &&
            expectedAmount > 0 &&
            Math.abs(paidAmount - expectedAmount) < 0.01 &&
            sanitizeText(payment?.currency).toUpperCase() ===
                sanitizeText(request.currency || 'USD').toUpperCase() &&
            (!metadata.requestId ||
                sanitizeText(metadata.requestId) === requestId) &&
            (!metadata.ownerUid ||
                sanitizeText(metadata.ownerUid) === sanitizeText(request.ownerUid)) &&
            (!metadata.leadId ||
                sanitizeText(metadata.leadId) === sanitizeText(request.leadId)) &&
            providerReferenceMatches;

        if (!verifiedPayment) {
            return res.status(402).json({
                success: false,
                message: 'Verified Stripe or OxaPay lead purchase payment is required.'
            });
        }

        const ownerUid = sanitizeText(request.ownerUid);
        const leadId = sanitizeText(request.leadId);

        if (!ownerUid || !leadId) {
            return res.status(400).json({
                success: false,
                message: 'This request is not connected to a specific Academy lead.'
            });
        }

        const lead =
            await academyFirestoreRepo
                .getLeadMissionLeadById(
                    ownerUid,
                    leadId
                );

        if (!lead) {
            return res.status(404).json({
                success: false,
                message:
                    'The purchased lead no longer exists.'
            });
        }

        if (lead.federationReady !== true) {
            return res.status(403).json({
                success: false,
                message:
                    'This lead is no longer Federation-ready.'
            });
        }

        const grant =
            await ensureFederationLeadAccessGrant({
                requestId,
                requesterUid,
                request,
                lead,

                paymentRecordId:
                    sanitizeText(
                        request.paymentLedgerId ||
                        request.stripeCheckoutSessionId ||
                        ''
                    )
            });

        const unlockedLead = mapUnlockedFederationLeadDetails(lead, {
            requestId,
            ownerUid,
            leadId,
            pricingAmount: request.pricingAmount,
            operatorPayoutAmount: request.operatorPayoutAmount,
            platformCommissionAmount: request.platformCommissionAmount,
            currency: request.currency,

            /*
             * Surface the original access timestamp,
             * not the time of this read request.
             */
            unlockedAt:
                grant?.unlockedAt ||
                request.leadUnlockedAt
        });

        return res.json({
            success: true,
            grant,
            lead: unlockedLead
        });
    } catch (error) {
        console.error('federation unlocked lead details error:', error);

        return res.status(500).json({
            success: false,
            message: 'Failed to unlock Federation lead details.'
        });
    }
});

app.post('/api/federation/connect/requests/:requestId/payment-provider', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const requestId = sanitizeText(req.params.requestId);
        const requesterUid = sanitizeText(req.user?.id);
        const provider = normalizeFederationPaymentProvider(req.body?.provider);

        if (!requestId || !requesterUid) {
            return res.status(400).json({
                success: false,
                message: 'Missing Federation request id.'
            });
        }

        if (!provider) {
            return res.status(400).json({
                success: false,
                message: 'Choose Stripe or OxaPay.'
            });
        }

        const requestRef = firestore.collection('federationConnectionRequests').doc(requestId);
        const requestSnap = await requestRef.get();

        if (!requestSnap.exists) {
            return res.status(404).json({
                success: false,
                message: 'Federation request not found.'
            });
        }

        const request = requestSnap.data() || {};

        if (sanitizeText(request.requesterUid) !== requesterUid) {
            return res.status(403).json({
                success: false,
                message: 'You can only choose a payment provider for your own request.'
            });
        }

        if (
            isFederationSelfPurchaseRequest(
                request,
                requesterUid
            )
        ) {
            return res.status(409).json({
                success: false,
                message:
                    'You cannot purchase your own Federation lead.'
            });
        }

        if (isFederationLeadPurchasePaid(request)) {
            return res.status(400).json({
                success: false,
                message: 'This request is already paid.'
            });
        }

        const pricingAmount = Math.max(0, Number(request.pricingAmount || request.dealPackage?.pricingAmount || 0));
        const currency = sanitizeText(request.currency || request.dealPackage?.currency || 'USD').toUpperCase() || 'USD';

        if (!pricingAmount) {
            return res.status(400).json({
                success: false,
                message: 'This Federation lead has no access price yet.'
            });
        }

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            id: sanitizeText(request.paymentLedgerId),
            sourceDivision: 'federation',
            sourceFeature: 'lead_purchase',
            sourceRecordId: requestId,

            payerUid: requesterUid,
            payerEmail: sanitizeText(request.requesterEmail || req.user?.email).toLowerCase(),
            payerName: sanitizeText(request.requesterName || req.user?.name || 'Federation Member'),

            provider,
            providerOptions: ['stripe', 'oxapay'],
            status: 'draft',
            paymentMethod: getFederationPaymentMethodLabel(provider),

            amount: pricingAmount,
            currency,

            platformCommissionAmount: Math.max(0, Number(request.platformCommissionAmount || 0)),
            operatorPayoutAmount: Math.max(0, Number(request.operatorPayoutAmount || 0)),

            metadata: {
                ownerUid: sanitizeText(request.ownerUid),
                leadId: sanitizeText(request.leadId),
                requestId,
                opportunityTitle: sanitizeText(request.opportunityTitle || 'Federation lead purchase'),
                listingAvailability: 'lifetime',
                unlimitedPurchases: true
            }
        });

        await requestRef.set({
            paymentLedgerId: payment.id,
            paymentLedgerStatus: payment.status,
            selectedPaymentProvider: provider,
            paymentProviderLabel: getFederationPaymentProviderLabel(provider),
            paymentProviderOptions: ['stripe', 'oxapay'],
            paymentMethod: getFederationPaymentMethodLabel(provider),
            sourcePaymentMode: 'lead_purchase',
            listingAvailability: 'lifetime',
            unlimitedPurchases: true,
            paymentProviderSelectedAt: Timestamp.now(),
            updatedAt: Timestamp.now()
        }, { merge: true });

        /* PATCH: Federation Supabase payment-provider sync batch 1 */
        const federationPaymentProviderSyncSnap = await requestRef.get().catch(() => null);
        await syncFederationConnectionRequestToSupabaseRecord(
            requestId,
            {
                ...request,
                ...((federationPaymentProviderSyncSnap && federationPaymentProviderSyncSnap.exists)
                    ? (federationPaymentProviderSyncSnap.data() || {})
                    : {}),
                id: requestId
            },
            { source: 'api/federation/connect/requests/payment-provider' }
        );
        /* END PATCH: Federation Supabase payment-provider sync batch 1 */


        return res.json({
            success: true,
            provider,
            providerLabel: getFederationPaymentProviderLabel(provider),
            payment,
            checkoutReady: false,
            nextProviderPatch:
                provider === 'stripe'
                    ? 'Stripe Checkout will be connected to this ledger next.'
                    : 'OxaPay crypto invoice checkout will be connected to this ledger next.'
        });
    } catch (error) {
        console.error('federation payment provider selection error:', error);

        return res.status(500).json({
            success: false,
            message: error?.message || 'Failed to select payment provider.'
        });
    }
});

app.post('/api/federation/connect/requests/:requestId/oxapay-invoice', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const requestId = sanitizeText(req.params.requestId);
        const requesterUid = sanitizeText(req.user?.id);

        if (!requestId || !requesterUid) {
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

        if (sanitizeText(request.requesterUid) !== requesterUid) {
            return res.status(403).json({
                success: false,
                message: 'You can only pay for your own Federation request.'
            });
        }

        if (
            isFederationSelfPurchaseRequest(
                request,
                requesterUid
            )
        ) {
            return res.status(409).json({
                success: false,
                message:
                    'You cannot purchase your own Federation lead.'
            });
        }

        if (isFederationPaidStatus(request.status) || sanitizeText(request.paymentStatus).toLowerCase() === 'paid') {
            return res.status(400).json({
                success: false,
                message: 'This Federation request is already paid.'
            });
        }

        const selectedProvider = normalizeFederationPaymentProvider(request.selectedPaymentProvider);

        if (selectedProvider && selectedProvider !== 'oxapay') {
            return res.status(400).json({
                success: false,
                message: 'This request is currently set to Stripe. Choose OxaPay before opening a crypto invoice.'
            });
        }

        const pricingAmount = Math.max(0, Number(request.pricingAmount || request.dealPackage?.pricingAmount || 0));
        const currency = sanitizeText(request.currency || request.dealPackage?.currency || 'USD').toUpperCase() || 'USD';

        if (!pricingAmount) {
            return res.status(400).json({
                success: false,
                message: 'This Federation lead has no access price yet.'
            });
        }

        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            id: sanitizeText(request.paymentLedgerId),
            sourceDivision: 'federation',
            sourceFeature: 'lead_purchase',
            sourceRecordId: requestId,

            payerUid: requesterUid,
            payerEmail: sanitizeText(request.requesterEmail || req.user?.email).toLowerCase(),
            payerName: sanitizeText(request.requesterName || req.user?.name || 'Federation Member'),

            provider: 'oxapay',
            providerOptions: ['stripe', 'oxapay'],
            status: 'checkout_started',
            paymentMethod: 'crypto',

            amount: pricingAmount,
            currency,

            platformCommissionAmount: Math.max(0, Number(request.platformCommissionAmount || 0)),
            operatorPayoutAmount: Math.max(0, Number(request.operatorPayoutAmount || 0)),

            metadata: {
                ownerUid: sanitizeText(request.ownerUid),
                leadId: sanitizeText(request.leadId),
                requestId,
                opportunityTitle: sanitizeText(request.opportunityTitle || 'Federation lead purchase'),
                listingAvailability: 'lifetime',
                unlimitedPurchases: true
            }
        });

        const baseUrl = resolvePublicBaseUrl(req);
        const orderId = buildFederationLeadPurchaseOrderId(requestId);
        const requesterEmail = sanitizeText(request.requesterEmail || req.user?.email).toLowerCase();
        const title = sanitizeText(request.opportunityTitle || 'Federation lead purchase').slice(0, 120);

        const invoicePayload = {
            amount: Number(pricingAmount.toFixed(2)),
            currency,
            lifetime: Math.max(15, Math.min(2880, Number(process.env.OXAPAY_INVOICE_LIFETIME_MINUTES || 60))),
            fee_paid_by_payer: Number(process.env.OXAPAY_FEE_PAID_BY_PAYER || 1),
            mixed_payment: true,
            callback_url: `${baseUrl}/api/oxapay/webhook`,
            return_url: `${baseUrl}/federation/requests?checkout=oxapay-success&request=${encodeURIComponent(requestId)}`,
            email: requesterEmail || undefined,
            order_id: orderId,
            thanks_message: 'Payment received. Return to Federation to unlock your purchased lead.',
            description: `YH Federation Lead Access: ${title}`,
            sandbox: isOxaPaySandboxEnabled()
        };

        const invoiceResult = await callOxaPayInvoiceApi(invoicePayload);
        const invoice = invoiceResult.data || {};

        const trackId = sanitizeText(invoice.track_id);
        const paymentUrl = sanitizeText(invoice.payment_url);

        if (!trackId || !paymentUrl) {
            return res.status(502).json({
                success: false,
                message: 'OxaPay did not return a valid invoice link.'
            });
        }

        await paymentLedgerRepo.upsertPaymentRecord({
            id: payment.id,
            sourceDivision: 'federation',
            sourceFeature: 'lead_purchase',
            sourceRecordId: requestId,

            payerUid: requesterUid,
            payerEmail: requesterEmail,
            payerName: sanitizeText(request.requesterName || req.user?.name || 'Federation Member'),

            provider: 'oxapay',
            providerOptions: ['stripe', 'oxapay'],
            providerPaymentId: trackId,
            providerCheckoutUrl: paymentUrl,
            providerStatus: 'invoice_created',

            amount: pricingAmount,
            currency,

            status: 'checkout_started',
            paymentMethod: 'crypto',

            platformCommissionAmount: Math.max(0, Number(request.platformCommissionAmount || 0)),
            operatorPayoutAmount: Math.max(0, Number(request.operatorPayoutAmount || 0)),

            metadata: {
                requestId,
                ownerUid: sanitizeText(request.ownerUid),
                leadId: sanitizeText(request.leadId),
                oxapayTrackId: trackId,
                oxapayOrderId: orderId,
                oxapayInvoicePayload: invoicePayload,
                listingAvailability: 'lifetime',
                unlimitedPurchases: true
            }
        });

        await requestRef.set({
            paymentLedgerId: sanitizeText(payment.id),
            paymentLedgerStatus: 'checkout_started',
            selectedPaymentProvider: 'oxapay',
            paymentProviderLabel: 'OxaPay',
            paymentProviderOptions: ['stripe', 'oxapay'],
            paymentMethod: 'crypto',
            sourcePaymentMode: 'lead_purchase',
            paymentStatus: 'checkout_started',
            oxapayTrackId: trackId,
            oxapayOrderId: orderId,
            oxapayInvoiceUrl: paymentUrl,
            oxapayInvoiceExpiredAt: invoice.expired_at || null,
            oxapayInvoiceCreatedAt: invoice.date || null,
            checkoutStartedAt: Timestamp.now(),
            updatedAt: Timestamp.now()
        }, { merge: true });

        /* PATCH: Federation Supabase oxapay sync batch 1 */
        const federationOxaPaySyncSnap = await requestRef.get().catch(() => null);
        await syncFederationConnectionRequestToSupabaseRecord(
            requestId,
            {
                ...request,
                ...((federationOxaPaySyncSnap && federationOxaPaySyncSnap.exists)
                    ? (federationOxaPaySyncSnap.data() || {})
                    : {}),
                id: requestId
            },
            { source: 'api/federation/connect/requests/oxapay-invoice' }
        );
        /* END PATCH: Federation Supabase oxapay sync batch 1 */


        return res.json({
            success: true,
            provider: 'oxapay',
            providerLabel: 'OxaPay',
            paymentLedgerId: payment.id,
            oxapayTrackId: trackId,
            url: paymentUrl
        });
    } catch (error) {
        console.error('federation lead purchase oxapay invoice error:', error);

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Failed to start OxaPay crypto invoice for Federation lead purchase.'
        });
    }
});

app.post('/api/federation/connect/requests/:requestId/checkout-session', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const requestId = sanitizeText(req.params.requestId);
        const requesterUid = sanitizeText(req.user?.id);

        if (!requestId || !requesterUid) {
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

        if (sanitizeText(request.requesterUid) !== requesterUid) {
            return res.status(403).json({
                success: false,
                message: 'You can only pay for your own Federation request.'
            });
        }

        if (
            isFederationSelfPurchaseRequest(
                request,
                requesterUid
            )
        ) {
            return res.status(409).json({
                success: false,
                message:
                    'You cannot purchase your own Federation lead.'
            });
        }

        if (isFederationPaidStatus(request.status) || sanitizeText(request.paymentStatus).toLowerCase() === 'paid') {
            return res.status(400).json({
                success: false,
                message: 'This Federation request is already paid.'
            });
        }

        const selectedProvider = normalizeFederationPaymentProvider(request.selectedPaymentProvider);

        if (selectedProvider && selectedProvider !== 'stripe') {
            return res.status(400).json({
                success: false,
                message: 'This request is currently set to OxaPay. Choose Stripe before opening Stripe Checkout.'
            });
        }

        const pricingAmount = Math.max(0, Number(request.pricingAmount || request.dealPackage?.pricingAmount || 0));
        const currency = sanitizeText(request.currency || request.dealPackage?.currency || 'USD').toUpperCase() || 'USD';
        const unitAmount = toStripeMinorUnit(pricingAmount, currency);

        if (!pricingAmount || !unitAmount) {
            return res.status(400).json({
                success: false,
                message: 'This Federation lead has no access price yet.'
            });
        }

        const returnOrigin = resolveStripeCheckoutOrigin(process.env, req);
        const payment = await paymentLedgerRepo.upsertPaymentRecord({
            id: sanitizeText(request.paymentLedgerId),
            sourceDivision: 'federation',
            sourceFeature: 'lead_purchase',
            sourceRecordId: requestId,

            payerUid: requesterUid,
            payerEmail: sanitizeText(request.requesterEmail || req.user?.email).toLowerCase(),
            payerName: sanitizeText(request.requesterName || req.user?.name || 'Federation Member'),

            provider: 'stripe',
            providerOptions: ['stripe', 'oxapay'],
            status: 'checkout_started',
            paymentMethod: 'card_bank_wallet',

            amount: pricingAmount,
            currency,

            platformCommissionAmount: Math.max(0, Number(request.platformCommissionAmount || 0)),
            operatorPayoutAmount: Math.max(0, Number(request.operatorPayoutAmount || 0)),

            metadata: {
                ownerUid: sanitizeText(request.ownerUid),
                leadId: sanitizeText(request.leadId),
                requestId,
                opportunityTitle: sanitizeText(request.opportunityTitle || 'Federation lead purchase'),
                listingAvailability: 'lifetime',
                unlimitedPurchases: true
            }
        });

        const stripe = getStripeClient();
        const title = sanitizeText(request.opportunityTitle || 'Federation lead purchase').slice(0, 120);
        const requesterEmail = sanitizeText(request.requesterEmail || req.user?.email).toLowerCase();

        const session = await stripe.checkout.sessions.create({
            mode: 'payment',
            client_reference_id: requestId,
            customer_email: requesterEmail || undefined,
            line_items: [
                {
                    price_data: {
                        currency: currency.toLowerCase(),
                        product_data: {
                            name: 'YH Federation Lead Access',
                            description: title
                        },
                        unit_amount: unitAmount
                    },
                    quantity: 1
                }
            ],
            success_url: buildStripeCheckoutReturnUrl(returnOrigin, '/federation/requests', {
                checkout: 'success', request: requestId, session_id: '{CHECKOUT_SESSION_ID}'
            }),
            cancel_url: buildStripeCheckoutReturnUrl(returnOrigin, '/federation/requests', {
                checkout: 'cancelled', request: requestId
            }),
            metadata: {
                kind: 'federation_lead_purchase',
                requestId,
                requesterUid,
                ownerUid: sanitizeText(request.ownerUid),
                leadId: sanitizeText(request.leadId),
                paymentLedgerId: sanitizeText(payment.id),
                sourceDivision: 'federation',
                sourceFeature: 'lead_purchase',
                listingAvailability: 'lifetime',
                unlimitedPurchases: 'true'
            },
            payment_intent_data: {
                metadata: {
                    kind: 'federation_lead_purchase',
                    requestId,
                    requesterUid,
                    ownerUid: sanitizeText(request.ownerUid),
                    leadId: sanitizeText(request.leadId),
                    paymentLedgerId: sanitizeText(payment.id)
                }
            }
        });

        await paymentLedgerRepo.upsertPaymentRecord({
            id: payment.id,
            sourceDivision: 'federation',
            sourceFeature: 'lead_purchase',
            sourceRecordId: requestId,

            payerUid: requesterUid,
            payerEmail: requesterEmail,
            payerName: sanitizeText(request.requesterName || req.user?.name || 'Federation Member'),

            provider: 'stripe',
            providerOptions: ['stripe', 'oxapay'],
            providerPaymentId: sanitizeText(session.id),
            providerCheckoutUrl: sanitizeText(session.url),
            providerStatus: 'checkout_started',

            amount: pricingAmount,
            currency,

            status: 'checkout_started',
            paymentMethod: 'card_bank_wallet',

            platformCommissionAmount: Math.max(0, Number(request.platformCommissionAmount || 0)),
            operatorPayoutAmount: Math.max(0, Number(request.operatorPayoutAmount || 0)),

            metadata: {
                requestId,
                ownerUid: sanitizeText(request.ownerUid),
                leadId: sanitizeText(request.leadId),
                stripeCheckoutSessionId: sanitizeText(session.id),
                listingAvailability: 'lifetime',
                unlimitedPurchases: true
            }
        });

        await requestRef.set({
            paymentLedgerId: sanitizeText(payment.id),
            paymentLedgerStatus: 'checkout_started',
            selectedPaymentProvider: 'stripe',
            paymentProviderLabel: 'Stripe',
            paymentProviderOptions: ['stripe', 'oxapay'],
            paymentMethod: 'card_bank_wallet',
            sourcePaymentMode: 'lead_purchase',
            paymentStatus: 'checkout_started',
            stripeCheckoutSessionId: sanitizeText(session.id),
            stripeCheckoutSessionUrl: sanitizeText(session.url),
            checkoutStartedAt: Timestamp.now(),
            updatedAt: Timestamp.now()
        }, { merge: true });

        /* PATCH: Federation Supabase stripe checkout sync batch 1 */
        const federationStripeCheckoutSyncSnap = await requestRef.get().catch(() => null);
        await syncFederationConnectionRequestToSupabaseRecord(
            requestId,
            {
                ...request,
                ...((federationStripeCheckoutSyncSnap && federationStripeCheckoutSyncSnap.exists)
                    ? (federationStripeCheckoutSyncSnap.data() || {})
                    : {}),
                id: requestId
            },
            { source: 'api/federation/connect/requests/checkout-session' }
        );
        /* END PATCH: Federation Supabase stripe checkout sync batch 1 */


        return res.json({
            success: true,
            provider: 'stripe',
            providerLabel: 'Stripe',
            paymentLedgerId: payment.id,
            checkoutSessionId: session.id,
            url: session.url
        });
    } catch (error) {
        console.error('federation lead purchase stripe checkout session error:', error);
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Failed to start Stripe checkout for Federation lead purchase.'
        });
    }
});

app.post('/api/federation/connect/requests', requireApiUser, requireFederationApiAccess, async (req, res) => {
    try {
        const requesterUid = sanitizeText(req.user?.id);
        const requesterEmail = sanitizeText(req.user?.email).toLowerCase();
        const requesterName = sanitizeText(req.user?.name || req.user?.username || 'Federation Member');

        const body = req.body || {};
        const ownerUid = sanitizeText(body.ownerUid);
        const leadId = sanitizeText(body.leadId);
        const hasSelectedLead = Boolean(ownerUid && leadId);

        if (
            hasSelectedLead &&
            isFederationSelfPurchase(
                requesterUid,
                ownerUid
            )
        ) {
            return res.status(409).json({
                success: false,
                message:
                    'You cannot purchase your own Federation lead.'
            });
        }

        const requestedContact = {
            companyName: sanitizeText(body.companyName).slice(0, 180),
            companyWebsite: sanitizeText(body.companyWebsite).slice(0, 500),
            contactName: sanitizeText(body.contactName).slice(0, 180),
            contactRole: sanitizeText(body.contactRole).slice(0, 180),
            contactType: sanitizeText(body.contactType).slice(0, 120),
            city: sanitizeText(body.city).slice(0, 120),
            country: sanitizeText(body.country).slice(0, 120),
            sourceMethod: sanitizeText(body.sourceMethod).slice(0, 120),
            channel: sanitizeText(body.channel).slice(0, 120),
            pipelineStage: sanitizeText(body.pipelineStage).slice(0, 120),
            priority: sanitizeText(body.priority).slice(0, 80),
            requestedTier: sanitizeText(body.requestedTier).slice(0, 40)
        };

        if (!requestedContact.contactRole || !requestedContact.contactType || !requestedContact.country) {
            return res.status(400).json({
                success: false,
                message: 'Please add the contact role, contact type, and country.'
            });
        }

        const requestReason = sanitizeText(body.requestReason).slice(0, 1200);

        if (!requestReason || requestReason.length < 12) {
            return res.status(400).json({
                success: false,
                message: 'Please explain why you need this contact.'
            });
        }

        let leadPath = '';

        let opportunity = {
            id: '',
            leadId: '',
            ownerUid: '',
            title: `Looking for ${requestedContact.contactRole} in ${requestedContact.city ? `${requestedContact.city}, ` : ''}${requestedContact.country}`,
            category:
                requestedContact.contactType ||
                'Strategic Network',
            contactRole:
                requestedContact.contactRole,
            city:
                requestedContact.city,
            country:
                requestedContact.country,
            strategicValue:
                'requested',
            tier:
                requestedContact.requestedTier ||
                '',
            sourceDivision:
                'federation',
            pipelineStage:
                requestedContact.pipelineStage ||
                '',
            sourceMethod:
                requestedContact.sourceMethod ||
                '',
            contactType:
                requestedContact.contactType,
            companyLabel:
                requestedContact.companyName ||
                'Requested organization',
            hasEmail: false,
            hasPhone: false,
            hasDirectContact: false,
            summary:
                requestReason,
            createdAt: null,
            updatedAt: null
        };

        if (hasSelectedLead) {
            const lead =
                await academyFirestoreRepo
                    .getLeadMissionLeadById(
                        ownerUid,
                        leadId
                    );

            if (!lead) {
                return res.status(404).json({
                    success: false,
                    message:
                        'This Federation Connect opportunity is no longer available.'
                });
            }

            if (lead.federationReady !== true) {
                return res.status(403).json({
                    success: false,
                    message:
                        'This lead has not been approved for Federation Connect.'
                });
            }

            const saleEnabled =
                lead.saleEnabled === true;

            const saleStatus =
                sanitizeText(
                    lead.saleStatus ||
                    lead.federationListingStatus ||
                    ''
                ).toLowerCase();

            const saleReviewStatus =
                sanitizeText(
                    lead.saleReviewStatus ||
                    ''
                ).toLowerCase();

            if (
                !saleEnabled ||
                !['listed', 'approved'].includes(
                    saleStatus
                ) ||
                !['approved', 'listed'].includes(
                    saleReviewStatus
                )
            ) {
                return res.status(409).json({
                    success: false,
                    message:
                        'This Federation Connect opportunity is not currently available for purchase.'
                });
            }

            leadPath =
                `users/${ownerUid}` +
                `/academyLeadMissions/${leadId}`;

            opportunity =
                mapFederationConnectOpportunityCoreRow({
                    user_id:
                        ownerUid,

                    source_document_id:
                        leadId,

                    data:
                        lead,

                    created_at_source:
                        sanitizeText(
                            lead.createdAt
                        ),

                    updated_at_source:
                        sanitizeText(
                            lead.updatedAt
                        )
                });
        }

        const now = Timestamp.now();

        const selectedLeadHasListedPrice =
            hasSelectedLead &&
            Math.max(0, Number(opportunity.buyerPriceAmount || 0)) > 0;

        const selectedLeadPricingPatch = selectedLeadHasListedPrice
            ? {
                pricingAmount: Math.max(0, Number(opportunity.buyerPriceAmount || 0)),
                currency: sanitizeText(opportunity.currency || 'USD').toUpperCase() || 'USD',
                platformCommissionRate: Math.max(0, Math.min(100, Number(opportunity.universeCommissionRate || 0))),
                platformCommissionAmount: Math.max(0, Number(opportunity.universeCommissionAmount || 0)),
                operatorPayoutAmount: Math.max(0, Number(opportunity.sellerPriceAmount || 0)),
                paymentStatus: 'not_started',
                paymentProviderOptions: ['stripe', 'oxapay'],
                sourcePaymentMode: 'lead_purchase'
            }
            : {};

        const requestPayload = {
            requesterUid,
            requesterEmail,
            requesterName,

            ownerUid: hasSelectedLead ? ownerUid : '',
            leadId: hasSelectedLead ? leadId : '',
            leadPath:
                hasSelectedLead
                    ? leadPath
                    : '',
            requestMode: hasSelectedLead ? 'selected_lead' : 'match_request',
            requestedContact,

            sourceDivision: 'federation',
            sourceFeature: 'connect',

            opportunityId: opportunity.id,
            opportunityTitle: opportunity.title,
            opportunitySnapshot: opportunity,

            ...selectedLeadPricingPatch,

            requestReason,
            intendedUse: sanitizeText(body.intendedUse).slice(0, 1200),
            budgetRange: normalizeFederationConnectBudgetRange(body.budgetRange),
            urgency: normalizeFederationConnectUrgency(body.urgency),
            preferredIntroType: normalizeFederationConnectIntroType(body.preferredIntroType),
            notes: sanitizeText(body.notes).slice(0, 1200),

            status: selectedLeadHasListedPrice ? 'pricing_sent' : 'pending_admin_match',
            adminStatus: selectedLeadHasListedPrice ? 'listed_payment_ready' : 'pending_review',
            payoutStatus: 'not_started',
            commissionStatus: 'not_started',

            createdAt: now,
            updatedAt: now
        };

        const ref = firestore.collection('federationConnectionRequests').doc();
        let supabaseWriteOk = false;
        let firebaseWriteOk = false;

        try {
            await yhuSupabaseMirrorRepo.mirrorFederationRequest(ref.id, requestPayload, {
                source: 'api/federation/connect/requests',
                requesterUid
            });
            supabaseWriteOk = true;
        } catch (mirrorError) {
            console.error('YHU Supabase federation request mirror error:', mirrorError?.message || mirrorError);
        }

        try {
            await ref.set(requestPayload);
            firebaseWriteOk = true;
        } catch (firebaseWriteError) {
            console.error('Firebase federation request backup write error:', firebaseWriteError?.message || firebaseWriteError);

            if (!yhuSupabaseMirrorRepo.isFirebaseQuotaError(firebaseWriteError)) {
                throw firebaseWriteError;
            }
        }

        /* PATCH: Federation Supabase connect request create sync batch 1 */
        const federationConnectionRequestRecord = await syncFederationConnectionRequestToSupabaseRecord(
            ref.id,
            requestPayload,
            { source: 'api/federation/connect/requests' }
        );
        const federationRecordsWriteOk = Boolean(federationConnectionRequestRecord);
        /* END PATCH: Federation Supabase connect request create sync batch 1 */

        if (!supabaseWriteOk && !firebaseWriteOk) {
            throw new Error('Federation request could not be saved to Supabase or Firebase.');
        }

        return res.status(201).json({
            success: true,
            storage: {
                supabase: supabaseWriteOk,
                firebase: firebaseWriteOk,
                federationRecords: federationRecordsWriteOk
            },
            request: {
                id: ref.id,
                ...requestPayload,
                createdAt: mapFederationConnectTimestamp(requestPayload.createdAt),
                updatedAt: mapFederationConnectTimestamp(requestPayload.updatedAt)
            }
        });
    } catch (error) {
        console.error('federation connect request create error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to submit Federation Connect request.'
        });
    }
});

app.get('/api/federation/application-status', requireApiUser, async (req, res) => {
    try {
        const userId = sanitizeText(req.user?.id);

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        if (isLocalSuperdevIdentity({ ...(req.user || {}), id: userId, firebaseUid: userId })) {
            const application = buildLocalSuperdevApplicationSnapshot({
                division: 'federation',
                userId,
                identity: req.user
            });

            return res.json({
                success: true,
                hasApplication: true,
                canEnterFederation: true,
                applicationStatus: 'approved',
                application,
                divisionOverride: buildLocalSuperdevDivisionOverride('federation'),
                member: buildLocalSuperdevMemberSnapshot({
                    division: 'federation',
                    userId,
                    identity: req.user
                })
            });
        }

        const userRow =
            await yhuUsersSupabaseRepo
                .getByUid(
                    userId
                );

        const user =
            userRow
                ? getServerSupabaseAuthUser(
                    userRow
                )
                : {};

        const application =
            user.federationApplication && typeof user.federationApplication === 'object'
                ? user.federationApplication
                : null;

        const status = sanitizeText(
            user.federationApplicationStatus ||
            user.federationMembershipStatus ||
            application?.status ||
            ''
        );

        const approved =
            user.hasFederationAccess === true ||
            status.toLowerCase() === 'approved';

        const divisionOverride = getUserDivisionOverride(user, 'federation');

        return res.json({
            success: true,
            hasApplication: Boolean(application),
            canEnterFederation: approved,
            applicationStatus: status,
            application,
            divisionOverride,
            member: approved
                ? {
                    id: userId,
                    name: sanitizeText(user.fullName || user.name || user.displayName || req.user?.name || 'Federation Member'),
                    email: sanitizeText(user.email || req.user?.email || ''),
                    divisions: ['Federation'],
                    status: 'Active'
                }
                : null
        });
    } catch (error) {
        console.error('federation application status error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load Federation application status.'
        });
    }
});

app.post('/api/federation/application', requireApiUser, async (req, res) => {
    try {
        const userId = sanitizeText(req.user?.id);

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const body = req.body || {};
        const nowIso = new Date().toISOString();

        const profileMap = buildFederationProfileMap(body, {
            role: body.role || body.profession
        });

        const fullName = sanitizeText(body.fullName || body.name || req.user?.name || 'Federation Applicant').slice(0, 160);
        const email = sanitizeText(req.user?.email || '').toLowerCase().slice(0, 180);
        const role = sanitizeText(profileMap.role || body.role || body.profession).slice(0, 180);
        const country = sanitizeText(body.country).slice(0, 120);
        const city = sanitizeText(body.city).slice(0, 120);
        const primaryCategory = sanitizeText(profileMap.primaryCategory || body.primaryCategory || body.category).slice(0, 180);

        if (!fullName || !email || !role || !country || !city || !primaryCategory) {
            return res.status(400).json({
                success: false,
                message: 'Please complete all required Federation application fields.'
            });
        }

        const userRow =
            await yhuUsersSupabaseRepo
                .getByUid(
                    userId
                );

        if (!userRow) {
            throw new Error(
                'Canonical Federation user record is unavailable.'
            );
        }

        const user =
            getServerSupabaseAuthUser(
                userRow
            );

        const existingApplication =
            user.federationApplication && typeof user.federationApplication === 'object'
                ? user.federationApplication
                : null;

        const existingStatus = sanitizeText(
            user.federationApplicationStatus ||
            existingApplication?.status ||
            ''
        ).toLowerCase();

        if (
            existingApplication &&
            existingStatus &&
            existingStatus !== 'rejected' &&
            existingStatus !== 'declined' &&
            existingStatus !== 'denied'
        ) {
            return res.json({
                success: true,
                alreadySubmitted: true,
                application: existingApplication,
                applicationStatus: existingApplication.status || user.federationApplicationStatus || 'Under Review'
            });
        }

        const applicationTrack = resolveServerDivisionApplicationTrack({
            incomingTrack: body.applicationTrack,
            membershipType: body.membershipType,
            user
        });

        const federationGate = await buildServerDivisionGatePayloadForUser({
            userId,
            division: 'federation',
            track: applicationTrack
        });

        if (rejectIfAcademyProgressionLocked(res, federationGate.academyUnlockRequirement)) {
            return;
        }

        const academySignalSnapshot = federationGate.academySignalSnapshot;
        const academyUnlockRequirement = federationGate.academyUnlockRequirement;

        const applicationId =
            `FED-APP-${Date.now()}-${crypto.randomBytes(12).toString('hex')}`;

        const application = {
            ...body,
            id: applicationId,
            applicationType: 'federation-access',
            division: 'Federation',
            divisions: ['Federation'],
            recommendedDivision: 'Federation',
            reviewLane: 'Federation Access',
            source: sanitizeText(body.source || 'Dashboard Federation Application'),
            status: 'Under Review',

            applicationTrack,
            directStrategicApplicant: applicationTrack === 'direct_strategic',
            academySignalSnapshot,
            academyUnlockRequirement,
            directStrategicProof:
                body.directStrategicProof && typeof body.directStrategicProof === 'object'
                    ? {
                        authorityProof: sanitizeText(body.directStrategicProof.authorityProof).slice(0, 2500),
                        proofLinks: sanitizeText(body.directStrategicProof.proofLinks).slice(0, 1800),
                        networkSize: sanitizeText(body.directStrategicProof.networkSize).slice(0, 900),
                        capitalAccess: sanitizeText(body.directStrategicProof.capitalAccess).slice(0, 900),
                        riskNote: sanitizeText(body.directStrategicProof.riskNote).slice(0, 1200)
                    }
                    : {},

            name: fullName,
            fullName,
            username: sanitizeText(body.username || user.username || req.user?.username || ''),
            email,
            telegram: sanitizeText(body.telegram).slice(0, 120),
            role,
            profession: role,
            country,
            city,
            region: sanitizeText(body.region || [city, country].filter(Boolean).join(', ')),
            company: sanitizeText(body.company).slice(0, 180),
            profileLink: sanitizeText(body.profileLink).slice(0, 500),
            primaryCategory,

            roles: profileMap.roles,
            level: profileMap.level,

            audienceSize: profileMap.audienceSize,
            activePlatforms: profileMap.activePlatforms,
            capitalRange: profileMap.capitalRange,
            teamSize: profileMap.teamSize,
            skillLevel: profileMap.skillLevel,

            lookingFor: profileMap.lookingFor,
            canOffer: profileMap.canOffer,
            wantsAccessTo: profileMap.wantsAccessTo,
            openTo: profileMap.openTo,

            opportunityInsight: profileMap.opportunityInsight,
            tenKPlan: profileMap.tenKPlan,
            openToFeature: profileMap.openToFeature,

            federationProfileMap: profileMap,
            federationTags: profileMap.tags,
            federationScore: profileMap.score,
            federationTier: profileMap.tier,

            goal: sanitizeText(body.goal || body.wantedContactReason || 'Apply for Federation access.').slice(0, 1200),
            background: sanitizeText(body.background || [role, body.company, primaryCategory, city, country].filter(Boolean).join(' • ')).slice(0, 1200),
            networkValue: sanitizeText(body.networkValue || body.valueBring).slice(0, 2500),
            valueBring: sanitizeText(body.valueBring).slice(0, 2500),
            accessContribution: sanitizeText(body.accessContribution).slice(0, 2500),
            regionsOfAccess: sanitizeText(body.regionsOfAccess).slice(0, 1200),

            lookingForContact: sanitizeText(body.lookingForContact).slice(0, 80),
            wantedContactTypes: Array.isArray(body.wantedContactTypes) ? body.wantedContactTypes : [],
            wantedContactTypesRaw: sanitizeText(body.wantedContactTypesRaw).slice(0, 1200),
            wantedContactRegion: sanitizeText(body.wantedContactRegion).slice(0, 1200),
            wantedContactReason: sanitizeText(body.wantedContactReason).slice(0, 2500),
            contactUrgency: sanitizeText(body.contactUrgency).slice(0, 80),

            canProvideContacts: sanitizeText(body.canProvideContacts).slice(0, 80),
            contactTypesCanProvide: Array.isArray(body.contactTypesCanProvide) ? body.contactTypesCanProvide : [],
            contactTypesCanProvideRaw: sanitizeText(body.contactTypesCanProvideRaw).slice(0, 1200),
            supplyRegions: sanitizeText(body.supplyRegions).slice(0, 1200),
            openToAdminMatching: sanitizeText(body.openToAdminMatching).slice(0, 120),

            aiScore: profileMap.score,
            createdAt: existingApplication?.createdAt || nowIso,
            updatedAt: nowIso,
            submittedAt: nowIso,
            reviewedAt: '',
            reviewedBy: '',
            notes: Array.isArray(body.notes)
                ? body.notes
                : ['Submitted through Dashboard Federation gate.']
        };

await yhuUsersSupabaseRepo
    .patchByUid(
        userId,
        {
            federationApplication:
                application,

            federationProfileMap:
                profileMap,

            federationTags:
                profileMap.tags,

            federationScore:
                profileMap.score,

            federationTier:
                profileMap.tier,

            federationApplicationStatus:
                'Under Review',

            federationMembershipStatus:
                'under review',

            hasFederationAccess:
                false,

            updatedAt:
                nowIso
        },
        {
            source:
                'server:federation-application',

            publicMetaPatch: {
                hasFederationAccess:
                    false
            }
        }
    );

        return res.status(201).json({
            success: true,
            application,
            applicationStatus: 'Under Review'
        });
    } catch (error) {
        console.error('submit federation application error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to submit Federation application.'
        });
    }
});

function mapSystemNotificationTimestamp(value) {
    if (!value) return '';
    if (typeof value.toDate === 'function') return value.toDate().toISOString();
    if (value instanceof Date) return value.toISOString();
    return sanitizeText(value);
}

const USER_IN_PRODUCT_NOTIFICATION_LIMIT = 40;

function normalizeUserInProductNotification(item = {}) {
    const createdAt = mapSystemNotificationTimestamp(
        item?.createdAt ||
        item?.created_at ||
        item?.time ||
        ''
    );

    const isRead =
        item?.isRead === true ||
        item?.is_read === true ||
        item?.read === true ||
        sanitizeText(item?.isRead).toLowerCase() === 'true' ||
        sanitizeText(item?.is_read).toLowerCase() === 'true' ||
        sanitizeText(item?.read).toLowerCase() === 'true' ||
        Boolean(item?.readAt) ||
        Boolean(item?.read_at);

    return {
        id: sanitizeText(item?.id || ''),
        title: sanitizeText(item?.title || 'Notification'),
        text: sanitizeText(item?.text || item?.message || item?.body || ''),
        message: sanitizeText(item?.message || item?.text || item?.body || ''),
        body: sanitizeText(item?.body || item?.text || item?.message || ''),
        target: sanitizeText(item?.target || item?.targetType || item?.target_type || ''),
        targetType: sanitizeText(item?.targetType || item?.target_type || item?.target || ''),
        target_type: sanitizeText(item?.target_type || item?.targetType || item?.target || ''),
        targetId: sanitizeText(item?.targetId || item?.target_id || ''),
        target_id: sanitizeText(item?.target_id || item?.targetId || ''),
        color: sanitizeText(item?.color || 'var(--neon-blue)'),
        avatarStr: sanitizeText(item?.avatarStr || item?.initial || 'N'),
        initial: sanitizeText(item?.initial || item?.avatarStr || 'N'),
        source: sanitizeText(item?.source || 'admin-review'),
        notificationType: sanitizeText(item?.notificationType || 'application-review'),
        applicationField: sanitizeText(item?.applicationField || ''),
        applicationStatus: sanitizeText(item?.applicationStatus || ''),
        createdAt,
        created_at: createdAt,
        isRead,
        is_read: isRead,
        read: isRead,
        readAt: mapSystemNotificationTimestamp(item?.readAt || item?.read_at || ''),
        read_at: mapSystemNotificationTimestamp(item?.read_at || item?.readAt || '')
    };
}

/* PATCH: User Notifications Supabase route switch helpers */
async function listServerUserInProductNotifications(userId = '', fallbackUser = {}, { strict = false } = {}) {
    const cleanUserId = sanitizeText(userId);
    const fallback = getUserInProductNotifications(fallbackUser);

    if (!cleanUserId) {
        return fallback;
    }

    try {
        const supabaseNotifications = await userNotificationsSupabaseRepo.listUserNotifications(cleanUserId, {
            limit: USER_IN_PRODUCT_NOTIFICATION_LIMIT
        });

        const merged = new Map();

        fallback.forEach((item) => {
            const normalized = normalizeUserInProductNotification(item);
            if (sanitizeText(normalized.id)) {
                merged.set(sanitizeText(normalized.id), normalized);
            }
        });

        supabaseNotifications.forEach((item) => {
            const normalized = normalizeUserInProductNotification(item);
            if (sanitizeText(normalized.id)) {
                merged.set(sanitizeText(normalized.id), normalized);
            }
        });

        return Array.from(merged.values())
            .filter((item) => item.id)
            .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
            .slice(0, USER_IN_PRODUCT_NOTIFICATION_LIMIT);
    } catch (error) {
        if (strict) throw error;
        console.warn('User notification Supabase read fallback:', error?.message || error);
        return fallback;
    }
}

async function syncServerUserInProductNotifications(userId = '', notifications = [], source = 'server') {
    const cleanUserId = sanitizeText(userId);
    if (!cleanUserId || !Array.isArray(notifications)) {
        return [];
    }

    try {
        return await userNotificationsSupabaseRepo.syncUserNotificationsFromList(cleanUserId, notifications, {
            source,
            sourceField: 'inProductReviewNotifications'
        });
    } catch (error) {
        console.warn('User notification Supabase sync skipped:', error?.message || error);
        return [];
    }
}
/* END PATCH: User Notifications Supabase route switch helpers */

function getUserInProductNotifications(user = {}) {
    const notifications = Array.isArray(user?.inProductReviewNotifications)
        ? user.inProductReviewNotifications
        : [];

    return notifications
        .map((item) => normalizeUserInProductNotification(item))
        .filter((item) => item.id)
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, USER_IN_PRODUCT_NOTIFICATION_LIMIT);
}
function buildInProductReviewNotification({
    title = 'Application Update',
    text = '',
    target = '',
    targetId = '',
    applicationField = '',
    applicationStatus = '',
    color = 'var(--neon-blue)',
    avatarStr = 'A',
    source = 'admin-review',
    notificationType = 'application-review'
} = {}) {
    const nowIso = new Date().toISOString();
    const id = `review_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

    return {
        id,
        title: sanitizeText(title || 'Application Update'),
        text: sanitizeText(text),
        message: sanitizeText(text),
        body: sanitizeText(text),
        target: sanitizeText(target),
        targetType: sanitizeText(target),
        target_type: sanitizeText(target),
        targetId: sanitizeText(targetId),
        target_id: sanitizeText(targetId),
        color: sanitizeText(color || 'var(--neon-blue)'),
        avatarStr: sanitizeText(avatarStr || 'A'),
        initial: sanitizeText(avatarStr || 'A'),
        source: sanitizeText(source || 'admin-review'),
        notificationType: sanitizeText(notificationType || 'application-review'),
        applicationField: sanitizeText(applicationField),
        applicationStatus: sanitizeText(applicationStatus),
        createdAt: nowIso,
        created_at: nowIso,
        isRead: false,
        is_read: false,
        read: false,
        readAt: '',
        read_at: ''
    };
}

async function appendUserInProductNotification(
    userRef,
    user = {},
    notification = {}
) {
    const userId =
        sanitizeText(
            userRef?.id
        );

    if (!userId) {
        throw new Error(
            'Notification user id is required.'
        );
    }

    const normalizedNotification =
        normalizeUserInProductNotification(
            notification
        );

    if (!normalizedNotification.id) {
        throw new Error(
            'Notification id is required.'
        );
    }

    const current =
        await listServerUserInProductNotifications(
            userId,
            user
        );

    const alreadyExists =
        current.some(
            (item) =>
                sanitizeText(
                    item?.id
                ) ===
                sanitizeText(
                    normalizedNotification.id
                )
        );

    await userNotificationsSupabaseRepo
        .upsertNotification(
            userId,
            normalizedNotification,
            {
                source:
                    'server:user-notification-create',
                sourceField:
                    'inProductReviewNotifications'
            }
        );

    const next =
        await listServerUserInProductNotifications(
            userId,
            user
        );

    if (
        !alreadyExists &&
        normalizedNotification.id
    ) {
        emitRealtimeNotificationV2(
            userId,
            normalizedNotification,
            'member-system'
        );
    }

    return next;
}


app.get('/api/member/system-notifications', requireApiUser, async (req, res) => {
    try {
        const userId =
            sanitizeText(
                req.user?.id
            );

        const userRow =
            await yhuUsersSupabaseRepo
                .getByUid(
                    userId
                );

        const user =
            userRow
                ? getServerSupabaseAuthUser(
                    userRow
                )
                : {};

        return res.json({
            success: true,
            notifications:
                await listServerUserInProductNotifications(
                    userId,
                    user,
                    { strict: true }
                )
        });
    } catch (error) {
        console.error(
            'member system notifications error:',
            error
        );

        return res.status(500).json({
            success: false,
            message: 'Failed to load member notifications.'
        });
    }
});

async function mirrorLegacyNotificationsForRead(userId, notificationIds) {
    const userRow = await yhuUsersSupabaseRepo.getByUid(userId);
    const user = userRow ? getServerSupabaseAuthUser(userRow) : {};
    const scope = Array.isArray(notificationIds) ? new Set(notificationIds) : null;
    const candidates = getUserInProductNotifications(user).filter(item => !scope || scope.has(item.id));
    if (!candidates.length) return;

    const canonical = await userNotificationsSupabaseRepo.listUserNotifications(userId);
    const existing = new Set(canonical.map(item => item.id));
    const missing = candidates.filter(item => !existing.has(item.id));

    for (let start = 0; start < missing.length; start += 8) {
        await Promise.all(missing.slice(start, start + 8).map(notification =>
            userNotificationsSupabaseRepo.upsertNotification(userId, notification, {
                source: 'server:member-system-read-migration',
                sourceField: 'inProductReviewNotifications'
            })
        ));
    }
}

app.post('/api/member/system-notifications/:id/read', requireApiUser, async (req, res) => {
    try {
        const userId = sanitizeText(req.user?.id);
        const notificationId = sanitizeText(req.params.id);
        if (!notificationId) {
            return res.status(400).json({ success: false, message: 'Notification id is required.' });
        }

        await mirrorLegacyNotificationsForRead(userId, [notificationId]);
        const acknowledged = await userNotificationsSupabaseRepo.markNotificationRead(userId, notificationId);
        if (acknowledged !== notificationId) {
            return res.status(404).json({ success: false, message: 'Notification not found.' });
        }

        return res.json({
            success: true,
            notificationId,
            notifications: await listServerUserInProductNotifications(userId, {})
        });
    } catch (error) {
        console.error('member system notification read error:', error);
        return res.status(500).json({ success: false, message: 'Failed to mark member notification as read.' });
    }
});

app.post('/api/member/system-notifications/read-all', requireApiUser, async (req, res) => {
    const requested = req.body?.notificationIds;
    if (requested !== undefined && (!Array.isArray(requested) || requested.length > 200 ||
        requested.some(id => typeof id !== 'string' || !id.trim() || id.length > 512))) {
        return res.status(400).json({ success: false, message: 'Invalid notification IDs.' });
    }

    try {
        const userId = sanitizeText(req.user?.id);
        const ids = Array.isArray(requested) ? [...new Set(requested.map(id => id.trim()))] : undefined;

        await mirrorLegacyNotificationsForRead(userId, ids);
        const readNotificationIds = await userNotificationsSupabaseRepo.markAllNotificationsRead(userId, new Date().toISOString(), ids);

        return res.json({
            success: true,
            readNotificationIds,
            notifications: await listServerUserInProductNotifications(userId, {})
        });
    } catch (error) {
        console.error('member system notifications read-all error:', error);
        return res.status(500).json({ success: false, message: 'Failed to mark all member notifications as read.' });
    }
});

app.get('/api/plaza/application-status', requireApiUser, async (req, res) => {
    try {
        const snapshot = await getPlazaAccessSnapshotForUser(req.user?.id, req.user);

        return res.json({
            success: true,
            ...snapshot
        });
    } catch (error) {
        console.error('plaza application status error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load Plaza application status.'
        });
    }
});

function normalizePlazaApplicationShort(value = '', max = 180) {
    return sanitizeText(value).slice(0, max);
}

function normalizePlazaApplicationLong(value = '', max = 1800) {
    return sanitizeText(value).slice(0, max);
}
const YH_PLAZA_ACADEMY_UNLOCK_SCORE = 60;
const YH_FEDERATION_ACADEMY_UNLOCK_SCORE = 80;

function getSafeObject(value = {}) {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : {};
}

function isDivisionOverrideActive(override = {}) {
    const data = getSafeObject(override);
    const active = data.unlocked === true || data.active === true;

    if (!active) return false;

    const expiresAt = sanitizeText(data.expiresAt || '');

    if (!expiresAt) return true;

    const expiresMs = Date.parse(expiresAt);

    if (!Number.isFinite(expiresMs)) return true;

    return expiresMs > Date.now();
}

function getUserDivisionOverride(user = {}, division = 'plaza') {
    const normalizedDivision = sanitizeText(division).toLowerCase() === 'federation'
        ? 'federation'
        : 'plaza';

    const overrides = getSafeObject(user.divisionApplicationOverrides);
    const override = getSafeObject(overrides[normalizedDivision]);

    return isDivisionOverrideActive(override) ? override : null;
}

function normalizeDivisionApplicationTrack(value = '', fallback = 'academy_progression') {
    const raw = sanitizeText(value).toLowerCase();

    if (raw === 'direct_strategic' || raw === 'direct strategic' || raw === 'strategic') {
        return 'direct_strategic';
    }

    if (
        raw === 'academy_progression' ||
        raw === 'academy progression' ||
        raw === 'academy'
    ) {
        return 'academy_progression';
    }

    if (
        raw === 'general_review' ||
        raw === 'general review' ||
        raw === 'general'
    ) {
        return 'general_review';
    }

    return fallback;
}

function buildServerAcademyUnlockRequirement({
    division = 'plaza',
    track = 'academy_progression',
    academySignalSnapshot = {},
    academyUnlockRequirement = {},
    divisionOverride = null
} = {}) {
    const normalizedDivision = sanitizeText(division).toLowerCase() === 'federation'
        ? 'federation'
        : 'plaza';

    const requirement = getSafeObject(academyUnlockRequirement);
    const signal = getSafeObject(academySignalSnapshot);

    const requiredScore = normalizedDivision === 'federation'
        ? YH_FEDERATION_ACADEMY_UNLOCK_SCORE
        : YH_PLAZA_ACADEMY_UNLOCK_SCORE;

    const currentScore = Math.max(
        0,
        Math.min(
            100,
            Number(
                requirement.currentScore ??
                signal.readinessScore ??
                0
            )
        )
    );

    const normalizedTrack = normalizeDivisionApplicationTrack(track);
    const activeOverride = getSafeObject(divisionOverride);
    const ready = currentScore >= requiredScore;

    if (isDivisionOverrideActive(activeOverride)) {
        return {
            division: normalizedDivision,
            track: 'admin_override',
            requiredScore,
            currentScore,
            unlocked: true,
            ready,
            label: 'Admin Override',
            copy: sanitizeText(activeOverride.reason || '') || `Application is open. Admin override remains recorded as context only.`,
            divisionOverride: activeOverride
        };
    }

    if (normalizedTrack === 'direct_strategic') {
        return {
            division: normalizedDivision,
            track: normalizedTrack,
            requiredScore,
            currentScore,
            unlocked: true,
            ready: false,
            label: 'Direct Strategic Review',
            copy: 'Application is open. This applicant is not moving through Academy progression yet, so admin should review them as direct strategic.'
        };
    }
    if (
        normalizedTrack ===
        'general_review'
    ) {
        return {
            division:
                normalizedDivision,

            track:
                normalizedTrack,

            requiredScore,
            currentScore,

            unlocked:
                true,

            ready,

            label:
                'General YH Review',

            copy:
                'Application is open. Academy and Federation signals are review context only and do not block submission.'
        };
    }
    const label = normalizedDivision === 'federation'
        ? ready
            ? 'Federation-ready'
            : 'Building Federation Signal'
        : ready
            ? 'Plaza-ready'
            : 'Building Plaza Signal';

    return {
        division: normalizedDivision,
        track: normalizedTrack,
        requiredScore,
        currentScore,
        unlocked: true,
        ready,
        label,
        copy: ready
            ? `Application is open. Academy Score ${currentScore}/${requiredScore} is a strong ${normalizedDivision} readiness signal.`
            : `Application is open anytime. Academy Score ${currentScore}/${requiredScore} is only a readiness signal, not a lock.`
    };
}

function rejectIfAcademyProgressionLocked(res, requirement = {}) {
    return false;
}

function isServerAcademyApprovedUser(user = {}) {
    const academyStatus = sanitizeText(
        user.academyApplicationStatus ||
        user.academyMembershipStatus ||
        user.academyStatus ||
        ''
    ).toLowerCase();

    const divisions = Array.isArray(user.divisions)
        ? user.divisions.map((item) => sanitizeText(item).toLowerCase())
        : [];

    return (
        user.hasAcademyAccess === true ||
        user.canEnterAcademy === true ||
        academyStatus === 'approved' ||
        academyStatus === 'active' ||
        divisions.includes('academy')
    );
}

function resolveServerDivisionApplicationTrack({
    incomingTrack = '',
    membershipType = '',
    user = {}
} = {}) {
    const fallback =
        membershipType ===
            'direct_strategic'
            ? 'direct_strategic'
            : membershipType ===
                'not_yet'
                ? 'general_review'
                : 'academy_progression';

    const normalizedTrack = normalizeDivisionApplicationTrack(incomingTrack, fallback);

    if (isServerAcademyApprovedUser(user)) {
        return 'academy_progression';
    }

    return normalizedTrack;
}

async function buildServerDivisionGatePayloadForUser({
    userId = '',
    division = 'plaza',
    track = 'academy_progression'
} = {}) {
    let homePayload = null;
    let userRecord = {};

    try {
        const userRow =
            await yhuUsersSupabaseRepo
                .getByUid(
                    userId
                );

        userRecord =
            userRow
                ? getServerSupabaseAuthUser(
                    userRow
                )
                : {};
    } catch (error) {
        console.error('buildServerDivisionGatePayloadForUser user override error:', error);
        userRecord = {};
    }

    try {
        homePayload = await academyFirestoreRepo.buildAcademyHomePayload(userId);
    } catch (error) {
        console.error('buildServerDivisionGatePayloadForUser academy score error:', error);
        homePayload = null;
    }

    const plazaReadiness =
        homePayload?.plazaReadiness && typeof homePayload.plazaReadiness === 'object'
            ? homePayload.plazaReadiness
            : {};

    const profileSignals =
        homePayload?.profileSignals && typeof homePayload.profileSignals === 'object'
            ? homePayload.profileSignals
            : {};

    const scoreBreakdown =
        plazaReadiness?.scoreBreakdown && typeof plazaReadiness.scoreBreakdown === 'object'
            ? plazaReadiness.scoreBreakdown
            : {};

    const academySignalSnapshot = {
        academyApproved: true,
        readinessScore: Math.max(0, Math.min(100, Number(plazaReadiness.score || 0))),
        readinessStatus: sanitizeText(plazaReadiness.statusLabel || ''),
        marketplaceReady: plazaReadiness.marketplaceReady === true,

        missionCompletionRatio: Number(plazaReadiness.missionCompletionRatio || 0),
        completedCount: Number(plazaReadiness.completedCount || 0),
        totalCount: Number(plazaReadiness.totalCount || 0),
        missionExecutionScore: Number(scoreBreakdown.missionExecutionScore || 0),

        roleTrack: sanitizeText(profileSignals.roleTrack || ''),
        lookingFor: Array.isArray(profileSignals.lookingFor) ? profileSignals.lookingFor : [],
        canOffer: Array.isArray(profileSignals.canOffer) ? profileSignals.canOffer : [],
        availability: sanitizeText(profileSignals.availability || ''),
        workMode: sanitizeText(profileSignals.workMode || ''),
        proofFocus: sanitizeText(profileSignals.proofFocus || '')
    };

    const divisionOverride = getUserDivisionOverride(userRecord, division);

    const academyUnlockRequirement = buildServerAcademyUnlockRequirement({
        division,
        track,
        academySignalSnapshot,
        academyUnlockRequirement: {},
        divisionOverride
    });

    return {
        academySignalSnapshot,
        academyUnlockRequirement,
        divisionOverride
    };
}

function normalizePlazaMembershipType(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    if (raw === 'academy') return 'academy';
    if (raw === 'federation') return 'federation';
    if (raw === 'direct_strategic' || raw === 'direct strategic' || raw === 'strategic') return 'direct_strategic';
    if (raw === 'not_yet' || raw === 'not yet') return 'not_yet';

    return '';
}

function normalizePlazaYesNo(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    if (raw === 'yes') return 'yes';
    if (raw === 'no') return 'no';

    return '';
}

function getPlazaMembershipDivisionLabel(membershipType = '') {
    if (membershipType === 'academy') return 'The Academy';
    if (membershipType === 'federation') return 'The Federation';
    if (membershipType === 'direct_strategic') return 'Direct Strategic Applicant';
    return 'Young Hustlers';
}

function buildPlazaApplicationTags(application = {}) {
    const tags = [];

    [
        application.membershipType,
        application.country,
        application.wantsPatron === 'yes' ? 'patron-track' : 'member-track',
        application.wantsMarketplace === 'yes' ? 'marketplace' : '',
        application.currentProject,
        application.resourcesNeeded
    ].forEach((value) => {
        const clean = sanitizeText(value).toLowerCase();
        if (clean && !tags.includes(clean)) tags.push(clean);
    });

    return tags.slice(0, 16);
}

app.post(['/api/plaza/application', '/api/plaza/applications'], requireApiUser, async (req, res) => {
    try {
        const userId = sanitizeText(req.user?.id);

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

const userRow =
    await yhuUsersSupabaseRepo
        .getByUid(
            userId
        );

if (!userRow) {
    throw new Error(
        'Canonical Plaza user record is unavailable.'
    );
}

const user =
    getServerSupabaseAuthUser(
        userRow
    );

const existingSnapshot =
    await getPlazaAccessSnapshotForUser(
        userId,
        req.user
    );

        if (existingSnapshot.canEnterPlaza === true) {
            return res.json({
                success: true,
                ...existingSnapshot
            });
        }

        const existingApplication =
            user.plazaApplication && typeof user.plazaApplication === 'object'
                ? user.plazaApplication
                : null;

        const existingStatus = normalizePlazaAccessStatus(
            existingApplication?.status ||
            user.plazaApplicationStatus ||
            user.plazaMembershipStatus ||
            ''
        );

        if (existingApplication && existingStatus && existingStatus !== 'rejected') {
            return res.json({
                success: true,
                hasApplication: true,
                canEnterPlaza: false,
                applicationStatus: existingStatus,
                application: existingApplication,
                member: null
            });
        }

        const body = req.body || {};
        const membershipType = normalizePlazaMembershipType(body.membershipType);

        if (
            membershipType !== 'academy' &&
            membershipType !== 'federation' &&
            membershipType !== 'direct_strategic' &&
            membershipType !== 'not_yet'
        ) {
            return res.status(400).json({
                success: false,
                message: 'Select your Young Hustlers membership or application path.'
            });
        }

        const applicationTrack = resolveServerDivisionApplicationTrack({
            incomingTrack: body.applicationTrack,
            membershipType,
            user
        });

        const plazaGate = await buildServerDivisionGatePayloadForUser({
            userId,
            division: 'plaza',
            track: applicationTrack
        });

        if (rejectIfAcademyProgressionLocked(res, plazaGate.academyUnlockRequirement)) {
            return;
        }

        const academySignalSnapshot = plazaGate.academySignalSnapshot;
        const academyUnlockRequirement = plazaGate.academyUnlockRequirement;

        const wantsPatron = normalizePlazaYesNo(body.wantsPatron);
        const wantsMarketplace = normalizePlazaYesNo(body.wantsMarketplace);

        const directStrategicProfileSource =
            body.directStrategicProfile && typeof body.directStrategicProfile === 'object'
                ? body.directStrategicProfile
                : {};

        const applicationData = {
            schemaVersion: normalizePlazaApplicationShort(body.schemaVersion || 'plaza-typeform-clone-v1'),
            membershipType,
            membershipDivisionLabel: getPlazaMembershipDivisionLabel(membershipType),

            applicationTrack,
            directStrategicApplicant: applicationTrack === 'direct_strategic',
            academySignalSnapshot,
            academyUnlockRequirement,

            email: normalizePlazaApplicationShort(body.email || user.email || req.user?.email || '', 180).toLowerCase(),
            fullName: normalizePlazaApplicationShort(body.fullName || user.fullName || user.name || user.displayName || req.user?.name || '', 160),
            age: Number.parseInt(body.age, 10),

            currentProject: normalizePlazaApplicationLong(body.currentProject),
            resourcesNeeded: normalizePlazaApplicationLong(body.resourcesNeeded),

            joinedAt: normalizePlazaApplicationShort(body.joinedAt, 160),
            learntSoFar: normalizePlazaApplicationLong(body.learntSoFar),
            contribution: normalizePlazaApplicationLong(body.contribution),

            directStrategicProfile: {
                strategicRole: normalizePlazaApplicationLong(directStrategicProfileSource.strategicRole, 1200),
                strategicProof: normalizePlazaApplicationLong(directStrategicProfileSource.strategicProof, 1800),
                audienceOrNetwork: normalizePlazaApplicationLong(directStrategicProfileSource.audienceOrNetwork, 1800),
                capitalOrAccess: normalizePlazaApplicationLong(directStrategicProfileSource.capitalOrAccess, 1800),
                highValueReason: normalizePlazaApplicationLong(directStrategicProfileSource.highValueReason, 1800)
            },

            wantsPatron,
            patronExpectation: wantsPatron === 'yes'
                ? normalizePlazaApplicationLong(body.patronExpectation)
                : '',
            leadershipExperience: wantsPatron === 'yes'
                ? normalizePlazaApplicationLong(body.leadershipExperience)
                : '',

            country: normalizePlazaApplicationShort(body.country, 160),

            wantsMarketplace,
            servicesProducts: wantsMarketplace === 'yes'
                ? normalizePlazaApplicationLong(body.servicesProducts)
                : '',

            referredBy: normalizePlazaApplicationShort(body.referredBy, 220),
            howHeard: normalizePlazaApplicationLong(body.howHeard, 900)
        };

        const missingFields = [];

        if (!applicationData.email) missingFields.push('Drop your best e-mail');
        if (!applicationData.fullName) missingFields.push('Name & Surname');
        if (!Number.isFinite(applicationData.age) || applicationData.age < 13 || applicationData.age > 120) missingFields.push('Valid age');
        if (!applicationData.currentProject) missingFields.push('Current project');
        if (!applicationData.resourcesNeeded) missingFields.push('Resources needed');
        if (!applicationData.joinedAt) missingFields.push(`When you joined ${applicationData.membershipDivisionLabel}`);
        if (!applicationData.learntSoFar) missingFields.push(`What you have learnt so far in ${applicationData.membershipDivisionLabel}`);
        if (!applicationData.contribution) {
            missingFields.push(
                membershipType ===
                    'direct_strategic'
                    ? 'What high-value contribution you can bring into Plaza'
                    : membershipType ===
                        'academy'
                        ? 'What you can contribute as an Academy member'
                        : membershipType ===
                            'federation'
                            ? 'What you can contribute as a Federation member'
                            : 'What you can contribute as a YH member'
            );
        }

        if (membershipType === 'direct_strategic') {
            if (!applicationData.directStrategicProfile.strategicRole) {
                missingFields.push('Strategic role / status');
            }

            if (!applicationData.directStrategicProfile.strategicProof) {
                missingFields.push('Strategic proof');
            }

            if (!applicationData.directStrategicProfile.audienceOrNetwork) {
                missingFields.push('Audience, network, or access');
            }

            if (!applicationData.directStrategicProfile.capitalOrAccess) {
                missingFields.push('Capital, deal flow, hiring power, or useful access');
            }

            if (!applicationData.directStrategicProfile.highValueReason) {
                missingFields.push('Why admin should treat this as high-value');
            }
        }

        if (!applicationData.wantsPatron) missingFields.push('Patrón / Leader answer');
        if (!applicationData.country) missingFields.push('Country of Residence');
        if (!applicationData.wantsMarketplace) missingFields.push('Marketplace answer');

        if (applicationData.wantsPatron === 'yes') {
            if (!applicationData.patronExpectation) missingFields.push('Patrón expectation');
            if (!applicationData.leadershipExperience) missingFields.push('Leadership/building experience');
        }

        if (applicationData.wantsMarketplace === 'yes' && !applicationData.servicesProducts) {
            missingFields.push('Services/products provided');
        }

        if (!applicationData.referredBy && !applicationData.howHeard) {
            missingFields.push('Who referred you or how you heard from us');
        }

        if (missingFields.length) {
            return res.status(400).json({
                success: false,
                message: `Please complete: ${missingFields.join(', ')}.`
            });
        }

        const nowIso = new Date().toISOString();

        const application = {
            id: existingApplication?.id || `plaza_${userId}_${Date.now()}`,
            applicationType: 'plaza-access',
            schemaVersion: applicationData.schemaVersion,
            division: 'Plaza',
            divisions: ['Plaza'],
            recommendedDivision: 'Plaza',
            source: 'Internal Plaza application form',
            status: 'Under Review',

            ...applicationData,

            answers: {
                membership: {
                    question: 'Are you a member of Young Hustlers?',
                    answer: membershipType
                },
                email: {
                    question: 'Drop your best e-mail',
                    answer: applicationData.email
                },
                identity: {
                    nameQuestion: 'Name & Surname',
                    fullName: applicationData.fullName,
                    ageQuestion: 'Age',
                    age: applicationData.age
                },
                project: {
                    question: 'What is one project you are currently building or planning?',
                    answer: applicationData.currentProject
                },
                resources: {
                    question: 'What resources do you need most right now? (knowledge, income, network, mentorship, etc.)',
                    answer: applicationData.resourcesNeeded
                },
                joined: {
                    question: `When did you join ${applicationData.membershipDivisionLabel} approximately?`,
                    answer: applicationData.joinedAt
                },
                learning: {
                    question: `What have you learnt so far in ${applicationData.membershipDivisionLabel}?`,
                    answer: applicationData.learntSoFar
                },
                contribution: {
                    question: membershipType === 'direct_strategic'
                        ? 'What high-value contribution can you bring into Plaza?'
                        : `What can you contribute as a ${membershipType === 'academy' ? 'Academy' : 'Federation'} member?`,
                    answer: applicationData.contribution
                },
                directStrategicProfile: {
                    question: 'Direct strategic applicant proof',
                    strategicRole: applicationData.directStrategicProfile.strategicRole || '',
                    strategicProof: applicationData.directStrategicProfile.strategicProof || '',
                    audienceOrNetwork: applicationData.directStrategicProfile.audienceOrNetwork || '',
                    capitalOrAccess: applicationData.directStrategicProfile.capitalOrAccess || '',
                    highValueReason: applicationData.directStrategicProfile.highValueReason || ''
                },
                patronTrack: {
                    question: 'Are you planning to become a Patrón or a Leader of the Plaza?',
                    answer: applicationData.wantsPatron,
                    expectation: applicationData.patronExpectation,
                    leadershipExperience: applicationData.leadershipExperience
                },
                country: {
                    question: 'Country of Residence',
                    answer: applicationData.country
                },
                marketplace: {
                    question: 'Do you want to promote your services or products inside our marketplace?',
                    answer: applicationData.wantsMarketplace,
                    servicesProducts: applicationData.servicesProducts
                },
                referral: {
                    referredByQuestion: 'Who referred you?',
                    referredBy: applicationData.referredBy,
                    howHeardQuestion: 'In case no one referred you, how did you hear from us?',
                    howHeard: applicationData.howHeard
                }
            },

            tags: buildPlazaApplicationTags(applicationData),
            createdAt: existingApplication?.createdAt || nowIso,
            updatedAt: nowIso,
            submittedAt: nowIso,
            reviewedAt: '',
            reviewedBy: '',
            notes: [
                'Submitted through the internal dynamic Plaza application form.',
                'Questions mirror the Plaza Typeform logic.',
                'Admin approval is required before Plaza access unlocks.'
            ]
        };

await yhuUsersSupabaseRepo
    .patchByUid(
        userId,
        {
            plazaApplication:
                application,

            plazaApplicationStatus:
                'Under Review',

            plazaMembershipStatus:
                'under review',

            plazaAccessStatus:
                'under review',

            plazaApplicationTags:
                application.tags,

            hasPlazaAccess:
                false,

            updatedAt:
                nowIso
        },
        {
            source:
                'server:plaza-application',

            publicMetaPatch: {
                plazaApplicationStatus: 'Under Review',
                plazaMembershipStatus: 'under review',
                plazaAccessStatus: 'under review',
                hasPlazaAccess:
                    false
            }
        }
    );

        return res.status(201).json({
            success: true,
            hasApplication: true,
            canEnterPlaza: false,
            applicationStatus: 'Under Review',
            application,
            member: null
        });
    } catch (error) {
        console.error('submit plaza application error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to submit Plaza application.'
        });
    }
});

function parseAdminEmailList(value = '') {
    return String(value || '')
        .split(',')
        .map((item) => sanitizeText(item).toLowerCase())
        .filter(Boolean);
}

async function isPlazaAdminReviewer(req) {
    const requestEmail = sanitizeText(req.user?.email).toLowerCase();
    const requestUserId = sanitizeText(req.user?.id || req.user?.firebaseUid);

    const allowedEmails = new Set([
        ...parseAdminEmailList(process.env.YH_ADMIN_EMAILS),
        ...parseAdminEmailList(process.env.ADMIN_EMAILS),
        ...parseAdminEmailList(process.env.PLAZA_ADMIN_EMAILS)
    ]);

    if (requestEmail && allowedEmails.has(requestEmail)) return true;

    if (!requestUserId) return false;

    try {
        const userRow =
            await yhuUsersSupabaseRepo
                .getByUid(
                    requestUserId
                );

        if (!userRow) {
            return false;
        }

        const user =
            getServerSupabaseAuthUser(
                userRow
            );

        const role =
            sanitizeText(
                user.role ||
                user.accountRole ||
                user.userRole
            ).toLowerCase();

        const accountType =
            sanitizeText(
                user.accountType ||
                user.type
            ).toLowerCase();

        const permissions =
            Array.isArray(
                user.permissions
            )
                ? user.permissions.map(
                    (item) =>
                        sanitizeText(
                            item
                        ).toLowerCase()
                )
                : [];

        const adminRoles =
            Array.isArray(
                user.adminRoles
            )
                ? user.adminRoles.map(
                    (item) =>
                        sanitizeText(
                            item
                        ).toLowerCase()
                )
                : [];

        return (
            user.isAdmin === true ||
            user.admin === true ||
            role === 'admin' ||
            role === 'superadmin' ||
            accountType === 'admin' ||
            permissions.includes('admin') ||
            permissions.includes('plaza_admin') ||
            permissions.includes('plaza:review') ||
            adminRoles.includes('plaza') ||
            adminRoles.includes('plaza_admin') ||
            adminRoles.includes('superadmin')
        );
    } catch (error) {
        console.error(
            'isPlazaAdminReviewer error:',
            error
        );

        return false;
    }
}

async function requirePlazaAdminReviewer(req, res, next) {
    const allowed = await isPlazaAdminReviewer(req);

    if (!allowed) {
        return res.status(403).json({
            success: false,
            message: 'Admin access is required to review Plaza applications.'
        });
    }

    next();
}

function normalizePlazaAdminReviewAction(value = '') {
    const raw = sanitizeText(value).toLowerCase();

    if (raw === 'approve' || raw === 'approved') return 'approved';
    if (raw === 'reject' || raw === 'rejected' || raw === 'denied') return 'rejected';
    if (raw === 'screening' || raw === 'in screening') return 'screening';
    if (raw === 'shortlist' || raw === 'shortlisted') return 'shortlisted';
    if (raw === 'waitlist' || raw === 'waitlisted') return 'waitlisted';
    if (raw === 'pending' || raw === 'review' || raw === 'under review' || raw === 'pending review') return 'under review';

    return '';
}

function getPlazaAdminStatusLabel(status = '') {
    const normalized = normalizePlazaAccessStatus(status);

    if (normalized === 'approved') return 'Approved';
    if (normalized === 'rejected') return 'Rejected';
    if (normalized === 'screening') return 'Screening';
    if (normalized === 'shortlisted') return 'Shortlisted';
    if (normalized === 'waitlisted') return 'Waitlisted';

    return 'Under Review';
}

function mapPlazaAdminApplicationUserRecord(
    rawUserId = '',
    rawUser = {}
) {
    const userId =
        sanitizeText(
            rawUserId
        );

    const user =
        rawUser &&
        typeof rawUser === 'object'
            ? rawUser
            : {};

    const application =
        user.plazaApplication &&
        typeof user.plazaApplication === 'object'
            ? user.plazaApplication
            : null;

    if (!application) {
        return null;
    }

    const status =
        normalizePlazaAccessStatus(
            user.plazaApplicationStatus ||
            user.plazaAccessStatus ||
            user.plazaMembershipStatus ||
            application.status ||
            'under review'
        );

    return {
        id:
            sanitizeText(
                application.id ||
                `plaza_${userId}`
            ),

        userId,

        fullName:
            sanitizeText(
                application.fullName ||
                application.name ||
                user.fullName ||
                user.name ||
                'Plaza Applicant'
            ),

        email:
            sanitizeText(
                application.email ||
                user.email ||
                ''
            ).toLowerCase(),

        membershipType:
            sanitizeText(
                application.membershipType
            ),

        country:
            sanitizeText(
                application.country ||
                user.country
            ),

        wantsPatron:
            sanitizeText(
                application.wantsPatron
            ),

        wantsMarketplace:
            sanitizeText(
                application.wantsMarketplace
            ),

        status:
            getPlazaAdminStatusLabel(
                status
            ),

        normalizedStatus:
            status ||
            'under review',

        canEnterPlaza:
            user.hasPlazaAccess === true ||
            status === 'approved',

        tags:
            Array.isArray(
                application.tags
            )
                ? application.tags
                : [],

        submittedAt:
            application.submittedAt ||
            application.createdAt ||
            null,

        updatedAt:
            application.updatedAt ||
            user.updatedAt ||
            null,

        reviewedAt:
            application.reviewedAt ||
            '',

        reviewedBy:
            application.reviewedBy ||
            '',

        application
    };
}

function mapPlazaAdminApplicationUserDoc(
    docSnap
) {
    if (
        !docSnap ||
        typeof docSnap.data !== 'function'
    ) {
        return null;
    }

    return mapPlazaAdminApplicationUserRecord(
        docSnap.id,
        docSnap.data() || {}
    );
}

app.get(
    '/api/admin/plaza/applications',
    requireApiUser,
    requirePlazaAdminReviewer,
    async (req, res) => {
        try {
const canonicalUsers =
    await listCanonicalServerUserRecords();

const applications =
    [];

canonicalUsers.forEach(
    ({
        uid,
        user
    }) => {
        const mapped =
            mapPlazaAdminApplicationUserRecord(
                uid,
                user
            );

        if (mapped) {
            applications.push(
                mapped
            );
        }
    }
);

            applications.sort(
                (a, b) => {
                    return String(
                        b.submittedAt ||
                        b.updatedAt ||
                        ''
                    ).localeCompare(
                        String(
                            a.submittedAt ||
                            a.updatedAt ||
                            ''
                        )
                    );
                }
            );

            return res.json({
                success:
                    true,

                applications,

                stats: {
                    total:
                        applications.length,

                    pending:
                        applications.filter(
                            (item) =>
                                [
                                    'under review',
                                    'screening',
                                    'shortlisted',
                                    'waitlisted'
                                ].includes(
                                    item.normalizedStatus
                                )
                        ).length,

                    approved:
                        applications.filter(
                            (item) =>
                                item.normalizedStatus ===
                                'approved'
                        ).length,

                    rejected:
                        applications.filter(
                            (item) =>
                                item.normalizedStatus ===
                                'rejected'
                        ).length
                }
            });
        } catch (error) {
            console.error(
                'admin plaza applications list error:',
                error
            );

            return res
                .status(500)
                .json({
                    success:
                        false,

                    message:
                        'Failed to load Plaza applications.'
                });
        }
    }
);

app.patch('/api/admin/plaza/applications/:id/status', requireApiUser, requirePlazaAdminReviewer, async (req, res) => {
    try {
        const applicationId = sanitizeText(req.params.id);
        const requestedStatus = normalizePlazaAdminReviewAction(req.body?.status || req.body?.action);

        if (!applicationId) {
            return res.status(400).json({
                success: false,
                message: 'Missing Plaza application id.'
            });
        }

        if (!requestedStatus) {
            return res.status(400).json({
                success: false,
                message: 'Invalid Plaza review status.'
            });
        }

const canonicalUsers =
    await listCanonicalServerUserRecords();

const targetEntry =
    canonicalUsers.find(
        ({
            uid,
            user: candidateUser
        }) => {
            const candidateApplication =
                candidateUser?.plazaApplication &&
                typeof candidateUser.plazaApplication === 'object'
                    ? candidateUser.plazaApplication
                    : null;

            if (!candidateApplication) {
                return false;
            }

            return (
                sanitizeText(uid) === applicationId ||
                sanitizeText(
                    candidateApplication.id
                ) === applicationId
            );
        }
    );

if (!targetEntry) {
    return res.status(404).json({
        success: false,
        message: 'Plaza application not found.'
    });
}

const targetUserId =
    sanitizeText(
        targetEntry.uid
    );

const user =
    targetEntry.user &&
    typeof targetEntry.user === 'object'
        ? targetEntry.user
        : {};

const existingApplication =
    user.plazaApplication &&
    typeof user.plazaApplication === 'object'
        ? user.plazaApplication
        : {};

        const nextLabel = getPlazaAdminStatusLabel(requestedStatus);
        const approved = requestedStatus === 'approved';
        const nowIso = new Date().toISOString();

        const reviewNote = sanitizeText(req.body?.note || req.body?.reviewNote).slice(0, 800);
        const previousNotes = Array.isArray(existingApplication.notes)
            ? existingApplication.notes
            : [];

        const updatedApplication = {
            ...existingApplication,
            id: sanitizeText(existingApplication.id || applicationId),
            status: nextLabel,
            reviewedAt: nowIso,
            reviewedBy: sanitizeText(req.user?.email || req.user?.id || 'admin'),
            updatedAt: nowIso,
            notes: [
                ...previousNotes,
                reviewNote || `Admin updated Plaza application status to ${nextLabel}.`
            ]
        };

        const updatePayload = {
            plazaApplication: updatedApplication,
            plazaApplicationStatus: nextLabel,
            plazaMembershipStatus: requestedStatus,
            plazaAccessStatus: requestedStatus,
            hasPlazaAccess: approved,
            updatedAt: nowIso
        };

        if (approved) {
            updatePayload.plazaApprovedAt = nowIso;
            updatePayload.plazaRejectedAt = '';
        }

        if (requestedStatus === 'rejected') {
            updatePayload.plazaRejectedAt = nowIso;
        }

await yhuUsersSupabaseRepo
    .patchByUid(
        targetUserId,
        updatePayload,
        {
            source:
                'server:admin-plaza-review',

            publicMetaPatch: {
                plazaApplicationStatus:
                    nextLabel,

                plazaMembershipStatus:
                    requestedStatus,

                plazaAccessStatus:
                    requestedStatus,

                hasPlazaAccess:
                    approved
            }
        }
    );

const freshRow =
    await yhuUsersSupabaseRepo
        .getByUid(
            targetUserId
        );

if (!freshRow) {
    throw new Error(
        'Updated canonical Plaza user record is unavailable.'
    );
}

const freshUser =
    getServerSupabaseAuthUser(
        freshRow
    );

const mapped =
    mapPlazaAdminApplicationUserRecord(
        targetUserId,
        freshUser
    );

        let plazaReviewText = `Your Plaza application is now ${nextLabel}.`;

        if (requestedStatus === 'approved') {
            plazaReviewText = 'Your Plaza application has been approved. Plaza access is now unlocked.';
        } else if (requestedStatus === 'rejected') {
            plazaReviewText = 'Your Plaza application was not approved. You can review your information and submit a stronger application again.';
        } else if (requestedStatus === 'waitlisted') {
            plazaReviewText = 'Your Plaza application has been waitlisted. Strengthen your signal and try again in the next review cycle.';
        } else if (requestedStatus === 'shortlisted') {
            plazaReviewText = 'Your Plaza application has been shortlisted. You are close to final review, but access is not unlocked yet.';
        } else if (requestedStatus === 'screening') {
            plazaReviewText = 'Your Plaza application is now in screening. Admin is reviewing your fit before final access decision.';
        } else if (requestedStatus === 'under review') {
            plazaReviewText = 'Your Plaza application is under review. Admin approval is still required before entry.';
        }

        await appendUserInProductNotification(
            { id: targetUserId },
            freshUser,
            buildInProductReviewNotification({
                title: `Plaza Application ${nextLabel}`,
                text: plazaReviewText,
                target: 'plaza-status',
                targetId: sanitizeText(existingApplication.id || applicationId),
                applicationField: 'plazaApplication',
                applicationStatus: nextLabel,
                color: approved ? 'var(--success)' : requestedStatus === 'rejected' ? 'var(--danger)' : 'var(--neon-blue)',
                avatarStr: 'P'
            })
        );

        return res.json({
            success: true,
            application: mapped,
            hasApplication: true,
            canEnterPlaza: approved,
            applicationStatus: nextLabel,
            member: approved
                ? buildPlazaMemberSnapshot(targetUserId, freshUser, req.user)
                : null
        });
    } catch (error) {
        console.error('admin plaza application status update error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to update Plaza application status.'
        });
    }
});

app.post('/api/plaza/application-intent', requireApiUser, async (req, res) => {
    return res.status(410).json({
        success: false,
        message: 'The old Typeform intent flow has been replaced. Please submit the internal Plaza application form.'
    });
});

function buildDashboardSelfProfilePayload(userId = '', user = {}, requestUser = {}, storedProfile = {}) {
    const baseProfile =
        user.universeProfile && typeof user.universeProfile === 'object'
            ? user.universeProfile
            : user.academyProfile && typeof user.academyProfile === 'object'
                ? user.academyProfile
                : user.profile && typeof user.profile === 'object'
                    ? user.profile
                    : {};

    const savedProfile =
        storedProfile && typeof storedProfile === 'object' && !Array.isArray(storedProfile)
            ? storedProfile
            : {};

    const profile = {
        ...baseProfile,
        ...savedProfile
    };

    const email = sanitizeText(
        profile.email ||
        user.email ||
        requestUser.email ||
        ''
    ).toLowerCase();

    const displayName = sanitizeText(
        profile.display_name ||
        profile.displayName ||
        profile.fullName ||
        profile.full_name ||
        profile.name ||
        user.display_name ||
        user.displayName ||
        user.fullName ||
        user.full_name ||
        user.name ||
        requestUser.name ||
        requestUser.username ||
        ''
    ).slice(0, 160);

    const username = sanitizeText(
        profile.username ||
        user.username ||
        requestUser.username ||
        ''
    ).replace(/^@+/, '').slice(0, 60);

    const safeName =
        displayName ||
        username ||
        email.split('@')[0] ||
        'Hustler';

    const avatar = sanitizeText(
        profile.avatar ||
        profile.avatar_url ||
        profile.profilePhoto ||
        profile.photoURL ||
        user.avatar ||
        user.avatar_url ||
        user.avatarUrl ||
        user.profilePhoto ||
        user.photoURL ||
        ''
    );

    const coverPhoto = sanitizeText(
        profile.cover_photo ||
        profile.coverPhoto ||
        profile.coverUrl ||
        user.cover_photo ||
        user.coverPhoto ||
        user.coverUrl ||
        ''
    );

    const searchTags = Array.isArray(profile.search_tags)
        ? profile.search_tags
        : Array.isArray(profile.searchTags)
            ? profile.searchTags
            : Array.isArray(user.search_tags)
                ? user.search_tags
                : Array.isArray(user.searchTags)
                    ? user.searchTags
                    : [];

    const roleTrack = sanitizeText(
        profile.role_track ||
        profile.roleTrack ||
        user.role_track ||
        user.roleTrack ||
        ''
    );

    const lookingFor = Array.isArray(profile.looking_for)
        ? profile.looking_for
        : Array.isArray(profile.lookingFor)
            ? profile.lookingFor
            : Array.isArray(user.looking_for)
                ? user.looking_for
                : Array.isArray(user.lookingFor)
                    ? user.lookingFor
                    : [];

    const canOffer = Array.isArray(profile.can_offer)
        ? profile.can_offer
        : Array.isArray(profile.canOffer)
            ? profile.canOffer
            : Array.isArray(user.can_offer)
                ? user.can_offer
                : Array.isArray(user.canOffer)
                    ? user.canOffer
                    : [];

    const availability = sanitizeText(
        profile.availability ||
        user.availability ||
        ''
    );

    const workMode = sanitizeText(
        profile.work_mode ||
        profile.workMode ||
        user.work_mode ||
        user.workMode ||
        ''
    );

    const proofFocus = sanitizeText(
        profile.proof_focus ||
        profile.proofFocus ||
        user.proof_focus ||
        user.proofFocus ||
        ''
    );

    const marketplaceReady =
        profile.marketplace_ready === true ||
        profile.marketplaceReady === true ||
        user.marketplace_ready === true ||
        user.marketplaceReady === true ||
        sanitizeText(
            profile.marketplace_ready ||
            profile.marketplaceReady ||
            user.marketplace_ready ||
            user.marketplaceReady ||
            ''
        ).toLowerCase() === 'yes';

    return {
        id: userId,
        uid: userId,
        user_id: userId,

        email,
        display_name: safeName,
        displayName: safeName,
        fullName: safeName,
        full_name: safeName,
        name: safeName,
        username,

        bio: sanitizeText(profile.bio || user.bio || '').slice(0, 500),
        avatar,
        avatar_url: avatar,
        profilePhoto: avatar,
        photoURL: avatar,
        cover_photo: coverPhoto,
        coverPhoto,

        search_tags: searchTags,
        searchTags,

        role_track: roleTrack,
        roleTrack,

        looking_for: lookingFor,
        lookingFor,

        can_offer: canOffer,
        canOffer,

        availability,

        work_mode: workMode,
        workMode,

        proof_focus: proofFocus,
        proofFocus,

        marketplace_ready: marketplaceReady,
        marketplaceReady,

        verificationBadges: buildYHVerificationBadges(user),
        updatedAt: sanitizeText(profile.updatedAt || user.updatedAt || '')
    };
}

app.get('/api/server-legacy/universe/profile', requireApiUser, async (req, res) => {
    try {
        const userId = sanitizeText(req.user?.id || req.user?.firebaseUid);

        if (!userId) {
            return res.status(401).json({
                success: false,
                message: 'Unauthorized.'
            });
        }

        const userRef = firestore.collection('users').doc(userId);
        const userSnap = await getServerAcademyMemberProfileSupabaseSnapshot(userId, userRef);
        const user = userSnap.exists ? (userSnap.data() || {}) : {};

        const storedProfile = await academyFirestoreRepo
            .getCurrentProfile(userId)
            .catch((error) => {
                console.warn('dashboard self profile stored profile fallback:', error?.message || error);
                return null;
            }) || {};

        const profile = buildDashboardSelfProfilePayload(userId, user, req.user || {}, storedProfile);

        return res.json({
            success: true,
            profile
        });
    } catch (error) {
        console.error('dashboard self profile load error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load profile.'
        });
    }
});

const YH_LIVE_ROOM_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const YH_LIVE_ROOM_AUTO_END_SWEEP_MS = 5 * 60 * 1000;
let yhLiveRoomAutoEndSweepInFlight = false;

function readYHLiveRoomTimestampMs(value = null) {
    if (!value) return 0;

    if (value instanceof Date) {
        const ms = value.getTime();
        return Number.isFinite(ms) ? ms : 0;
    }

    if (typeof value?.toDate === 'function') {
        const ms = value.toDate().getTime();
        return Number.isFinite(ms) ? ms : 0;
    }

    if (Number.isFinite(Number(value?._seconds))) {
        return Number(value._seconds) * 1000;
    }

    const parsed = Date.parse(String(value || '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
}

function getYHLiveRoomStartMs(data = {}) {
    return (
        readYHLiveRoomTimestampMs(data.started_at) ||
        readYHLiveRoomTimestampMs(data.startedAt) ||
        readYHLiveRoomTimestampMs(data.created_at) ||
        readYHLiveRoomTimestampMs(data.createdAt) ||
        readYHLiveRoomTimestampMs(data.created)
    );
}

function isYHLiveRoomExpiredByAge(data = {}, nowMs = Date.now()) {
    const status = sanitizeText(data.status || 'live').toLowerCase();

    if (status !== 'live') return false;

    const startedMs = getYHLiveRoomStartMs(data);
    if (!startedMs) return false;

    return nowMs - startedMs >= YH_LIVE_ROOM_MAX_AGE_MS;
}

function emitYHLiveRoomExpired(roomId) {
    const signalingRoom = getAcademyVoiceSignalingRoom(roomId);
    io.to(signalingRoom).emit('academyVoice:roomEnded', {
        roomId: sanitizeText(roomId),
        reason: 'auto_ended_24h',
        message: 'This live room ended automatically after 24 hours.'
    });
    io.in(signalingRoom).socketsLeave?.(signalingRoom);
}

realtimeSupabaseRepo.onLiveRoomExpired(emitYHLiveRoomExpired);

async function autoEndExpiredYHLiveRooms(reason = 'scheduled') {
    // Local QA only: preserve the original production auto-end behavior.
    if (
        process.env.NODE_ENV === 'development' &&
        process.env.YHU_LOCAL_QA_DISABLE_LIVE_ROOM_AUTO_END === '1'
    ) {
        return { ended: 0, skipped: true };
    }

    if (yhLiveRoomAutoEndSweepInFlight) {
        return { ended: 0, skipped: true };
    }

    yhLiveRoomAutoEndSweepInFlight = true;

    let canonicalEnded = 0;
    try {
        if (reason !== 'api-live-room-request') {
            try {
                canonicalEnded = await realtimeSupabaseRepo.sweepExpiredLiveRooms();
            } catch (error) {
                console.error('Supabase live room expiry sweep error:', error);
            }
        }
        const nowMs = Date.now();
        const endedAt = new Date(nowMs);
        const endedAtIso = endedAt.toISOString();

        const snap = await liveRoomsCol
            .where('status', '==', 'live')
            .limit(250)
            .get();

        const expiredDocs = snap.docs.filter((docSnap) => {
            return isYHLiveRoomExpiredByAge(docSnap.data() || {}, nowMs);
        });

        for (const docSnap of expiredDocs) {
            const roomId = docSnap.id;
            const room = docSnap.data() || {};

            await docSnap.ref.set({
                status: 'ended',
                ended_at: Timestamp.fromDate(endedAt),
                endedAt: endedAtIso,
                updated_at: Timestamp.fromDate(endedAt),
                updatedAt: endedAtIso,
                auto_ended: true,
                autoEnded: true,
                auto_end_reason: '24_hour_limit',
                autoEndReason: '24_hour_limit',
                auto_ended_at: Timestamp.fromDate(endedAt),
                autoEndedAt: endedAtIso,
                ended_by: 'system',
                endedBy: 'system',
                participant_ids: [],
                participant_count: 0
            }, { merge: true });

            emitYHLiveRoomExpired(roomId);

            console.log('[live-room-auto-end] ended expired room:', {
                roomId,
                title: sanitizeText(room.title || ''),
                reason
            });
        }

        return {
            ended: canonicalEnded + expiredDocs.length,
            reason
        };
    } catch (error) {
        console.error('autoEndExpiredYHLiveRooms error:', error);
        return {
            ended: canonicalEnded,
            error: error?.message || String(error || '')
        };
    } finally {
        yhLiveRoomAutoEndSweepInFlight = false;
    }
}

/*
 * Canonical Plaza API gate.
 *
 * Every operational /api/plaza/* route registered after
 * the public application/status routes requires the same
 * approved Plaza access authority.
 *
 * Business Chats do not maintain a second unlock flag:
 * approved Plaza access is the unlock.
 */
app.use(
    '/api/plaza',
    requireApiUser,
    requirePlazaApiAccess
);


app.use('/api/realtime/live-rooms', requireApiUser, async (req, res, next) => {
    await autoEndExpiredYHLiveRooms('api-live-room-request');
    next();
});

autoEndExpiredYHLiveRooms('startup').catch((error) => {
    console.error('live room startup auto-end sweep error:', error);
});

const yhLiveRoomAutoEndTimer = setInterval(() => {
    autoEndExpiredYHLiveRooms('interval').catch((error) => {
        console.error('live room interval auto-end sweep error:', error);
    });
}, YH_LIVE_ROOM_AUTO_END_SWEEP_MS);

if (typeof yhLiveRoomAutoEndTimer.unref === 'function') {
    yhLiveRoomAutoEndTimer.unref();
}

app.get('/api/academy/membership-status', requireApiUser, async (req, res, next) => {
    try {
        const userId = sanitizeText(req.user?.id);

        if (!isLocalSuperdevIdentity({ ...(req.user || {}), id: userId, firebaseUid: userId })) {
            return next();
        }

        const application = buildLocalSuperdevApplicationSnapshot({
            division: 'academy',
            userId,
            identity: req.user
        });

        return res.json({
            success: true,
            hasApplication: true,
            applicationStatus: 'approved',
            hasRoadmapAccess: true,
            canEnterAcademy: true,
            application,
            roadmapApplication: {
                ...application,
                id: 'local-superdev-roadmap-application',
                roadmapStatus: 'approved'
            },
            roadmapApplicationStatus: 'approved',
            member: buildLocalSuperdevMemberSnapshot({
                division: 'academy',
                userId,
                identity: req.user
            }),
            divisionOverride: buildLocalSuperdevDivisionOverride('academy')
        });
    } catch (error) {
        console.error('local superdev academy membership status error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to load local Superdev Academy status.'
        });
    }
});


// Read Stripe proof again before recovering this member's existing badge. Never creates a payment.
app.post('/api/payments/badges/:division/sync-paid-stripe-checkout', requireApiUser, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
        const userId = sanitizeText(req.user?.id);
        const division = normalizeYHVerifiedBadgeDivision(req.params.division);
        const paymentId = typeof req.body?.payment === 'string' ? req.body.payment : '';
        const requestedSession = req.body?.sessionId;
        if (!userId) return res.sendStatus(401);
        if (!division || !/^[a-zA-Z0-9_-]{1,180}$/.test(paymentId) ||
            (requestedSession !== undefined && (typeof requestedSession !== 'string' ||
                !/^cs_(test|live)_[A-Za-z0-9_]{1,200}$/.test(requestedSession)))) return res.sendStatus(400);

        const result = await reconcileCurrentStripeBadgeCheckout({ userId, division, paymentId, requestedSession });
        return result.body ? res.status(result.status).json(result.body) : res.sendStatus(result.status);
    } catch (_) {
        return res.status(503).json({ success: false, message: 'The badge could not be safely synced. Do not pay again.' });
    }
});

async function reconcileCurrentStripeBadgeCheckout(input) {
    return forExistingBillingAccount(input.userId, () => applyCurrentStripeBadgeCheckout(input),
        { status: 410, accountMissing: true });
}

async function applyCurrentStripeBadgeCheckout({ userId, division, paymentId, requestedSession }) {
    const outcome = (status, body = null) => ({ status, body });
    try {
        const read = () => Promise.all([
            paymentLedgerRepo.getPaymentRecordById(paymentId),
            verifiedBadgeSupabaseRepo.getVerifiedBadgeRecord(userId, division).then(row => row ? verifiedBadgeSupabaseRepo.mapVerifiedBadgeRecord(row) : null)
        ]);
        const [payment, badge] = await read();
        if (!payment || payment.id !== paymentId || payment.payerUid !== userId ||
            payment.sourceDivision !== division || payment.sourceFeature !== 'verified_badge' ||
            payment.provider !== 'stripe' || badge?.paymentLedgerId !== paymentId) return outcome(404);

        const billingPlan = payment.metadata?.billingPlan || 'monthly';
        if (!['monthly', 'one_time', 'lifetime'].includes(billingPlan)) return outcome(409);
        const matchesCheckoutEntitlement = (entitlement, proof) => {
            if (!isEntitlementActive(entitlement) || entitlement.provider !== 'stripe' ||
                entitlement.paymentLedgerId !== paymentId ||
                normalizeYHBadgeBillingPlan(entitlement.billingPlan || 'monthly') !== billingPlan) return false;
            if (billingPlan === 'monthly') return entitlement.providerSubscriptionId === proof.subscriptionId;
            return !entitlement.providerSubscriptionId &&
                [proof.sessionId, proof.paymentIntentId].includes(entitlement.providerPaymentId);
        };
        const matchesExpiry = (entitlement, proof) => billingPlan === 'lifetime'
            ? !entitlement.expiresAt
            : Date.parse(entitlement.expiresAt) === Date.parse(proof.expiresAt);
        const isTerminalPayment = (status) => ['cancelled', 'canceled', 'expired', 'failed', 'refunded', 'disputed', 'revoked'].includes(status);

        // The webhook may have already replaced the session reference with a Stripe subscription or intent.
        // Use the saved session only if it is bound to that same active Stripe subscription.
        const checkoutSessionFor = (record, entitlement) => {
            const reference = record?.providerPaymentId || '';
            if (reference.startsWith('cs_')) return reference;
            if (reference.startsWith('sub_') && isEntitlementActive(entitlement) &&
                entitlement.provider === 'stripe' && entitlement.providerSubscriptionId === reference &&
                record.metadata?.stripeSubscriptionId === reference) return record.metadata?.stripeCheckoutSessionId;
            if (billingPlan !== 'monthly' && reference.startsWith('pi_') &&
                record.metadata?.stripePaymentIntentId === reference) return record.metadata?.stripeCheckoutSessionId;
            return '';
        };
        if (isTerminalPayment(payment.status)) return outcome(409);
        const sessionId = checkoutSessionFor(payment, badge);
        if (!sessionId || (requestedSession && requestedSession !== sessionId)) {
            return outcome(409, { success: false, message: 'This checkout is no longer the current badge payment.' });
        }
        const verified = await verifyStripeBadgeCheckout({
            stripe: getStripeClient(), payment: { ...payment, providerPaymentId: sessionId }, userId, division, billingPlan,
            live: process.env.NODE_ENV === 'production'
        });
        const [latestPayment, latestBadge] = await read();
        if (!latestPayment || checkoutSessionFor(latestPayment, latestBadge) !== verified.sessionId ||
            latestPayment.payerUid !== userId || latestPayment.provider !== 'stripe' ||
            latestPayment.sourceDivision !== division || latestPayment.sourceFeature !== 'verified_badge' ||
            isTerminalPayment(latestPayment.status) || (latestPayment.metadata?.billingPlan || 'monthly') !== billingPlan ||
            latestBadge?.paymentLedgerId !== paymentId) {
            return outcome(409, { success: false, message: 'This checkout is no longer the current badge payment.' });
        }
        const postVerifiedPayment = () => paymentLedgerRepo.recordVerifiedStripeBadgeCheckoutPayment({
            payment: latestPayment, proof: verified
        });
        if (matchesCheckoutEntitlement(latestBadge, verified)) {
            await postVerifiedPayment();
            if (billingPlan === 'lifetime') return outcome(200, { success: true, active: true, expiresAt: '' });
            // Never extend access past the period Stripe verified on this return.
            const savedExpiry = Date.parse(latestBadge.expiresAt);
            const expiresAt = Number.isFinite(savedExpiry)
                ? new Date(Math.min(savedExpiry, Date.parse(verified.expiresAt))).toISOString()
                : verified.expiresAt;
            return outcome(200, { success: true, active: true, expiresAt });
        }
        if (!['pending_payment', 'checkout_started'].includes(latestBadge.status)) {
            return outcome(409, { success: false, message: 'This badge needs separate review before it can be synced.' });
        }

        const plan = getYHVerifiedBadgePlan(division);
        const badgePayload = buildActiveYHVerifiedBadgePayload(plan, latestPayment, {
            provider: 'stripe', providerPaymentId: verified.sessionId, providerSubscriptionId: verified.subscriptionId,
            billingPlan, expiresAt: verified.expiresAt, verifiedBy: 'stripe-checkout-reconciliation'
        });
        const ref = firestore.collection('users').doc(userId);
        const reconciledBadge = await firestore.runTransaction(async tx => {
            const snap = await tx.get(ref);
            const current = snap.exists ? snap.data()?.verificationBadges?.[division] : null;
            const pendingCurrentCheckout = ['pending_payment', 'checkout_started'].includes(current?.status) &&
                current?.provider === 'stripe' && (current.providerPaymentId === verified.sessionId ||
                    // Older pending badge records did not copy the checkout session from the ledger.
                    (!current.providerPaymentId && current.providerStatus === 'checkout_session_created' && !requestedSession));
            const recoveredCheckout = matchesCheckoutEntitlement(current, verified) && matchesExpiry(current, verified);
            if (current?.paymentLedgerId !== paymentId || (!pendingCurrentCheckout && !recoveredCheckout)) {
                throw Object.assign(new Error('The account badge changed during verification.'), { statusCode: 409 });
            }
            if (recoveredCheckout) return current;
            tx.set(ref, { verificationBadges: { [division]: badgePayload }, updatedAt: new Date().toISOString() }, { merge: true });
            return badgePayload;
        });
        await syncServerYhuUserToSupabase(ref, 'payment:stripe-checkout-reconciliation');
        await syncYHVerifiedBadgeStatusToSupabase({
            userId, userEmail: sanitizeText(latestPayment.payerEmail), userName: sanitizeText(latestPayment.payerName),
            division, badge: reconciledBadge
        });
        const savedRow = await verifiedBadgeSupabaseRepo.getVerifiedBadgeRecord(userId, division);
        const saved = savedRow ? verifiedBadgeSupabaseRepo.mapVerifiedBadgeRecord(savedRow) : null;
        if (!matchesCheckoutEntitlement(saved, verified) || !matchesExpiry(saved, verified)) {
            return outcome(503, { success: false, message: 'Stripe is verified, but YHU has not finished syncing this badge.' });
        }
        await postVerifiedPayment();
        return outcome(200, { success: true, active: true, expiresAt: verified.expiresAt });
    } catch (error) {
        if (error?.statusCode === 409) return outcome(409, { success: false, message: error.message });
        return outcome(503, { success: false, message: 'The badge could not be safely synced. Do not pay again.' });
    }
}

app.use('/api', apiRoutes);

app.post('/api/realtime/live-rooms/:roomId/join', requireApiUser, async (req, res) => {
    try {
        const room = await realtimeSupabaseRepo.joinLiveRoom({
            userId: req.user.id,
            roomId: req.params.roomId
        });

        const userId = sanitizeText(req.user.id);
        return res.json({
            success: true,
            room,
            viewerCanEnd: Boolean(userId && userId === room.host_user_id)
        });
    } catch (error) {
        console.error('join live room error:', error);
        return res.status(400).json({
            success: false,
            message: error?.message || 'Failed to join live room.'
        });
    }
});

app.post('/api/realtime/live-rooms/:roomId/leave', requireApiUser, async (req, res) => {
    try {
        const room = await realtimeSupabaseRepo.leaveLiveRoom({
            userId: req.user.id,
            roomId: req.params.roomId
        });

        return res.json({
            success: true,
            room
        });
    } catch (error) {
        console.error('leave live room error:', error);
        return res.status(400).json({
            success: false,
            message: error?.message || 'Failed to leave live room.'
        });
    }
});

app.post('/api/realtime/live-rooms/:roomId/end', requireApiUser, async (req, res) => {
    try {
        const room = await realtimeSupabaseRepo.endLiveRoom({
            userId: req.user.id,
            roomId: req.params.roomId
        });

        const signalingRoom = getAcademyVoiceSignalingRoom(req.params.roomId);

        io.to(signalingRoom).emit('academyVoice:roomEnded', {
            roomId: sanitizeText(req.params.roomId)
        });

        if (typeof io.in(signalingRoom).socketsLeave === 'function') {
            io.in(signalingRoom).socketsLeave(signalingRoom);
        }

        return res.json({
            success: true,
            room
        });
    } catch (error) {
        console.error('end live room error:', error);
        return res.status(400).json({
            success: false,
            message: error?.message || 'Failed to end live room.'
        });
    }
});
startAiNurtureWorker();

// --- START SERVER ---
const PORT = process.env.PORT || 3000;
async function startYhuHttpServer() {
    if (process.env.YHU_AUTH_NEW_RUNTIME === 'pilot') {
        if (process.env.YHU_FENCE_LEGACY_IDENTIFIERS !== '1') throw new Error('YHU pilot fence is not on.');
        const handlers = require('./controllers/authControllers');
        const { installYhuPilot } = require('./backend/services/yhuInstallPilot.cjs');
        const ca = fs.readFileSync(path.join(__dirname,'config/yhu-supabase-prod-ca.crt'),'utf8');
        const disconnect = uid => io.in('yhu-sealed-session:' + uid).disconnectSockets(true);
        app.locals.yhuRevokeSealedSockets = disconnect;
        await installYhuPilot(app, {
            ca, handlers,
            referrals: {doc() {throw new Error('Legacy referral ledger is unavailable for sealed accounts.');}},
            users:yhuUsersSupabaseRepo, profiles:academyMemberProfileSupabaseRepo,
            academy:require('./backend/repositories/academySupabaseRepo'), mirror:yhuSupabaseMirrorRepo,
            clearAuthCookie:res=>res.setHeader('Set-Cookie',buildExpiredServerAuthCookie()),
            onRevoked:disconnect,
            runPendingErasure:(uid,run)=>runWithAccountBillingLock({firestore,uid,run}),
            deleteVerifiedBadges:async uid=>{
                await verifiedBadgeSupabaseRepo.deleteVerifiedBadgeRecord(uid,'academy');
                await verifiedBadgeSupabaseRepo.deleteVerifiedBadgeRecord(uid,'federation');
            }
        });
        console.info('[YHU auth] private pilot runtime installed');
    }
    server.listen(PORT, () => {
        const squadXpDeliveryWorker = createSquadXpDeliveryWorker({
            client: yhuSupabaseAdmin,
            award: recordVerifiedDivisionSquadMission
        });
        const drainSquadXpDelivery = () => {
            void squadXpDeliveryWorker.drain().catch(() => console.warn('[squad-xp-delivery] worker unavailable'));
        };
        const squadXpDeliveryTimer = setInterval(drainSquadXpDelivery, 60000);
        squadXpDeliveryTimer.unref();
        drainSquadXpDelivery();

        console.log(`🚀 YH Server is running! Open http://localhost:${PORT} in your browser.`);
    });
}
startYhuHttpServer().catch(() => {
    console.error('[YHU auth] startup preflight failed');
    process.exit(1);
});
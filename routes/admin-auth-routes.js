const path = require('path');
const crypto = require('crypto');
const express = require('express');
const { Timestamp } = require('firebase-admin/firestore');
const { firestore } = require('../config/firebaseAdmin');
const { yhuSupabaseAdmin } = require('../config/supabaseAdmin');
const academyFirestoreRepo = require('../backend/repositories/academyFirestoreRepo');
const { recordVerifiedDivisionSquadMission } = require('../academyControllers');
const academyLeadSupabaseRepo = require('../backend/repositories/academyLeadSupabaseRepo');
const adminBroadcastSupabaseRepo = require('../backend/repositories/adminBroadcastSupabaseRepo');
const universeCollectionMirrorRepo = require('../backend/repositories/universeCollectionMirrorRepo');
const paymentLedgerRepo = require('../backend/repositories/paymentLedgerRepo');
const plazaPatronSupabaseRepo = require('../backend/repositories/plazaPatronSupabaseRepo');
const verifiedBadgeSupabaseRepo = require('../backend/repositories/verifiedBadgeSupabaseRepo');
const adminPlazaSupabaseRepo = require('../backend/repositories/adminPlazaSupabaseRepo');
const adminPlazaSupabaseWriteRepo = require('../backend/repositories/adminPlazaSupabaseWriteRepo');
const adminPatronApplicationsSupabaseRepo = require('../backend/repositories/adminPatronApplicationsSupabaseRepo');
const federationConnectSupabaseRepo = require('../backend/repositories/federationConnectSupabaseRepo');
const { formatFederationOpportunityTitle } = require('../backend/services/yhuFederationCopy');
const { sendSystemMail } = require('../controllers/authControllers');
const academyMemberProfileSupabaseRepo = require('../backend/repositories/academyMemberProfileSupabaseRepo');
const yhuUsersSupabaseRepo = require('../backend/repositories/yhuUsersSupabaseRepo');
const userNotificationsSupabaseRepo = require('../backend/repositories/userNotificationsSupabaseRepo');
const adminOperationalSettingsSupabaseRepo = require('../backend/repositories/adminOperationalSettingsSupabaseRepo');
const adminSupportTicketsSupabaseRepo = require('../backend/repositories/adminSupportTicketsSupabaseRepo');

const ADMIN_SESSION_COOKIE = 'yh_admin_session';
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const ADMIN_SESSION_COLLECTION = 'yhAdminSessions';

function escapeEmailHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderAcademyApprovalEmail({ name = 'Member' } = {}) {
  const safeName = escapeEmailHtml(name || 'Member');

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Academy Application Approved</title>
</head>
<body style="margin:0; padding:0; background:#030712; font-family:Arial, Helvetica, sans-serif; color:#e5eef8;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="width:100%; background:#030712; border-collapse:collapse;">
    <tr>
      <td align="center" style="padding:28px 14px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:660px; width:100%; border-collapse:collapse;">
          <tr>
            <td style="background:#06111f; border:1px solid #16324c; border-radius:20px 20px 0 0; padding:16px 20px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                <tr>
                  <td align="left" valign="middle" style="width:52px;">
                    <img
                      src="https://younghustlersuniverse.com/images/logo.png"
                      alt="YH Universe"
                      width="40"
                      height="40"
                      style="display:block; width:40px; height:40px; border:0;"
                    />
                  </td>
                  <td style="padding-left:12px;">
                    <div style="font-size:14px; line-height:1.2; color:#ffffff; font-weight:800; letter-spacing:0.5px;">
                      Young Hustlers Universe
                    </div>
                    <div style="font-size:11px; line-height:1.4; color:#8fa4bf; text-transform:uppercase; letter-spacing:1.6px;">
                      Academy Review Update
                    </div>
                  </td>
                  <td align="right" valign="middle">
                    <div style="display:inline-block; padding:7px 12px; border-radius:999px; border:1px solid rgba(16,185,129,0.35); background:rgba(16,185,129,0.12); color:#34d399; font-size:11px; font-weight:700; letter-spacing:1.2px; text-transform:uppercase;">
                      Approved
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="background:#08111f; border-left:1px solid #16324c; border-right:1px solid #16324c; padding:0;">
              <div style="height:4px; line-height:4px; font-size:0; background:#0ea5e9;">&nbsp;</div>
            </td>
          </tr>

          <tr>
            <td style="background:#070d18; border:1px solid #16324c; border-top:0; border-radius:0 0 20px 20px; padding:36px 26px 24px 26px;">
              <h1 style="margin:0 0 14px 0; font-size:30px; line-height:1.2; color:#ffffff; font-weight:800; text-align:center;">
                Your Academy application is approved
              </h1>

              <p style="margin:0 0 18px 0; font-size:15px; line-height:1.8; color:#9fb0c8; text-align:center;">
                Hello ${safeName},
              </p>

              <p style="margin:0 0 18px 0; font-size:15px; line-height:1.8; color:#9fb0c8; text-align:center;">
                Your application to join the Academy inside YH Universe has been approved.
              </p>

              <p style="margin:0 0 18px 0; font-size:15px; line-height:1.8; color:#9fb0c8; text-align:center;">
                You can now return to your dashboard and enter the Academy.
              </p>

              <div style="margin:24px auto 22px auto; max-width:360px; background:#030712; border:1px solid #1c567f; border-radius:18px; padding:16px 18px; text-align:center;">
                <div style="font-size:11px; line-height:1.4; color:#7dd3fc; letter-spacing:1.8px; text-transform:uppercase; font-weight:700; padding-bottom:8px;">
                  Next step
                </div>
                <div style="font-size:18px; line-height:1.5; color:#e5eef8; font-weight:700;">
                  Log in and click “Enter the Academy”
                </div>
              </div>

              <div style="text-align:center; margin:0 auto 22px auto;">
                <a
                  href="https://younghustlersuniverse.com/"
                  style="display:inline-block; background:#0ea5e9; color:#ffffff; text-decoration:none; font-size:14px; line-height:1.4; font-weight:800; padding:13px 22px; border-radius:999px;"
                >
                  Open Young Hustlers Universe
                </a>
                <div style="font-size:12px; line-height:1.7; color:#7f92ab; margin-top:10px;">
                  younghustlersuniverse.com
                </div>
              </div>

              <p style="margin:0; font-size:13px; line-height:1.8; color:#7f92ab; text-align:center;">
                If this message was unexpected, contact support at support@younghustlers.net
              </p>
            </td>
          </tr>

          <tr>
            <td align="center" style="padding-top:16px;">
              <p style="margin:0; font-size:12px; line-height:1.8; color:#667892;">
                © YH Universe. Built for ambitious people, structured for scale.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

function safeEqualString(a, b) {
  const aBuf = Buffer.from(String(a || ''), 'utf8');
  const bBuf = Buffer.from(String(b || ''), 'utf8');

  if (aBuf.length !== bBuf.length) return false;

  return crypto.timingSafeEqual(aBuf, bBuf);
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const out = {};

  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;

    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();

    if (!key) return;

    try {
      out[key] = decodeURIComponent(value);
    } catch (_) {
      out[key] = value;
    }
  });

  return out;
}

function createPasswordHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const raw = String(storedHash || '');
  const [salt, hash] = raw.split(':');

  if (!salt || !hash) return false;

  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return safeEqualString(derived, hash);
}

function getEnvConfig() {
  return {
    username: String(process.env.ADMIN_USERNAME || '').trim(),
    passwordHash: String(process.env.ADMIN_PASSWORD_HASH || '').trim(),
    secureCookies: process.env.NODE_ENV === 'production'
  };
}

function setSessionCookie(res, sessionId, secureCookies) {
  const parts = [
    `${ADMIN_SESSION_COOKIE}=${encodeURIComponent(sessionId)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${Math.floor(ADMIN_SESSION_TTL_MS / 1000)}`
  ];

  if (secureCookies) parts.push('Secure');

  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, secureCookies) {
  const parts = [
    `${ADMIN_SESSION_COOKIE}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    'Max-Age=0'
  ];

  if (secureCookies) parts.push('Secure');

  res.setHeader('Set-Cookie', parts.join('; '));
}

function getAdminSessionDocRef(sessionId = '') {
  const cleanSessionId = String(sessionId || '').trim();
  if (!cleanSessionId) return null;

  const sessionHash = crypto
    .createHash('sha256')
    .update(cleanSessionId, 'utf8')
    .digest('hex');

  return firestore
    .collection(ADMIN_SESSION_COLLECTION)
    .doc(sessionHash);
}

function adminSessionTimeToMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === 'function') return value.toMillis();

  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

async function createAdminSession({ username = '', role = 'Super Admin' } = {}) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  const nowMs = Date.now();
  const expiresAtMs = nowMs + ADMIN_SESSION_TTL_MS;
  const sessionRef = getAdminSessionDocRef(sessionId);

  await sessionRef.set({
    username: String(username || '').trim(),
    role: String(role || 'Super Admin').trim() || 'Super Admin',
    createdAt: Timestamp.fromMillis(nowMs),
    updatedAt: Timestamp.fromMillis(nowMs),
    expiresAt: Timestamp.fromMillis(expiresAtMs)
  });

  return {
    id: sessionId,
    username: String(username || '').trim(),
    role: String(role || 'Super Admin').trim() || 'Super Admin',
    createdAt: nowMs,
    expiresAt: expiresAtMs
  };
}

async function readSessionFromRequest(req) {
  const cookies = parseCookies(req);
  const sessionId = cookies[ADMIN_SESSION_COOKIE];

  if (!sessionId) return null;

  const sessionRef = getAdminSessionDocRef(sessionId);
  if (!sessionRef) return null;

  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) return null;

  const session = sessionSnap.data() || {};
  const expiresAt = adminSessionTimeToMillis(session.expiresAt);

  if (!expiresAt || Date.now() > expiresAt) {
    await sessionRef.delete().catch(() => null);
    return null;
  }

  return {
    id: sessionId,
    username: String(session.username || '').trim(),
    role: String(session.role || 'Super Admin').trim() || 'Super Admin',
    createdAt: adminSessionTimeToMillis(session.createdAt),
    expiresAt
  };
}

async function refreshAdminSession(session = {}) {
  const sessionId = String(session.id || '').trim();
  const sessionRef = getAdminSessionDocRef(sessionId);

  if (!sessionRef) return null;

  const nowMs = Date.now();
  const expiresAtMs = nowMs + ADMIN_SESSION_TTL_MS;

  await sessionRef.set({
    username: String(session.username || '').trim(),
    role: String(session.role || 'Super Admin').trim() || 'Super Admin',
    updatedAt: Timestamp.fromMillis(nowMs),
    expiresAt: Timestamp.fromMillis(expiresAtMs)
  }, { merge: true });

  return {
    ...session,
    expiresAt: expiresAtMs
  };
}

async function deleteAdminSession(sessionId = '') {
  const sessionRef = getAdminSessionDocRef(sessionId);
  if (!sessionRef) return;

  await sessionRef.delete();
}

function createAdminRouters(options = {}) {
  const onMaintenanceModeChanged =
    typeof options.onMaintenanceModeChanged === 'function'
      ? options.onMaintenanceModeChanged
      : null;

  const adminRouteKey =
    String(
      process.env.ADMIN_ROUTE_KEY || ''
    ).trim();

  if (
    !/^[A-Za-z0-9_-]{32,128}$/.test(
      adminRouteKey
    )
  ) {
    throw new Error(
      'ADMIN_ROUTE_KEY is missing or invalid. Use a 32-128 character URL-safe secret.'
    );
  }

  const adminLoginPath =
    `/admin/${adminRouteKey}/login`;

  const adminPanelPath =
    `/admin/${adminRouteKey}/panel`;

  const adminLoginApiPath =
    `/api/admin/${adminRouteKey}/login`;

  const adminSessionApiPath =
    `/api/admin/${adminRouteKey}/session`;

  const pageRouter = express.Router();
  const apiRouter = express.Router();

  apiRouter.use(express.json());

async function requireAdminSession(req, res, next) {
  const env = getEnvConfig();

  try {
    const session = await readSessionFromRequest(req);

    if (!session) {
      clearSessionCookie(res, env.secureCookies);

      return res.status(401).json({
        success: false,
        message: 'No active admin session.'
      });
    }

    const refreshedSession = await refreshAdminSession(session);

    if (!refreshedSession) {
      clearSessionCookie(res, env.secureCookies);

      return res.status(401).json({
        success: false,
        message: 'No active admin session.'
      });
    }

    setSessionCookie(res, session.id, env.secureCookies);

    req.adminSession = refreshedSession;
    return next();
  } catch (error) {
    console.error('Admin session validation error:', error);

    return res.status(503).json({
      success: false,
      message: 'Admin session service is temporarily unavailable.'
    });
  }
}

function toIso(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return value || null;
}

function cleanText(value, fallback = '') {
  if (value === null || value === undefined) return fallback;
  return String(value).trim();
}

function toNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

const UNIVERSE_REFERRAL_LEDGER_COLLECTION = 'universeReferralLedger';
const UNIVERSE_REFERRAL_REWARD_AMOUNT = Number(process.env.UNIVERSE_REFERRAL_REWARD_AMOUNT || 5.60);
const UNIVERSE_REFERRAL_REWARD_CURRENCY = cleanText(process.env.UNIVERSE_REFERRAL_REWARD_CURRENCY || 'USD').toUpperCase() || 'USD';

function normalizeUniverseReferralQualificationDivision(value = '') {
  const raw = cleanText(value).toLowerCase();

  if (raw === 'academyapplication' || raw === 'academy' || raw.includes('academy')) return 'academy';
  if (raw === 'plazaapplication' || raw === 'plaza' || raw === 'plazas' || raw.includes('plaza')) return 'plaza';
  if (raw === 'plazapatronapplication' || raw.includes('patron')) return 'plaza';
  if (raw === 'federationapplication' || raw === 'federation' || raw.includes('federation')) return 'federation';

  return 'universe';
}

async function qualifyUniverseReferralRewardForUser({
  referredUid = '',
  qualifiedDivision = 'universe',
  approvedBy = 'admin',
  approvalSource = 'admin_review'
} = {}) {
  const cleanReferredUid = cleanText(referredUid);
  const cleanQualifiedDivision = normalizeUniverseReferralQualificationDivision(qualifiedDivision);

  if (!cleanReferredUid) {
    return null;
  }

  const referredUserRef = firestore.collection('users').doc(cleanReferredUid);
  const referredUserSnap = await referredUserRef.get();

  if (!referredUserSnap.exists) {
    return null;
  }

  const referredUser = referredUserSnap.data() || {};
  const referredBy = referredUser.referredBy && typeof referredUser.referredBy === 'object'
    ? referredUser.referredBy
    : {};

  const referrerUid = cleanText(referredBy.referrerUid);
  const referralCode = cleanText(referredBy.code || referredBy.referralCode);

  if (!referrerUid || referrerUid === cleanReferredUid) {
    return null;
  }

  const ledgerId = `universe_ref_${referrerUid}_${cleanReferredUid}`;
  const ledgerRef = firestore.collection(UNIVERSE_REFERRAL_LEDGER_COLLECTION).doc(ledgerId);
  const ledgerSnap = await ledgerRef.get();
  const existingLedger = ledgerSnap.exists ? (ledgerSnap.data() || {}) : {};

  const existingRewardStatus = cleanText(existingLedger.rewardStatus).toLowerCase();
  const existingStatus = cleanText(existingLedger.status).toLowerCase();
  const existingPayoutRecordId = cleanText(existingLedger.payoutRecordId);

  if (
    existingRewardStatus === 'created' ||
    existingStatus === 'reward_created' ||
    existingPayoutRecordId
  ) {
    return {
      ledgerId,
      payoutRecordId: existingPayoutRecordId,
      alreadyRewarded: true,
      status: existingStatus || 'reward_created'
    };
  }

  const referrerSnap = await firestore.collection('users').doc(referrerUid).get();

  if (!referrerSnap.exists) {
    await ledgerRef.set({
      status: 'rejected',
      rewardStatus: 'rejected',
      rejectionReason: 'Referrer user not found during qualification.',
      updatedAt: new Date().toISOString()
    }, { merge: true });

    return null;
  }

  const referrer = referrerSnap.data() || {};
  const rewardAmount = Math.max(0, toNumber(existingLedger.rewardAmount, UNIVERSE_REFERRAL_REWARD_AMOUNT));
  const currency = cleanText(existingLedger.currency || UNIVERSE_REFERRAL_REWARD_CURRENCY).toUpperCase() || 'USD';

  if (!rewardAmount) {
    return null;
  }

  const payoutRecordId = `universe_referral_${referrerUid}_${cleanReferredUid}`
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .slice(0, 220);

  const nowIso = new Date().toISOString();

  await ledgerRef.set({
    referrerUid,
    referrerEmail: cleanText(existingLedger.referrerEmail || referredBy.referrerEmail || referrer.email).toLowerCase(),
    referrerName: cleanText(existingLedger.referrerName || referredBy.referrerName || referrer.fullName || referrer.name || referrer.displayName || referrer.username || 'YH Member'),
    referrerUsername: cleanText(existingLedger.referrerUsername || referredBy.referrerUsername || referrer.username),

    referredUid: cleanReferredUid,
    referredEmail: cleanText(existingLedger.referredEmail || referredUser.email).toLowerCase(),
    referredName: cleanText(existingLedger.referredName || referredUser.fullName || referredUser.name || referredUser.displayName || referredUser.username || 'Referred Member'),
    referredUsername: cleanText(existingLedger.referredUsername || referredUser.username),

    referralCode,
    source: 'universe',
    sourceDivision: 'universe',

    status: 'qualified',
    rewardStatus: 'qualified',
    qualifiedDivision: cleanQualifiedDivision,
    rewardAmount,
    currency,

    qualifiedAt: nowIso,
    qualifiedBy: cleanText(approvedBy || 'admin'),
    approvalSource: cleanText(approvalSource || 'admin_review'),
    updatedAt: nowIso
  }, { merge: true });

  const payout = await paymentLedgerRepo.createPayoutRequest({
    id: payoutRecordId,
    receiverUid: referrerUid,
    receiverEmail: cleanText(existingLedger.referrerEmail || referredBy.referrerEmail || referrer.email).toLowerCase(),
    receiverName: cleanText(existingLedger.referrerName || referredBy.referrerName || referrer.fullName || referrer.name || referrer.displayName || referrer.username || 'YH Member'),

    sourceDivision: 'universe',
    sourceFeature: 'paid_referral',
    sourceRecordId: ledgerId,
    sourcePaymentId: ledgerId,

    method: 'manual',
    provider: 'manual',
    providerStatus: 'earned',

    amount: rewardAmount,
    currency,
    status: 'approved',
    adminNote: 'Universe referral reward created automatically after referred member approval.',

    metadata: {
      rewardType: 'universe_paid_referral',
      referralLedgerId: ledgerId,
      referralCode,
      referredUid: cleanReferredUid,
      referredEmail: cleanText(existingLedger.referredEmail || referredUser.email).toLowerCase(),
      referredName: cleanText(existingLedger.referredName || referredUser.fullName || referredUser.name || referredUser.displayName || referredUser.username || 'Referred Member'),
      qualifiedDivision: cleanQualifiedDivision,
      approvalSource: cleanText(approvalSource || 'admin_review'),
      approvedBy: cleanText(approvedBy || 'admin'),
      rewardRule: 'first_approved_universe_division'
    }
  });

  await ledgerRef.set({
    status: 'reward_created',
    rewardStatus: 'created',
    payoutRecordId: payout.id,
    rewardCreatedAt: nowIso,
    updatedAt: nowIso
  }, { merge: true });

  await referredUserRef.set({
    referredBy: {
      ...referredBy,
      rewardStatus: 'created',
      referralLedgerId: ledgerId,
      referralPayoutRecordId: payout.id,
      qualifiedDivision: cleanQualifiedDivision,
      qualifiedAt: nowIso
    },
    updatedAt: nowIso
  }, { merge: true });

  await firestore.collection('users').doc(referrerUid).set({
    universeReferralStats: {
      lastQualifiedAt: nowIso,
      lastPayoutRecordId: payout.id,
      lastRewardAmount: rewardAmount,
      currency
    },
    updatedAt: nowIso
  }, { merge: true });

  await appendAdminEconomyNotificationToUser(referrerUid, {
    id: `universe_referral_reward_${payout.id}`,
    title: 'Universe referral reward earned',
    text: `Your referral became active in ${cleanQualifiedDivision}. ${currency} ${rewardAmount.toFixed(2)} has been added to your wallet ledger.`,
    target: 'wallet',
    targetId: payout.id,
    color: 'var(--green)',
    avatarStr: 'YH',
    sourceDivision: 'universe',
    amount: rewardAmount,
    currency
  }).catch(() => null);

  return {
    ledgerId,
    payoutRecordId: payout.id,
    payout,
    alreadyRewarded: false,
    status: 'reward_created'
  };
}

function normalizeAdminNetworkScopeList(values = []) {
  const source = Array.isArray(values) ? values : [values];

  return Array.from(
    new Set(
      source
        .map((value) => cleanText(value).toLowerCase())
        .filter(Boolean)
        .filter((value) => ['academy', 'federation', 'plazas'].includes(value))
    )
  );
}

function normalizeAdminStrategicValue(value = '') {
  const raw = cleanText(value).toLowerCase();

  const allowed = new Set([
    'standard',
    'watch',
    'medium',
    'high',
    'strategic'
  ]);

  return allowed.has(raw) ? raw : 'standard';
}
function normalizeAdminLeadSaleStatus(value = '', saleEnabled = false, buyerPriceAmount = 0) {
  const raw = cleanText(value).toLowerCase();

  const allowed = new Set([
    'not_listed',
    'pending_admin_review',
    'listed',
    'paused'
  ]);

  if (!saleEnabled || Number(buyerPriceAmount || 0) <= 0) {
    return 'not_listed';
  }

  return allowed.has(raw) ? raw : 'listed';
}

function normalizeAdminLeadSaleReviewStatus(value = '', saleEnabled = false, buyerPriceAmount = 0) {
  const raw = cleanText(value).toLowerCase();

  const allowed = new Set([
    'not_listed',
    'pending_admin_review',
    'approved',
    'rejected'
  ]);

  if (!saleEnabled || Number(buyerPriceAmount || 0) <= 0) {
    return 'not_listed';
  }

  return allowed.has(raw) ? raw : 'approved';
}

function hasAdminLeadPricingPatch(body = {}) {
  return [
    'sellerPriceAmount',
    'currency',
    'universeCommissionRate',
    'saleEnabled',
    'saleStatus',
    'saleReviewStatus'
  ].some((key) => Object.prototype.hasOwnProperty.call(body, key));
}

function normalizeAdminLeadPricingPatch(body = {}, existingLead = {}) {
  if (!hasAdminLeadPricingPatch(body)) return {};

  const sellerPriceAmount = Math.max(
    0,
    toNumber(
      Object.prototype.hasOwnProperty.call(body, 'sellerPriceAmount')
        ? body.sellerPriceAmount
        : existingLead.sellerPriceAmount,
      0
    )
  );

  const currency = cleanText(
    Object.prototype.hasOwnProperty.call(body, 'currency')
      ? body.currency
      : existingLead.currency || 'USD'
  ).toUpperCase() || 'USD';

  const universeCommissionRate = Math.max(
    0,
    Math.min(
      100,
      toNumber(
        Object.prototype.hasOwnProperty.call(body, 'universeCommissionRate')
          ? body.universeCommissionRate
          : existingLead.universeCommissionRate,
        20
      )
    )
  );

  const universeCommissionAmount = sellerPriceAmount > 0
    ? Number(((sellerPriceAmount * universeCommissionRate) / 100).toFixed(2))
    : 0;

  const buyerPriceAmount = Number((sellerPriceAmount + universeCommissionAmount).toFixed(2));

  const saleEnabled = Object.prototype.hasOwnProperty.call(body, 'saleEnabled')
    ? body.saleEnabled === true || cleanText(body.saleEnabled).toLowerCase() === 'true'
    : existingLead.saleEnabled === true;

  const saleStatus = normalizeAdminLeadSaleStatus(
    Object.prototype.hasOwnProperty.call(body, 'saleStatus')
      ? body.saleStatus
      : existingLead.saleStatus,
    saleEnabled,
    buyerPriceAmount
  );

  const saleReviewStatus = normalizeAdminLeadSaleReviewStatus(
    Object.prototype.hasOwnProperty.call(body, 'saleReviewStatus')
      ? body.saleReviewStatus
      : existingLead.saleReviewStatus,
    saleEnabled,
    buyerPriceAmount
  );

  return {
    sellerPriceAmount,
    currency,
    universeCommissionRate,
    universeCommissionAmount,
    buyerPriceAmount,
    saleEnabled,
    saleStatus,
    saleReviewStatus,
    federationListingStatus: saleStatus === 'listed' ? 'listed' : saleStatus
  };
}
function buildNextLeadMissionAccessScopes(existingLead = {}, patch = {}) {
  const existingScopes = normalizeAdminNetworkScopeList(
    existingLead.accessScopes ||
    existingLead.networkScopes ||
    []
  );

  const scopes = new Set(existingScopes.length ? existingScopes : ['academy']);
  scopes.add('academy');

  const nextFederationReady =
    Object.prototype.hasOwnProperty.call(patch, 'federationReady')
      ? patch.federationReady === true
      : existingLead.federationReady === true || scopes.has('federation');

  const nextPlazaReady =
    Object.prototype.hasOwnProperty.call(patch, 'plazaReady')
      ? patch.plazaReady === true
      : existingLead.plazaReady === true || scopes.has('plazas');

  if (nextFederationReady) scopes.add('federation');
  else scopes.delete('federation');

  if (nextPlazaReady) scopes.add('plazas');
  else scopes.delete('plazas');

  return {
    accessScopes: Array.from(scopes),
    federationReady: nextFederationReady,
    plazaReady: nextPlazaReady
  };
}

function normalizeStringList(value) {
  const source = Array.isArray(value) ? value : [value];
  return Array.from(
    new Set(
      source
        .map((item) => cleanText(item).toLowerCase())
        .filter(Boolean)
    )
  );
}

function buildAdminLeadMissionProjection(lead = {}, member = {}, payouts = [], deals = []) {
  const leadId = cleanText(lead.id);
  const relatedPayouts = payouts.filter((item) => cleanText(item.leadId) === leadId);
  const relatedDeals = deals.filter((item) => cleanText(item.leadId) === leadId);

  const accessScopes = normalizeStringList([
    ...(Array.isArray(lead.accessScopes) ? lead.accessScopes : []),
    ...(Array.isArray(lead.networkScopes) ? lead.networkScopes : []),
    'academy',
    lead.federationReady === true ? 'federation' : '',
    lead.plazaReady === true ? 'plazas' : ''
  ]);

  const approvedPayoutTotal = relatedPayouts.reduce((sum, item) => {
    const status = cleanText(item.status).toLowerCase();
    if (status === 'approved' || status === 'paid') {
      return sum + toNumber(item.amount, 0);
    }
    return sum;
  }, 0);

  const grossDealTotal = relatedDeals.reduce((sum, item) => {
    return sum + toNumber(item.grossValue, 0);
  }, 0);

  return {
    id: leadId,
    ownerUid: cleanText(member.id),
    memberId: cleanText(member.id),
    memberName: cleanText(member.name),
    operatorName: cleanText(member.name),
    sourceDivision: cleanText(lead.sourceDivision || 'academy') || 'academy',
    sourceFeature: cleanText(lead.sourceFeature || ''),
    sourceRecordId: cleanText(lead.sourceRecordId || ''),
    sourceRecordPath: cleanText(lead.sourceRecordPath || ''),
    routedFromAdmin: lead.routedFromAdmin === true,
    routedSourceTitle: cleanText(lead.routedSourceTitle || ''),
    assignedByAdmin: cleanText(lead.assignedByAdmin || ''),
    assignedAt: toIso(lead.assignedAt) || cleanText(lead.assignedAt || ''),
    assignmentStatus: cleanText(lead.assignmentStatus || ''),
    reviewStatus: cleanText(lead.reviewStatus || ''),
    adminReviewNote: cleanText(lead.adminReviewNote || ''),
    adminDecisionReason: cleanText(lead.adminDecisionReason || ''),
    payoutTier: cleanText(lead.payoutTier || ''),
    missionType: cleanText(lead.missionType || ''),
    missionBrief: cleanText(lead.missionBrief || ''),
    academyMissionNeed: cleanText(lead.academyMissionNeed || ''),
    opportunityOwnerName: cleanText(lead.opportunityOwnerName || ''),
    opportunityValueAmount: toNumber(lead.opportunityValueAmount, 0),

    sellerPriceAmount: toNumber(lead.sellerPriceAmount, 0),
    currency: cleanText(lead.currency || 'USD').toUpperCase() || 'USD',
    universeCommissionRate: toNumber(lead.universeCommissionRate, 0),
    universeCommissionAmount: toNumber(lead.universeCommissionAmount, 0),
    buyerPriceAmount: toNumber(lead.buyerPriceAmount, 0),
    saleEnabled: lead.saleEnabled === true,
    saleReviewStatus: cleanText(lead.saleReviewStatus || 'not_listed'),
    saleStatus: cleanText(lead.saleStatus || 'not_listed'),
    federationListingStatus: cleanText(lead.federationListingStatus || 'not_listed'),

    platformCommissionRate: toNumber(lead.platformCommissionRate, 0),
    platformCommissionAmount: toNumber(lead.platformCommissionAmount, 0),
    operatorPayoutAmount: toNumber(lead.operatorPayoutAmount, 0),

    accessScopes: accessScopes.length ? accessScopes : ['academy'],
    federationReady: accessScopes.includes('federation'),
    plazaReady: accessScopes.includes('plazas'),
    networkTags: normalizeStringList(lead.networkTags || lead.tags || []),
    strategicValue: cleanText(lead.strategicValue || 'standard'),

    tier: cleanText(lead.tier),
    companyName: cleanText(lead.companyName),
    companyWebsite: cleanText(lead.companyWebsite),
    contactName: cleanText(lead.contactName),
    contactRole: cleanText(lead.contactRole),
    contactType: cleanText(lead.contactType || 'unknown'),
    email: cleanText(lead.email),
    phone: cleanText(lead.phone),
    city: cleanText(lead.city),
    country: cleanText(lead.country),
    sourceMethod: cleanText(lead.sourceMethod),
    callOutcome: cleanText(lead.callOutcome),
    interestLevel: cleanText(lead.interestLevel),
    rapportLevel: cleanText(lead.rapportLevel),
    pipelineStage: cleanText(lead.pipelineStage),
    priority: cleanText(lead.priority),
    nextAction: cleanText(lead.nextAction),
    channel: cleanText(lead.channel),
    taskStatus: cleanText(lead.taskStatus),
    callType: cleanText(lead.callType),
    objection: cleanText(lead.objection),
    notes: cleanText(lead.notes),
    followUpDueDate: cleanText(lead.followUpDueDate),
    status: cleanText(lead.status || 'active'),
    createdAt: toIso(lead.createdAt) || cleanText(lead.createdAt || ''),
    updatedAt: toIso(lead.updatedAt) || cleanText(lead.updatedAt || ''),

    payoutCount: relatedPayouts.length,
    dealCount: relatedDeals.length,
    approvedPayoutTotal,
    grossDealTotal
  };
}

function buildAdminEconomySummary(paymentLedger = [], payoutLedger = []) {
  const payments = Array.isArray(paymentLedger) ? paymentLedger : [];
  const payouts = Array.isArray(payoutLedger) ? payoutLedger : [];

  const paidPayments = payments.filter((payment) => {
    return cleanText(payment.status).toLowerCase() === 'paid';
  });

  const pendingPayments = payments.filter((payment) => {
    const status = cleanText(payment.status).toLowerCase();
    return ['draft', 'checkout_started', 'pending'].includes(status);
  });

  const pendingPayouts = payouts.filter((payout) => {
    const status = cleanText(payout.status).toLowerCase();
    return ['pending_review', 'approved', 'processing'].includes(status);
  });

  const paidPayouts = payouts.filter((payout) => {
    return cleanText(payout.status).toLowerCase() === 'paid';
  });

  const sumField = (records = [], field = 'amount') => {
    return records.reduce((total, record) => {
      const amount = toNumber(record?.[field], 0);
      return total + (Number.isFinite(amount) ? amount : 0);
    }, 0);
  };

  const providerCounts = payments.reduce((acc, payment) => {
    const provider = cleanText(payment.provider || 'unselected').toLowerCase() || 'unselected';
    acc[provider] = (acc[provider] || 0) + 1;
    return acc;
  }, {});

  return {
    paymentCount: payments.length,
    paidPaymentCount: paidPayments.length,
    pendingPaymentCount: pendingPayments.length,

    payoutCount: payouts.length,
    pendingPayoutCount: pendingPayouts.length,
    paidPayoutCount: paidPayouts.length,

    grossRevenue: sumField(payments, 'amount'),
    paidRevenue: sumField(paidPayments, 'amount'),
    universeCommission: sumField(paidPayments, 'platformCommissionAmount'),
    operatorPayouts: sumField(payments, 'operatorPayoutAmount'),
    paidOperatorPayouts: sumField(paidPayouts, 'amount'),

    providerCounts
  };
}

function mapAdminFederationConnectionRequestDoc(doc) {
  const data = doc.data() || {};
  const snapshot =
    data.opportunitySnapshot && typeof data.opportunitySnapshot === 'object'
      ? data.opportunitySnapshot
      : {};

  const dealPackage =
    data.dealPackage && typeof data.dealPackage === 'object'
      ? data.dealPackage
      : {};

  const pricingAmount = toNumber(dealPackage.pricingAmount || data.pricingAmount, 0);
  const platformCommissionRate = toNumber(dealPackage.platformCommissionRate || data.platformCommissionRate, 0);
  const platformCommissionAmount = toNumber(dealPackage.platformCommissionAmount || data.platformCommissionAmount, 0);
  const operatorPayoutAmount = toNumber(dealPackage.operatorPayoutAmount || data.operatorPayoutAmount, 0);

  return {
    id: cleanText(doc.id),
    requesterUid: cleanText(data.requesterUid),
    requesterName: cleanText(data.requesterName || 'Federation Member'),
    requesterEmail: cleanText(data.requesterEmail),

    ownerUid: cleanText(data.ownerUid || snapshot.ownerUid),
    leadId: cleanText(data.leadId || snapshot.leadId),
    leadPath: cleanText(data.leadPath),

    requestMode: cleanText(data.requestMode || (data.leadId ? 'selected_lead' : 'match_request')),
    requestedContact: data.requestedContact && typeof data.requestedContact === 'object'
      ? data.requestedContact
      : null,

    matchedAt: toIso(data.matchedAt) || cleanText(data.matchedAt || ''),
    matchedBy: cleanText(data.matchedBy || ''),

    opportunityId: cleanText(data.opportunityId || snapshot.id),
    opportunityTitle: cleanText(data.opportunityTitle || snapshot.title || 'Connection request'),

    status: cleanText(data.status || 'pending_admin_match'),
    adminStatus: cleanText(data.adminStatus || 'pending_review'),

    pricingAmount,
    currency: cleanText(dealPackage.currency || data.currency || 'USD').toUpperCase() || 'USD',
    platformCommissionRate,
    platformCommissionAmount,
    operatorPayoutAmount,
    paymentStatus: cleanText(data.paymentStatus || dealPackage.paymentStatus || 'not_started'),
    payoutStatus: cleanText(data.payoutStatus || dealPackage.payoutStatus || 'not_started'),
    commissionStatus: cleanText(data.commissionStatus || dealPackage.commissionStatus || 'not_started'),
    dealNotes: cleanText(dealPackage.dealNotes || data.dealNotes || ''),

    budgetRange: cleanText(data.budgetRange || 'not_sure'),
    urgency: cleanText(data.urgency || 'normal'),
    preferredIntroType: cleanText(data.preferredIntroType || 'admin_brokered'),
    requestReason: cleanText(data.requestReason),
    intendedUse: cleanText(data.intendedUse),
    notes: cleanText(data.notes),

    sourceDivision: cleanText(data.sourceDivision || 'federation'),
    sourceFeature: cleanText(data.sourceFeature || 'connect'),
    category: cleanText(snapshot.category || snapshot.contactType || ''),
    contactRole: cleanText(snapshot.contactRole || ''),
    city: cleanText(snapshot.city || ''),
    country: cleanText(snapshot.country || ''),
    strategicValue: cleanText(snapshot.strategicValue || 'standard'),

    createdAt: toIso(data.createdAt) || cleanText(data.createdAt || ''),
    updatedAt: toIso(data.updatedAt) || cleanText(data.updatedAt || '')
  };
}

function mapAdminFederationDealRoomDoc(doc) {
  const data = doc.data() || {};

  const expectedValueAmount = toNumber(data.expectedValueAmount, 0);
  const platformCommissionRate = Math.max(0, Math.min(100, toNumber(data.platformCommissionRate, 20)));
  const platformCommissionAmount = toNumber(
    data.platformCommissionAmount,
    expectedValueAmount > 0 ? Math.round((expectedValueAmount * platformCommissionRate) / 100) : 0
  );

  return {
    id: cleanText(doc.id),
    title: cleanText(data.title || 'Federation Deal Room'),
    roomType: cleanText(data.roomType || data.type || 'partnership'),
    description: cleanText(data.description || data.text || ''),
    partnerNeed: cleanText(data.partnerNeed || ''),
    expectedValueAmount,
    currency: cleanText(data.currency || 'USD').toUpperCase() || 'USD',
    platformCommissionRate,
    platformCommissionAmount,
    adminStatus: cleanText(data.adminStatus || 'pending_admin_review'),
    dealStatus: cleanText(data.dealStatus || 'proposed'),
    commissionStatus: cleanText(data.commissionStatus || 'pending'),
    sourceDivision: cleanText(data.sourceDivision || 'federation'),
    sourceFeature: cleanText(data.sourceFeature || 'deal_rooms'),
    creatorUid: cleanText(data.creatorUid),
    creatorName: cleanText(data.creatorName || 'Federation Member'),
    creatorEmail: cleanText(data.creatorEmail),
    participantUids: Array.isArray(data.participantUids)
      ? data.participantUids.map((item) => cleanText(item)).filter(Boolean)
      : [],
    linkedPlazaOpportunityId: cleanText(data.linkedPlazaOpportunityId),
    academyMissionNeed: cleanText(data.academyMissionNeed),
    adminNotes: cleanText(data.adminNotes),
    createdAt: toIso(data.createdAt) || cleanText(data.createdAt || ''),
    updatedAt: toIso(data.updatedAt) || cleanText(data.updatedAt || '')
  };
}

function normalizeAdminPlazaStatus(value = '') {
  const raw = cleanText(value || 'pending_review').toLowerCase();

  if (raw === 'active' || raw === 'approved') return 'Active';
  if (raw === 'flagged') return 'Flagged';
  if (raw === 'archived') return 'Archived';
  if (raw === 'pending review' || raw === 'pending_review' || raw === 'review') return 'Pending Review';

  return 'Pending Review';
}

function mapAdminPlazaListingDoc(doc) {
  const data = doc.data() || {};

  const budgetMin = toNumber(data.budgetMin, 0);
  const budgetMax = toNumber(data.budgetMax, 0);
  const commissionRate = toNumber(data.commissionRate, 0);
  const rawStatus = cleanText(data.status || data.reviewStatus || 'pending_review');

  return {
    id: cleanText(doc.id),
    title: cleanText(data.title || 'Plaza opportunity'),
    owner: cleanText(data.authorName || data.member || data.ownerName || 'Plaza Member'),
    ownerUid: cleanText(data.authorId || data.createdByUserId || data.ownerUid),
    ownerEmail: cleanText(data.authorEmail || data.ownerEmail),
    type: cleanText(data.type || 'Opportunity'),
    status: normalizeAdminPlazaStatus(rawStatus),
    rawStatus,
    reports: toNumber(data.reports, 0),
    region: cleanText(data.region || 'Global'),
    featured: data.featured === true,
    text: cleanText(data.text || data.description || ''),
    economyMode: cleanText(data.economyMode || data.compensationType || 'not_sure'),
    currency: cleanText(data.currency || 'USD').toUpperCase() || 'USD',
    budgetMin,
    budgetMax,
    commissionRate,
    federationEscalation: cleanText(data.federationEscalation || 'none'),
    monetizationNote: cleanText(data.monetizationNote || ''),
    sourceDivision: cleanText(data.sourceDivision || 'plaza'),
    sourceFeature: cleanText(data.sourceFeature || 'opportunities'),
    createdAt: toIso(data.createdAt) || cleanText(data.createdAt || ''),
    updatedAt: toIso(data.updatedAt) || cleanText(data.updatedAt || ''),
    notes: Array.isArray(data.notes) ? data.notes : []
  };
}
function buildAdminMissionPlaybookTemplates() {
  return [
    {
      id: 'mission-template-three-handshakes-away',
      key: 'three-handshakes-away',
      title: '3-Handshakes-Away Mission',
      missionType: 'social_outreach',
      sourceDivision: 'academy',
      status: 'active',
      difficulty: 'beginner_friendly',
      summary: 'Reach valuable people online through connection chains, mutual links, replies, contacts, and directions.',
      tools: ['Instagram', 'Twitter/X', 'CRM Sheet', 'Screenshots', 'Optional AI rewriting'],
      proofRequired: ['Target profile', 'Prospect profile', 'Connection level', 'Message sent', 'Reply status', 'Screenshot proof', 'CRM row proof'],
      payoutRules: {
        level1: 9,
        level2: 6,
        level3: 3,
        bonusTarget: 28,
        bonusAmount: 28.12,
        currency: 'USD'
      },
      updatedAt: '2026-04-18T00:00:00.000Z'
    },
    {
      id: 'mission-template-cold-calling',
      key: 'cold-calling',
      title: 'Cold-Calling Mission',
      missionType: 'company_outreach',
      sourceDivision: 'academy',
      status: 'active',
      difficulty: 'direct_execution',
      summary: 'Call companies, collect direct contacts, build rapport, and warm leads for Federation access.',
      tools: ['Phone number', 'Google Maps', 'Google Search', 'Company websites', 'AI research', 'CRM Sheet', 'WhatsApp'],
      proofRequired: ['Company name', 'Lead name', 'Lead role', 'Lead tier', 'Contact method', 'Call result', 'Follow-up status', 'CRM row proof'],
      payoutRules: {
        tier1: 9,
        tier2: 6,
        tier3: 3,
        bonusTarget: 28,
        bonusAmount: 28.12,
        currency: 'USD'
      },
      updatedAt: '2026-04-17T00:00:00.000Z'
    },
    {
      id: 'mission-template-expansion-mission',
      key: 'expansion-mission',
      title: 'Expansion Mission',
      missionType: 'content_clipping',
      sourceDivision: 'academy',
      status: 'active',
      difficulty: 'performance_based',
      summary: 'Performance-based Clippers program: create Young Hustlers clips, submit links after view thresholds, and get paid when admin approves proof.',
      tools: ['Editing app', 'Approved YH clipping account', 'TikTok/Reels/Shorts/X', 'CRM submission', 'Analytics screenshots', 'Telegram Gateway / Universe support'],
      proofRequired: ['Accepted Clippers application', 'Approved account setup and bio', 'Video link', 'View count screenshot', 'Platform and handle', 'CRM submission row', 'Admin approval'],
      payoutRules: {
        mode: 'view_based',
        thresholdControlledByAdmin: true,
        requiresAccountApproval: true,
        requiresAdminApproval: true,
        currency: 'USD'
      },
      updatedAt: '2026-06-14T00:00:00.000Z'
    }
  ];
}

function mapAdminBusinessChatReportDoc(docSnap) {
  const data = docSnap.data() || {};

  const messagesSnapshot = Array.isArray(data.messagesSnapshot)
    ? data.messagesSnapshot.map((message) => ({
        sender: cleanText(message?.sender || 'Member'),
        type: cleanText(message?.type || 'message'),
        text: cleanText(message?.text || ''),
        createdAt: toIso(message?.createdAt) || cleanText(message?.createdAt || '')
      }))
    : [];

  return {
    id: docSnap.id,
    conversationId: cleanText(data.conversationId),
    conversationTitle: cleanText(data.conversationTitle || 'Plaza business conversation'),
    reporterId: cleanText(data.reporterId),
    reporterEmail: cleanText(data.reporterEmail).toLowerCase(),
    reporterName: cleanText(data.reporterName || 'YH Member'),
    reason: cleanText(data.reason || 'Reported business chat'),
    details: cleanText(data.details || ''),
    status: cleanText(data.status || data.reviewStatus || 'pending_review'),
    reviewStatus: cleanText(data.reviewStatus || data.status || 'pending_review'),
    adminNote: cleanText(data.adminNote || ''),
    reviewedBy: cleanText(data.reviewedBy || ''),
    reviewedAt: toIso(data.reviewedAt) || cleanText(data.reviewedAt || ''),
    sourceDivision: cleanText(data.sourceDivision || ''),
    targetDivision: cleanText(data.targetDivision || ''),
    businessPurpose: cleanText(data.businessPurpose || ''),
    participantIds: Array.isArray(data.participantIds)
      ? data.participantIds.map((item) => cleanText(item)).filter(Boolean)
      : [],
    messagesSnapshot,
    createdAt: toIso(data.createdAt) || cleanText(data.createdAt || ''),
    updatedAt: toIso(data.updatedAt) || cleanText(data.updatedAt || data.createdAt || '')
  };
}

async function buildAdminBusinessChatReportsSnapshot(limit = 160) {
  try {
    const snap = await firestore
      .collection('plazaBusinessChatReports')
      .limit(Math.max(1, Math.min(300, Number(limit) || 160)))
      .get();

    return snap.docs
      .map((docSnap) => mapAdminBusinessChatReportDoc(docSnap))
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  } catch (error) {
    console.error('buildAdminBusinessChatReportsSnapshot error:', error);
    return [];
  }
}

function buildAdminBusinessChatSystemMessage(text = '', adminName = 'admin') {
  return {
    id: 'message-' + Date.now() + '-admin-review-' + Math.random().toString(36).slice(2, 8),
    sender: 'Admin Review',
    type: 'system',
    text: cleanText(text || 'Admin reviewed this business chat.'),
    createdAt: new Date().toISOString(),
    adminBy: cleanText(adminName || 'admin')
  };
}



async function buildAdminBusinessChatAnalyticsSnapshot() {
  try {
    const [conversationSnap, reportSnap] = await Promise.all([
      firestore.collection('plazaConversations').limit(600).get(),
      firestore.collection('plazaBusinessChatReports').limit(600).get()
    ]);

    const conversations = conversationSnap.docs.map((docSnap) => {
      const data = docSnap.data() || {};
      const moderation = data.moderation && typeof data.moderation === 'object' ? data.moderation : {};
      const blockedBy = data.blockedBy && typeof data.blockedBy === 'object' ? data.blockedBy : {};
      const closedBy = data.closedBy && typeof data.closedBy === 'object' ? data.closedBy : {};
      const messages = Array.isArray(data.messages) ? data.messages : [];
      const participantIds = Array.isArray(data.participantIds)
        ? data.participantIds.map((item) => cleanText(item)).filter(Boolean)
        : [];

      const scope = cleanText(data.scope || '').toLowerCase();
      const contextRoute = cleanText(data.contextRoute || '').toLowerCase();
      const id = cleanText(docSnap.id).toLowerCase();

      const isBusinessChat =
        scope === 'cross_division_business' ||
        contextRoute.includes('business') ||
        contextRoute.includes('cross-division') ||
        id.startsWith('business_');

      return {
        id: docSnap.id,
        isBusinessChat,
        status: cleanText(data.status || 'active').toLowerCase(),
        sourceDivision: cleanText(data.sourceDivision || ''),
        targetDivision: cleanText(data.targetDivision || ''),
        businessPurpose: cleanText(data.businessPurpose || ''),
        participantIds,
        participantCount: participantIds.length,
        messageCount: messages.length,
        reportCount: Number(moderation.reportCount || 0),
        reported: moderation.reported === true,
        blocked:
          moderation.blocked === true ||
          Object.values(blockedBy).some(Boolean) ||
          cleanText(data.status || '').toLowerCase() === 'blocked',
        closed:
          moderation.closed === true ||
          Object.values(closedBy).some(Boolean) ||
          cleanText(data.status || '').toLowerCase() === 'closed',
        createdAt: toIso(data.createdAt) || cleanText(data.createdAt || ''),
        updatedAt: toIso(data.updatedAt) || cleanText(data.updatedAt || data.createdAt || '')
      };
    }).filter((item) => item.isBusinessChat);

    const reports = reportSnap.docs.map((docSnap) => {
      const data = docSnap.data() || {};

      return {
        id: docSnap.id,
        conversationId: cleanText(data.conversationId),
        status: cleanText(data.status || data.reviewStatus || 'pending_review').toLowerCase(),
        reason: cleanText(data.reason || ''),
        sourceDivision: cleanText(data.sourceDivision || ''),
        targetDivision: cleanText(data.targetDivision || ''),
        createdAt: toIso(data.createdAt) || cleanText(data.createdAt || ''),
        updatedAt: toIso(data.updatedAt) || cleanText(data.updatedAt || data.createdAt || '')
      };
    });

    const activeStatuses = new Set(['active', 'open', 'in_progress', 'pending_review']);
    const dealKeywords = ['deal', 'partnership', 'investment', 'service', 'hiring', 'project', 'collaboration', 'intro'];

    const activeDealConversations = conversations.filter((item) => {
      const purpose = cleanText(item.businessPurpose).toLowerCase();
      return activeStatuses.has(item.status || 'active') && dealKeywords.some((keyword) => purpose.includes(keyword));
    }).length;

    const uniqueBlockedUsers = new Set();

    conversations.forEach((item) => {
      if (!item.blocked) return;
      item.participantIds.forEach((participantId) => {
        if (participantId) uniqueBlockedUsers.add(participantId);
      });
    });

    const statusCounts = conversations.reduce((acc, item) => {
      const status = item.status || 'active';
      acc[status] = Number(acc[status] || 0) + 1;
      return acc;
    }, {});

    const divisionPairs = conversations.reduce((acc, item) => {
      const pair = [item.sourceDivision || 'unknown', item.targetDivision || 'unknown'].join(' → ');
      acc[pair] = Number(acc[pair] || 0) + 1;
      return acc;
    }, {});

    const reportStatusCounts = reports.reduce((acc, item) => {
      const status = item.status || 'pending_review';
      acc[status] = Number(acc[status] || 0) + 1;
      return acc;
    }, {});

    const totalMessages = conversations.reduce((sum, item) => sum + Number(item.messageCount || 0), 0);

    const latestConversations = conversations
      .slice()
      .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
      .slice(0, 8);

    return {
      totalConversations: conversations.length,
      activeConversations: conversations.filter((item) => activeStatuses.has(item.status || 'active')).length,
      closedConversations: conversations.filter((item) => item.closed || item.status === 'closed').length,
      blockedConversations: conversations.filter((item) => item.blocked || item.status === 'blocked').length,
      reportedConversations: conversations.filter((item) => item.reported || Number(item.reportCount || 0) > 0).length,
      totalReports: reports.length,
      pendingReports: reports.filter((item) => item.status === 'pending_review').length,
      resolvedReports: reports.filter((item) => ['resolved', 'dismissed', 'closed', 'blocked', 'reopened'].includes(item.status)).length,
      uniqueBlockedUsers: uniqueBlockedUsers.size,
      activeDealConversations,
      totalMessages,
      averageMessagesPerConversation: conversations.length ? Number((totalMessages / conversations.length).toFixed(2)) : 0,
      statusCounts,
      reportStatusCounts,
      divisionPairs,
      latestConversations,
      generatedAt: new Date().toISOString()
    };
  } catch (error) {
    console.error('buildAdminBusinessChatAnalyticsSnapshot error:', error);

    return {
      totalConversations: 0,
      activeConversations: 0,
      closedConversations: 0,
      blockedConversations: 0,
      reportedConversations: 0,
      totalReports: 0,
      pendingReports: 0,
      resolvedReports: 0,
      uniqueBlockedUsers: 0,
      activeDealConversations: 0,
      totalMessages: 0,
      averageMessagesPerConversation: 0,
      statusCounts: {},
      reportStatusCounts: {},
      divisionPairs: {},
      latestConversations: [],
      generatedAt: new Date().toISOString()
    };
  }
}



/* PATCH: Admin Broadcast Supabase helpers */
function mapAdminBroadcastToFirestoreLikeDoc(broadcast = {}) {
  return {
    id: broadcast.id || broadcast.sourceDocumentId || broadcast.supabaseRecordId || '',
    data: () => ({
      ...(broadcast && typeof broadcast === 'object' ? broadcast : {}),
      id: broadcast.id || broadcast.sourceDocumentId || broadcast.supabaseRecordId || '',
      sourceDatabase: broadcast.sourceDatabase || 'supabase'
    })
  };
}

async function listAdminBroadcastsForAdminBootstrap(limit = 100) {
  try {
    const broadcasts = await adminBroadcastSupabaseRepo.listAdminBroadcastRecords(limit);

    return {
      docs: broadcasts.map(mapAdminBroadcastToFirestoreLikeDoc),
      source: 'supabase-primary'
    };
  } catch (error) {
    console.error('Admin Broadcast Supabase read failed; using Firestore fallback:', error?.message || error);

    return firestore
      .collection('adminBroadcasts')
      .orderBy('sentAt', 'desc')
      .limit(Math.max(1, Math.min(Number(limit) || 100, 500)))
      .get()
      .catch(() => ({ docs: [], source: 'firestore-fallback' }));
  }
}

async function createAdminBroadcastWithSupabaseSync(payload = {}) {
  const ref = await firestore.collection('adminBroadcasts').add(payload);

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
          dualSyncedFrom: 'admin-auth-routes',
          dualSyncedAt: new Date().toISOString()
        }
      })
    );
  } catch (error) {
    console.error('Admin Broadcast Supabase dual-sync failed:', error?.message || error);
  }

  return ref;
}
/* END PATCH: Admin Broadcast Supabase helpers */

/* PATCH: Admin User Notifications Supabase sync helper */
async function syncAdminUserInProductNotificationsFromUserRef(userRef = null, source = 'admin') {
  try {
    if (!userRef || !userRef.id || typeof userRef.get !== 'function') {
      return [];
    }

    const userSnap = await userRef.get();
    const user = userSnap.exists ? (userSnap.data() || {}) : {};
    const notifications = Array.isArray(user.inProductReviewNotifications)
      ? user.inProductReviewNotifications
      : [];

    return await userNotificationsSupabaseRepo.syncUserNotificationsFromList(userRef.id, notifications, {
      source,
      sourceField: 'inProductReviewNotifications'
    });
  } catch (error) {
    console.warn('Admin user notification Supabase sync skipped:', error?.message || error);
    return [];
  }
}
/* END PATCH: Admin User Notifications Supabase sync helper */


function buildAdminAnalyticsTrendSnapshot(members, payments, now = new Date()) {
  const safeMembers = Array.isArray(members) ? members : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const currentTime = now.getTime();

  function validTime(value) {
    if (!value) return null;
    const raw = typeof value.toDate === 'function'
      ? value.toDate()
      : value;
    const time = new Date(raw).getTime();

    return Number.isFinite(time) && time <= currentTime
      ? time
      : null;
  }

  const joined = safeMembers
    .map((member) => validTime(member.joinedAt))
    .filter((time) => time !== null);

  const paidUsd = safePayments.filter((payment) =>
    String(payment.status || '').toLowerCase() === 'paid' &&
    String(payment.currency || 'USD').toUpperCase() === 'USD'
  );

  const datedPayments = paidUsd
    .map((payment) => ({
      time: validTime(payment.paidAt),
      amount: Number(payment.amount)
    }))
    .filter((payment) =>
      payment.time !== null &&
      Number.isFinite(payment.amount) &&
      payment.amount >= 0
    );

  const months = Array.from({ length: 6 }, (_, index) => {
    const start = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() - 5 + index,
      1
    );
    const end = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth() - 4 + index,
      1
    );

    return { start, end };
  });

  function sumRevenue(start, end) {
    const amount = datedPayments
      .filter((record) =>
        record.time >= start && record.time < end
      )
      .reduce((sum, record) => sum + record.amount, 0);

    return Math.round(amount * 100) / 100;
  }

  const hasHistory =
    joined.length > 0 || datedPayments.length > 0;

  return {
    monthly: hasHistory
      ? months.map(({ start, end }) => ({
          month: new Date(start).toLocaleDateString('en-US', {
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC'
          }),
          revenue: sumRevenue(start, end),
          members: joined.filter((time) => time < end).length
        }))
      : [],
    monthlyRevenue: sumRevenue(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
    ),
    coverage: {
      loadedMembers: safeMembers.length,
      datedMembers: joined.length,
      loadedPaidUsd: paidUsd.length,
      datedPaidUsd: datedPayments.length,
      basis: 'Loaded records with valid historical dates; UTC'
    }
  };
}


/* YHF_PHASE1_ADMIN_FEDERATION_RECORD_AUTHORITY_V1 */

const ADMIN_FEDERATION_COLLECTION_TYPES = Object.freeze({
  federationConnectionRequests: 'connection_request',
  federationDealRooms: 'deal_room'
});

function adminFederationRevisionMillis(value) {
  if (!value) return 0;

  if (typeof value.toMillis === 'function') {
    return value.toMillis();
  }

  if (typeof value.toDate === 'function') {
    return value.toDate().getTime();
  }

  if (
    typeof value === 'object' &&
    Number.isFinite(value._seconds)
  ) {
    return value._seconds * 1000;
  }

  const millis = Date.parse(String(value));
  return Number.isFinite(millis) ? millis : 0;
}

function adminFederationSourceData(row = {}) {
  const data =
    row.data &&
    typeof row.data === 'object' &&
    !Array.isArray(row.data)
      ? federationConnectSupabaseRepo.normalizeValue(row.data)
      : {};

  const id = cleanText(
    row.source_document_id || data.id
  );

  return {
    ...data,
    id,
    createdAt:
      data.createdAt ||
      row.created_at_source ||
      '',
    updatedAt:
      data.updatedAt ||
      row.updated_at_source ||
      ''
  };
}

function adminFederationPreferSupabase(
  firestoreData = null,
  supabaseData = null
) {
  if (!supabaseData) return false;
  if (!firestoreData) return true;

  const firestoreTime = adminFederationRevisionMillis(
    firestoreData.updatedAt ||
    firestoreData.adminUpdatedAt ||
    firestoreData.createdAt
  );

  const supabaseTime = adminFederationRevisionMillis(
    supabaseData.updatedAt ||
    supabaseData.adminUpdatedAt ||
    supabaseData.createdAt
  );

  return supabaseTime >= firestoreTime;
}

function adminFederationMapRecord(
  collection,
  id,
  data = {}
) {
  const doc = {
    id,
    data: () => data
  };

  return collection === 'federationConnectionRequests'
    ? mapAdminFederationConnectionRequestDoc(doc)
    : mapAdminFederationDealRoomDoc(doc);
}

async function listAdminFederationMergedRecords(
  collection,
  limit = 300
) {
  const recordType =
    ADMIN_FEDERATION_COLLECTION_TYPES[collection];

  if (!recordType) {
    throw new Error('Unknown Federation collection.');
  }

  const results = await Promise.allSettled([
    firestore.collection(collection).limit(limit).get(),
    federationConnectSupabaseRepo.listFederationRecords(
      recordType,
      { limit }
    )
  ]);

  if (
    results.every(
      (result) => result.status === 'rejected'
    )
  ) {
    throw new Error(
      'Both Federation record sources are unavailable.'
    );
  }

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      console.warn(
        'Admin Federation read fallback:',
        index === 0 ? 'Firestore' : 'Supabase',
        result.reason?.message
      );
    }
  });

  const byId = new Map();

  if (results[0].status === 'fulfilled') {
    for (const doc of results[0].value.docs || []) {
      const id = cleanText(doc.id);
      if (!id) continue;

      const data =
        federationConnectSupabaseRepo.normalizeValue(
          doc.data() || {}
        );

      byId.set(id, {
        data,
        source: 'firestore'
      });
    }
  }

  if (results[1].status === 'fulfilled') {
    for (const row of results[1].value || []) {
      const data = adminFederationSourceData(row);
      const id = cleanText(data.id);

      if (!id) continue;

      const previous = byId.get(id);

      if (
        !previous ||
        adminFederationPreferSupabase(
          previous.data,
          data
        )
      ) {
        byId.set(id, {
          data,
          source: 'supabase'
        });
      }
    }
  }

  return Array.from(
    byId,
    ([id, entry]) => ({
      ...adminFederationMapRecord(
        collection,
        id,
        entry.data
      ),
      sourceDatabase: entry.source
    })
  )
    .sort(
      (a, b) =>
        String(b.createdAt || '').localeCompare(
          String(a.createdAt || '')
        )
    )
    .slice(0, limit);
}

async function getAdminFederationEditableRecord(
  collection,
  id,
  transaction = null
) {
  const recordType =
    ADMIN_FEDERATION_COLLECTION_TYPES[collection];

  if (!recordType || !cleanText(id)) {
    throw new Error('Invalid Federation record target.');
  }

  const ref = firestore.collection(collection).doc(id);

  // Fail closed if either source cannot be checked.
  const [firestoreSnap, supabaseRow] = await Promise.all([
    transaction ? transaction.get(ref) : ref.get(),
    federationConnectSupabaseRepo.getFederationRecord(
      recordType,
      id
    )
  ]);

  const firestoreData = firestoreSnap.exists
    ? federationConnectSupabaseRepo.normalizeValue(
        firestoreSnap.data() || {}
      )
    : null;

  const supabaseData =
    supabaseRow &&
    supabaseRow.data &&
    typeof supabaseRow.data === 'object'
      ? adminFederationSourceData(supabaseRow)
      : null;

  const preferSupabase =
    adminFederationPreferSupabase(
      firestoreData,
      supabaseData
    );

  const data = preferSupabase
    ? supabaseData
    : firestoreData;

  return {
    ref,
    snapshot: {
      id,
      exists: !!data,
      data: () => data || {}
    },
    mirrorData: preferSupabase ? data : {},
    sourceData: [firestoreData, supabaseData].filter(Boolean)
  };
}

/* END YHF_PHASE1_ADMIN_FEDERATION_RECORD_AUTHORITY_V1 */

function canonicalApplicationRecord(row = {}) {
  return {
    ...(row.raw_data && typeof row.raw_data === 'object' ? row.raw_data : {}),
    ...(row.data && typeof row.data === 'object' ? row.data : {})
  };
}

function mergeCanonicalDivisionApplications(users, canonicalUsers) {
  const userIndex = new Map(users.map(user => [cleanText(user.id), user]));

  for (const { uid: rawUid, row } of canonicalUsers) {
    const uid = cleanText(rawUid);
    if (!uid) continue;
    const record = canonicalApplicationRecord(row);
    let user = userIndex.get(uid);

    for (const division of ['federation', 'plaza']) {
      const field = `${division}Application`;
      const application = record[field];
      if (!application || typeof application !== 'object' || Array.isArray(application)) continue;

      if (!user) {
        user = {
          id: uid,
          name: cleanText(record.name || record.fullName || record.displayName),
          fullName: cleanText(record.fullName || record.name || record.displayName),
          email: cleanText(record.email),
          username: cleanText(record.username),
          createdAt: record.createdAt || ''
        };
        users.push(user);
        userIndex.set(uid, user);
      }

      const capitalized = division[0].toUpperCase() + division.slice(1);
      const status = cleanText(application.status || record[`${field}Status`]);
      user[field] = application;
      user[`${field}Status`] = status;
      user[`${division}MembershipStatus`] = cleanText(record[`${division}MembershipStatus`] || status);
      user[`has${capitalized}Access`] = record[`has${capitalized}Access`] === true;
      user[`canEnter${capitalized}`] = record[`canEnter${capitalized}`] === true;
      if (division === 'plaza') {
        user.plazaAccessStatus = cleanText(record.plazaAccessStatus || status);
      }
    }
  }
}

function canonicalPlazaApplicationMatches(canonicalUsers, applicationId) {
  return canonicalUsers.filter(({ uid, row }) => {
    const application = canonicalApplicationRecord(row).plazaApplication;
    return application && typeof application === 'object' && !Array.isArray(application) &&
      cleanText(application.id || `PLAZA-APP-${uid}`) === applicationId;
  });
}

async function buildAdminBootstrapPayload() {
  const [usersSnap, broadcastsSnap, paymentLedgerResult, payoutLedgerResult] = await Promise.all([
    firestore.collection('users').limit(300).get(),
    listAdminBroadcastsForAdminBootstrap(100),
    paymentLedgerRepo.listAdminPaymentRecords(500).catch(() => []),
    paymentLedgerRepo.listAdminPayoutRecords(500).catch(() => [])
  ]);

  const users = usersSnap.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() || {})
  }));

  // Overlay canonical applications once for both Supabase-owned divisions.
  mergeCanonicalDivisionApplications(users, await yhuUsersSupabaseRepo.listCanonicalUsers({ limit: 5000 }));

  const broadcasts = Array.isArray(broadcastsSnap.docs)
    ? broadcastsSnap.docs.map((doc) => {
        const data = doc.data() || {};
        return {
          id: doc.id,
          audience: cleanText(data.audience),
          subject: cleanText(data.subject),
          message: cleanText(data.message),
          sentAt: toIso(data.sentAt) || cleanText(data.sentAt || '')
        };
      })
    : [];
  const paymentLedger = Array.isArray(paymentLedgerResult) ? paymentLedgerResult : [];
  const payoutLedger = Array.isArray(payoutLedgerResult) ? payoutLedgerResult : [];

  const members = users.map((user) => {
    const stats = user.stats || {};
    const academyDivisions = [];

    const academyMembershipStatus = cleanText(
      user.academyMembershipStatus ||
      user.academyApplicationStatus ||
      user.academyApplication?.status ||
      ''
    ).toLowerCase();

    const roadmapApplicationStatus = cleanText(
      user.roadmapApplicationStatus ||
      user.roadmapApplication?.status ||
      ''
    );

    const hasApprovedAcademyMembership =
      academyMembershipStatus === 'approved' ||
      user.hasAcademyAccess === true;

    const hasRoadmapAccess = user.accessState === 'unlocked';

    if (hasApprovedAcademyMembership) {
      academyDivisions.push('Academy');
    }

    const federationMembershipStatus = cleanText(
      user.federationMembershipStatus ||
      user.federationApplicationStatus ||
      user.federationApplication?.status ||
      ''
    ).toLowerCase();

    const hasApprovedFederationMembership =
      federationMembershipStatus === 'approved' ||
      user.hasFederationAccess === true;

    if (hasApprovedFederationMembership && !academyDivisions.includes('Federation')) {
      academyDivisions.push('Federation');
    }

    const plazaMembershipStatus = cleanText(
      user.plazaMembershipStatus ||
      user.plazaAccessStatus ||
      user.plazaApplicationStatus ||
      user.plazaApplication?.status ||
      ''
    ).toLowerCase();

    const hasApprovedPlazaMembership =
      plazaMembershipStatus === 'approved' ||
      user.hasPlazaAccess === true;

    if (hasApprovedPlazaMembership && !academyDivisions.includes('Plazas')) {
      academyDivisions.push('Plazas');
    }

    let roadmapStatus = 'Not in Academy';

    if (hasApprovedAcademyMembership) {
      if (hasRoadmapAccess) {
        roadmapStatus = 'Roadmap live';
      } else {
        roadmapStatus = 'Ready for roadmap setup';
      }
    }

    return {
      id: cleanText(user.id),
      name: cleanText(user.fullName || user.name || user.displayName || user.username || 'Unknown User'),
      username: cleanText(user.username ? `@${String(user.username).replace(/^@/, '')}` : ''),
      email: cleanText(user.email || ''),
      divisions: academyDivisions,
      status: cleanText(user.status || user.memberStatus || 'Active'),
      activityScore: toNumber(stats.repPoints, 0),
      roadmapStatus,
      riskFlag: 'Low',
      joinedAt: toIso(user.createdAt) || '',
      lastLogin: toIso(user.lastLoginAt || user.updatedAt) || '',
      notes: []
    };
  });

const applications = users.flatMap((user) => {
  const output = [];

  if (user.academyApplication && typeof user.academyApplication === 'object') {
    const app = user.academyApplication;
    const profile =
      app.academyProfile && typeof app.academyProfile === 'object'
        ? app.academyProfile
        : {};

    const username = cleanText(
      app.username ||
      user.username ||
      ''
    ).replace(/^@+/, '');

    output.push({
      id: cleanText(app.id || `APP-${user.id}`),
      name: cleanText(
        app.fullName ||
        app.name ||
        profile.fullName ||
        user.fullName ||
        user.name ||
        user.displayName ||
        user.username ||
        'Unknown User'
      ),
      username: username ? `@${username}` : '',
      email: cleanText(app.email || user.email || ''),
      goal: cleanText(app.goal || app.occupationAtAge || profile.occupationAtAge || ''),
      background: cleanText(app.background || profile.skills || ''),
      recommendedDivision: cleanText(app.recommendedDivision || 'Academy'),
      status: cleanText(app.status || 'Under Review'),
      aiScore: toNumber(app.aiScore, 0),
      country: cleanText(app.country || profile.locationCountry || user.country || ''),
      locationCountry: cleanText(app.locationCountry || profile.locationCountry || ''),
      skills: Array.isArray(app.skills) && app.skills.length
        ? app.skills
        : (
            Array.isArray(profile.topSkills) && profile.topSkills.length
              ? profile.topSkills
              : []
          ),
      networkValue: cleanText(app.networkValue || ''),
      source: cleanText(app.source || 'Academy Application'),
      submittedAt: toIso(app.submittedAt) || cleanText(app.submittedAt || ''),
      notes: Array.isArray(app.notes) ? app.notes : [],
      applicationType: cleanText(app.applicationType || 'academy-membership'),
      reviewLane: cleanText(app.reviewLane || 'Academy Membership'),

      age: cleanText(app.age || profile.age || ''),
      occupationAtAge: cleanText(app.occupationAtAge || profile.occupationAtAge || ''),
      referredByUsername: cleanText(app.referredByUsername || profile.referredByUsername || ''),
      hearAboutUs: cleanText(app.hearAboutUs || profile.hearAboutUs || ''),
      seriousness: cleanText(app.seriousness || profile.seriousness || ''),
      nonNegotiable: cleanText(app.nonNegotiable || profile.nonNegotiable || ''),
      academyProfile: profile
    });
  }

  if (user.federationApplication && typeof user.federationApplication === 'object') {
    const app = user.federationApplication;

    output.push({
      id: cleanText(app.id || `FED-APP-${user.id}`),
      name: cleanText(
        app.fullName ||
        app.name ||
        user.fullName ||
        user.name ||
        user.displayName ||
        user.username ||
        'Unknown Federation Applicant'
      ),
      username: cleanText(app.username || user.username || '').replace(/^@+/, ''),
      email: cleanText(app.email || user.email || ''),
      goal: cleanText(app.goal || app.wantedContactReason || 'Federation access request'),
      background: cleanText(app.background || [app.role, app.company, app.primaryCategory, app.city, app.country].filter(Boolean).join(' • ')),
      recommendedDivision: 'Federation',
      status: cleanText(app.status || user.federationApplicationStatus || 'Under Review'),
      aiScore: toNumber(app.aiScore, 0),
      country: cleanText(app.country || user.country || ''),
      locationCountry: cleanText(app.country || user.country || ''),
      skills: Array.isArray(app.skills) ? app.skills : [],
      networkValue: cleanText(app.networkValue || app.valueBring || ''),
      source: cleanText(app.source || 'Dashboard Federation Application'),
      submittedAt: toIso(app.submittedAt) || cleanText(app.submittedAt || ''),
      notes: Array.isArray(app.notes) ? app.notes : [],
      applicationType: 'federation-access',
      reviewLane: 'Federation Access',

      applicationTrack: cleanText(app.applicationTrack || ''),
      directStrategicApplicant: app.directStrategicApplicant === true,
      academySignalSnapshot:
        app.academySignalSnapshot && typeof app.academySignalSnapshot === 'object'
          ? app.academySignalSnapshot
          : {},
      academyUnlockRequirement:
        app.academyUnlockRequirement && typeof app.academyUnlockRequirement === 'object'
          ? app.academyUnlockRequirement
          : {},
      directStrategicProof:
        app.directStrategicProof && typeof app.directStrategicProof === 'object'
          ? app.directStrategicProof
          : {},

      role: cleanText(app.role || app.profession || ''),
      profession: cleanText(app.profession || app.role || ''),
      city: cleanText(app.city || ''),
      company: cleanText(app.company || ''),
      primaryCategory: cleanText(app.primaryCategory || ''),
      telegram: cleanText(app.telegram || ''),
      profileLink: cleanText(app.profileLink || ''),
      valueBring: cleanText(app.valueBring || ''),
      accessContribution: cleanText(app.accessContribution || ''),
      regionsOfAccess: cleanText(app.regionsOfAccess || ''),
      lookingForContact: cleanText(app.lookingForContact || ''),
      wantedContactTypes: Array.isArray(app.wantedContactTypes) ? app.wantedContactTypes : [],
      wantedContactRegion: cleanText(app.wantedContactRegion || ''),
      wantedContactReason: cleanText(app.wantedContactReason || ''),
      contactUrgency: cleanText(app.contactUrgency || ''),
      canProvideContacts: cleanText(app.canProvideContacts || ''),
      contactTypesCanProvide: Array.isArray(app.contactTypesCanProvide) ? app.contactTypesCanProvide : [],
      supplyRegions: cleanText(app.supplyRegions || ''),
      openToAdminMatching: cleanText(app.openToAdminMatching || '')
    });
  }
  if (user.plazaApplication && typeof user.plazaApplication === 'object') {
    const app = user.plazaApplication;

    output.push({
      id: cleanText(app.id || `PLAZA-APP-${user.id}`),
      name: cleanText(
        app.fullName ||
        app.name ||
        user.fullName ||
        user.name ||
        user.displayName ||
        user.username ||
        'Unknown Plaza Applicant'
      ),
      username: cleanText(app.username || user.username || '').replace(/^@+/, ''),
      email: cleanText(app.email || user.email || ''),
      goal: cleanText(app.currentProject || 'Plaza access request'),
      background: cleanText(
        app.resourcesNeeded ||
        app.contribution ||
        [
          app.membershipDivisionLabel,
          app.country,
          app.wantsPatron === 'yes' ? 'Patrón / Leader track' : '',
          app.wantsMarketplace === 'yes' ? 'Marketplace provider' : ''
        ].filter(Boolean).join(' • ')
      ),
      recommendedDivision: 'Plazas',
      status: cleanText(app.status || user.plazaApplicationStatus || 'Under Review'),
      aiScore: toNumber(app.aiScore, 0),
      country: cleanText(app.country || user.country || ''),
      locationCountry: cleanText(app.country || user.country || ''),
      skills: Array.isArray(app.tags) ? app.tags : [],
      networkValue: cleanText(app.contribution || app.resourcesNeeded || ''),
      source: cleanText(app.source || 'Dashboard Plaza Application'),
      submittedAt: toIso(app.submittedAt) || cleanText(app.submittedAt || ''),
      notes: Array.isArray(app.notes) ? app.notes : [],
      applicationType: 'plaza-access',
      reviewLane: 'Plaza Access',

      applicationTrack: cleanText(app.applicationTrack || ''),
      directStrategicApplicant: app.directStrategicApplicant === true,
      academySignalSnapshot:
        app.academySignalSnapshot && typeof app.academySignalSnapshot === 'object'
          ? app.academySignalSnapshot
          : {},
      academyUnlockRequirement:
        app.academyUnlockRequirement && typeof app.academyUnlockRequirement === 'object'
          ? app.academyUnlockRequirement
          : {},
      directStrategicProfile:
        app.directStrategicProfile && typeof app.directStrategicProfile === 'object'
          ? app.directStrategicProfile
          : {},

      membershipType: cleanText(app.membershipType || ''),
      membershipDivisionLabel: cleanText(app.membershipDivisionLabel || ''),
      age: cleanText(app.age || ''),
      currentProject: cleanText(app.currentProject || ''),
      resourcesNeeded: cleanText(app.resourcesNeeded || ''),
      joinedAt: cleanText(app.joinedAt || ''),
      learntSoFar: cleanText(app.learntSoFar || ''),
      contribution: cleanText(app.contribution || ''),
      wantsPatron: cleanText(app.wantsPatron || ''),
      patronExpectation: cleanText(app.patronExpectation || ''),
      leadershipExperience: cleanText(app.leadershipExperience || ''),
      wantsMarketplace: cleanText(app.wantsMarketplace || ''),
      servicesProducts: cleanText(app.servicesProducts || ''),
      referredByUsername: cleanText(app.referredBy || ''),
      hearAboutUs: cleanText(app.howHeard || ''),
      occupationAtAge: cleanText(app.currentProject || ''),
      seriousness: cleanText(app.resourcesNeeded || ''),
      nonNegotiable: cleanText(app.contribution || '')
    });
  }

  if (user.plazaPatronApplication && typeof user.plazaPatronApplication === 'object') {
    const app = user.plazaPatronApplication;

    output.push({
      id: cleanText(app.id || `PLAZA-PATRON-${user.id}`),
      name: cleanText(
        app.fullName ||
        app.name ||
        user.fullName ||
        user.name ||
        user.displayName ||
        user.username ||
        'Unknown Patron Applicant'
      ),
      username: cleanText(app.username || user.username || '').replace(/^@+/, ''),
      email: cleanText(app.email || user.email || ''),
      goal: cleanText(app.plazaPlan || 'Wants to become a Plaza Patron / Leader'),
      background: cleanText(
        app.leadershipExperience ||
        [
          app.preferredRole,
          app.region,
          app.baseCity,
          app.country
        ].filter(Boolean).join(' • ')
      ),
      recommendedDivision: 'Plazas',
      status: cleanText(app.status || user.plazaPatronApplicationStatus || 'Under Review'),
      aiScore: toNumber(app.aiScore, 0),
      country: cleanText(app.country || user.country || ''),
      locationCountry: cleanText(app.country || user.country || ''),
      skills: Array.isArray(app.tags) ? app.tags : [],
      networkValue: cleanText(app.whyYou || app.plazaPlan || ''),
      source: cleanText(app.source || 'Plaza Patron Application'),
      submittedAt: toIso(app.submittedAt) || cleanText(app.submittedAt || ''),
      notes: Array.isArray(app.notes) ? app.notes : [],
      applicationType: 'plaza-patron-leader',
      reviewLane: 'Plaza Patron / Leader',

      regionId: cleanText(app.regionId || ''),
      region: cleanText(app.region || ''),
      continent: cleanText(app.continent || ''),
      network: cleanText(app.network || ''),
      preferredRole: cleanText(app.preferredRole || 'Regional Patron'),
      baseCity: cleanText(app.baseCity || ''),
      communicationHandle: cleanText(app.communicationHandle || ''),
      leadershipExperience: cleanText(app.leadershipExperience || ''),
      plazaPlan: cleanText(app.plazaPlan || ''),
      meetupPlan: cleanText(app.meetupPlan || ''),
      proofLink: cleanText(app.proofLink || ''),
      whyYou: cleanText(app.whyYou || '')
    });
  }

  // Roadmap applications are no longer part of the manual admin review queue.

  return output;
});

  /* PATCH: Merge Supabase Patron applications into admin application queue v1 */
  try {
    const supabasePatronApplications = await adminPatronApplicationsSupabaseRepo.listAdminPatronApplications(250);
    const existingApplicationIds = new Set(applications.map((item) => cleanText(item.id)));
    const existingApplicationEmails = new Set(applications.map((item) => cleanText(item.email).toLowerCase()).filter(Boolean));

    supabasePatronApplications.forEach((application) => {
      const id = cleanText(application.id);
      const email = cleanText(application.email).toLowerCase();

      if (id && existingApplicationIds.has(id)) return;

      if (
        email &&
        existingApplicationEmails.has(email) &&
        cleanText(application.applicationType) === 'plaza-patron-leader'
      ) {
        return;
      }

      applications.push(application);
      if (id) existingApplicationIds.add(id);
      if (email) existingApplicationEmails.add(email);
    });
  } catch (error) {
    console.error('Supabase Patron applications admin queue merge failed:', error);
  }
  /* END PATCH: Merge Supabase Patron applications into admin application queue v1 */

  applications.sort((a, b) => (Date.parse(b.submittedAt) || 0) - (Date.parse(a.submittedAt) || 0));

  const academy = [];
  const academyLeadMissions = [];
  const academyMembers = members.filter((member) => {
    return Array.isArray(member.divisions) && member.divisions.includes('Academy');
  });

  for (const member of academyMembers) {
    const sourceUser = users.find((u) => cleanText(u.id) === cleanText(member.id)) || {};

    try {
      const activeRoadmap = await academyFirestoreRepo.getActiveRoadmap(member.id);
      const missionProgress = await academyFirestoreRepo.getMissionProgress(member.id);

      let recentCoachMessages = [];
      try {
        recentCoachMessages = await academyFirestoreRepo.listCoachMessages(member.id, 'coach_main', 6);
      } catch (_) {
        recentCoachMessages = [];
      }

      const assistantCoachMessages = recentCoachMessages.filter((message) => {
        return cleanText(message?.role || '').toLowerCase() === 'assistant';
      });

      const latestCoachMessage =
        assistantCoachMessages[assistantCoachMessages.length - 1] ||
        recentCoachMessages[recentCoachMessages.length - 1] ||
        null;

      academy.push({
        id: cleanText(activeRoadmap?.id || `AC-${member.id}`),
        memberId: cleanText(member.id),
        memberName: cleanText(member.name),
        phase: cleanText(activeRoadmap?.roadmap?.weeklyTheme || activeRoadmap?.summary?.primaryBottleneck || 'Academy Active'),
        focus: cleanText((activeRoadmap?.focusAreas || [])[0] || 'General'),
        completion: toNumber(missionProgress?.completionRate, 0),
        lastCheckIn: cleanText(sourceUser?.adminAcademyLastCheckIn) || toIso(missionProgress?.lastCheckinAt || activeRoadmap?.updatedAt) || '',
        status: cleanText(sourceUser?.adminAcademyStatus || (activeRoadmap ? 'On Track' : 'Needs Review')),
        nextAction: cleanText(activeRoadmap?.roadmap?.weeklyTargetOutcome || 'Review roadmap status'),

        recentCoachMessages,
        latestReplyFormat: cleanText(
          latestCoachMessage?.replyFormat ||
          latestCoachMessage?.reply_format ||
          'general'
        ),
        latestCoachModeKey: cleanText(
          latestCoachMessage?.coachModeKey ||
          latestCoachMessage?.coach_mode_key ||
          'general'
        ),
        responseStyleVersion: cleanText(
          latestCoachMessage?.responseStyleVersion ||
          latestCoachMessage?.response_style_version ||
          ''
        ),
        latestCoachReply: cleanText(latestCoachMessage?.text || ''),

        notes: []
      });
    } catch (_) {
      academy.push({
        id: `AC-${member.id}`,
        memberId: cleanText(member.id),
        memberName: cleanText(member.name),
        phase: 'Academy Access',
        focus: 'General',
        completion: 0,
        lastCheckIn: '',
        status: 'Needs Review',
        nextAction: 'Check Academy records',

        recentCoachMessages: [],
        latestReplyFormat: 'general',
        latestCoachModeKey: 'general',
        responseStyleVersion: '',
        latestCoachReply: '',

        notes: []
      });
    }
  }

    for (const member of academyMembers) {
    try {
      const [leads, payouts, deals] = await Promise.all([
        academyFirestoreRepo.listLeadMissionLeads(member.id),
        academyFirestoreRepo.listLeadMissionPayouts(member.id),
        academyFirestoreRepo.listLeadMissionDeals(member.id)
      ]);

      leads.forEach((lead) => {
        academyLeadMissions.push(
          buildAdminLeadMissionProjection(lead, member, payouts, deals)
        );
      });
    } catch (_) {
      // Keep bootstrap resilient even if a member has no lead mission records yet.
    }
  }

  let federationConnectionRequests = [];

  try {
    federationConnectionRequests =
      await listAdminFederationMergedRecords(
        'federationConnectionRequests',
        300
      );
  } catch (error) {
    console.error(
      'Admin Federation requests load failed:',
      error?.message || error
    );
  }

  let federationDealRooms = [];

  try {
    federationDealRooms =
      await listAdminFederationMergedRecords(
        'federationDealRooms',
        300
      );
  } catch (error) {
    console.error(
      'Admin Federation Deal Rooms load failed:',
      error?.message || error
    );
  }

  let plazas = [];

  try {
    plazas = await adminPlazaSupabaseRepo.listAdminPlazaListings(300);
  } catch (error) {
    console.error('admin Supabase Plaza listings read failed:', error);
    plazas = [];
  }

  const federationLeadDatabase = academyLeadMissions
    .filter((lead) => {
      const scopes = Array.isArray(lead.accessScopes) ? lead.accessScopes : [];
      return lead.federationReady === true || scopes.includes('federation');
    })
    .sort((a, b) => {
      const rank = { strategic: 5, high: 4, medium: 3, watch: 2, standard: 1 };
      const aRank = rank[String(a.strategicValue || '').toLowerCase()] || 0;
      const bRank = rank[String(b.strategicValue || '').toLowerCase()] || 0;
      if (aRank !== bRank) return bRank - aRank;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });

  const economySummary = buildAdminEconomySummary(paymentLedger, payoutLedger);
  const analyticsTrend = buildAdminAnalyticsTrendSnapshot(members, paymentLedger);
  const plazaRoutingDesk = await buildAdminPlazaRoutingDeskSnapshot(120);
  const businessChatReports = await buildAdminBusinessChatReportsSnapshot(160);
  const businessChatAnalytics = await buildAdminBusinessChatAnalyticsSnapshot();

  let supportTickets = [];
  try {
    supportTickets = await adminSupportTicketsSupabaseRepo.listAdminSupportTickets(300);
  } catch (error) {
    console.error('admin support tickets read failed:', error);
    supportTickets = [];
  }

  let operationalSettings = {
    ...adminOperationalSettingsSupabaseRepo.DEFAULT_OPERATIONAL_SETTINGS
  };

  try {
    operationalSettings =
      await adminOperationalSettingsSupabaseRepo.readOperationalSettings();
  } catch (error) {
    console.error(
      'admin operational settings read failed:',
      error
    );

    // Unknown must not be treated as disabled.
    operationalSettings.maintenanceMode = null;
  }

  return {
    ui: {
      currentView: 'overview',
      globalSearch: ''
    },
    settings: operationalSettings,
    roles: [],
    applications,
    members,
    academy,
    missionPlaybooks: buildAdminMissionPlaybookTemplates(),
    academyLeadMissions,
    federationLeadDatabase,
    federationConnectionRequests,
    federationDealRooms,
    paymentLedger,
    payoutLedger,
    economy: economySummary,
    federation: [],
    plazas,
    plazaRoutingDesk,
    businessChatReports,
    businessChatAnalytics,
    support: supportTickets,
    broadcasts,
    analytics: {
      finance: {
        totalRevenue: economySummary.paidRevenue || 0,
        monthlyRevenue: analyticsTrend.monthlyRevenue,
        averageOrderValue: economySummary.paidPaymentCount
          ? Math.round((economySummary.paidRevenue || 0) / economySummary.paidPaymentCount)
          : 0,
        profitMargin: economySummary.paidRevenue
          ? Math.round(((economySummary.universeCommission || 0) / economySummary.paidRevenue) * 100)
          : 0,
        countriesReached: Array.from(new Set(members.map((m) => m.country).filter(Boolean))).length,
        averageReviewDays: 0
      },
      targets: {
        membersGoal: 0,
        federationGoal: 0,
        monthlyRevenueGoal: 0,
        plazasGoal: 0
      },
      monthly: analyticsTrend.monthly,
      historyCoverage: analyticsTrend.coverage,
      revenueMix: [],
      regions: []
    }
  };
}

  /* YHU_ADMIN_REACT_ONLY_V1 — canonical React Admin */
  const reactAdminIndexFile = path.resolve(
    __dirname, '..', 'frontend', 'dist', 'index.html'
  );

  function sendReactAdminPage(res) {
    if (!require('fs').existsSync(reactAdminIndexFile)) {
      return res.status(503).send('React Admin build unavailable.');
    }

    res.setHeader('Cache-Control', 'private, no-store');
    return res.sendFile(reactAdminIndexFile);
  }

  pageRouter.get(adminLoginPath, async (req, res) => {
    try {
      const session = await readSessionFromRequest(req);

      if (session) return res.redirect(adminPanelPath);

      return sendReactAdminPage(res);
    } catch (error) {
      console.error('Admin login page session check error:', error);
      return res.status(503).send('Admin session service is temporarily unavailable.');
    }
  });

  pageRouter.get(adminPanelPath, async (req, res) => {
    try {
      const session = await readSessionFromRequest(req);

      if (!session) return res.redirect(adminLoginPath);

      return sendReactAdminPage(res);
    } catch (error) {
      console.error('Admin panel session check error:', error);
      return res.status(503).send('Admin session service is temporarily unavailable.');
    }
  });

  // Existing legacy bookmarks redirect to the official React Admin.
  pageRouter.get(`${adminPanelPath}-legacy`, async (req, res) => {
    try {
      const session = await readSessionFromRequest(req);

      if (!session) return res.redirect(adminLoginPath);

      res.setHeader('Cache-Control', 'private, no-store');
      return res.redirect(302, adminPanelPath);
    } catch (error) {
      console.error('Admin legacy URL redirect error:', error);
      return res.status(503).send('Admin session service is temporarily unavailable.');
    }
  });

  // Authenticated React preview remains available.
  pageRouter.get(`${adminPanelPath}-preview`, async (req, res) => {
    try {
      const session = await readSessionFromRequest(req);

      if (!session) return res.redirect(adminLoginPath);

      return sendReactAdminPage(res);
    } catch (error) {
      console.error('Admin React preview session error:', error);
      return res.status(503).send('Admin session service is temporarily unavailable.');
    }
  });

  apiRouter.post(adminLoginApiPath, async (req, res) => {
    const { username, password } = req.body || {};
    const env = getEnvConfig();

    if (!env.username || !env.passwordHash) {
      return res.status(500).json({
        success: false,
        message: 'Admin auth environment variables are incomplete.'
      });
    }

    if (
      !safeEqualString(username || '', env.username) ||
      !verifyPassword(password || '', env.passwordHash)
    ) {
      return res.status(401).json({
        success: false,
        message: 'Invalid admin credentials.'
      });
    }

    try {
      const session = await createAdminSession({
        username: env.username,
        role: 'Super Admin'
      });

      setSessionCookie(res, session.id, env.secureCookies);

      return res.json({
        success: true,
        redirectTo: adminPanelPath,
        user: {
          username: env.username,
          role: 'Super Admin'
        }
      });
    } catch (error) {
      console.error('Admin session creation error:', error);

      return res.status(503).json({
        success: false,
        message: 'Unable to create admin session.'
      });
    }
  });

  apiRouter.get(adminSessionApiPath, async (req, res) => {
    const env = getEnvConfig();

    try {
      const session = await readSessionFromRequest(req);

      if (!session) {
        clearSessionCookie(res, env.secureCookies);

        return res.status(401).json({
          success: false,
          message: 'No active admin session.'
        });
      }

      return res.json({
        success: true,
        user: {
          username: session.username,
          role: session.role
        }
      });
    } catch (error) {
      console.error('Admin session status error:', error);

      return res.status(503).json({
        success: false,
        message: 'Admin session service is temporarily unavailable.'
      });
    }
  });
function normalizeAdminPlazaCommissionRate(value = null, fallback = 0.2) {
  const parsed = toNumber(value, fallback);

  if (!Number.isFinite(parsed)) return fallback;

  if (parsed > 1) {
    return Math.max(0, Math.min(1, parsed / 100));
  }

  return Math.max(0, Math.min(1, parsed));
}

function roundAdminMoney(value = 0) {
  return Math.round(Math.max(0, toNumber(value, 0)) * 100) / 100;
}


/* PATCH: Admin Verified Badge Supabase helpers */
async function syncAdminVerifiedBadgeStatusToSupabase({ userId = '', userEmail = '', userName = '', division = '', badge = {} } = {}) {
  const cleanUserId = cleanText(userId);
  const cleanDivision = cleanText(division || badge.division).toLowerCase();

  if (!cleanUserId || !['academy', 'federation'].includes(cleanDivision) || !badge || typeof badge !== 'object') return null;

  try {
    return await verifiedBadgeSupabaseRepo.upsertVerifiedBadgeRecord(
      verifiedBadgeSupabaseRepo.buildVerifiedBadgePayload({
        userId: cleanUserId,
        userEmail: cleanText(userEmail || badge.userEmail || '').toLowerCase(),
        userName: cleanText(userName || badge.userName || 'YH Member'),
        division: cleanDivision,
        badge,
        sourceDocumentPath: `users/${cleanUserId}/verificationBadges/${cleanDivision}`
      })
    );
  } catch (error) {
    console.error('Admin Verified Badge Supabase sync failed:', error?.message || error);
    return null;
  }
}
/* END PATCH: Admin Verified Badge Supabase helpers */

function getAdminPlazaOpportunityOwnerUid(opportunity = {}, payment = {}) {
  return cleanText(
    payment?.metadata?.ownerUid ||
    opportunity.ownerUid ||
    opportunity.authorId ||
    opportunity.authorUid ||
    opportunity.createdByUserId ||
    opportunity.createdBy ||
    opportunity.userId ||
    ''
  );
}

function getAdminPlazaOpportunityTitle(opportunity = {}, payment = {}) {
  return cleanText(
    payment?.metadata?.opportunityTitle ||
    opportunity.title ||
    opportunity.name ||
    opportunity.text ||
    opportunity.description ||
    'Plaza opportunity deal'
  ).slice(0, 220);
}

function mapAdminPlazaRequestDoc(docSnap) {
  const data = docSnap.data() || {};

  const serviceTags = Array.isArray(data.serviceTags)
    ? data.serviceTags.map((item) => cleanText(item)).filter(Boolean)
    : cleanText(data.serviceTags)
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

  const matchedEntityLabels = Array.isArray(data.matchedEntityLabels)
    ? data.matchedEntityLabels.map((item) => cleanText(item)).filter(Boolean)
    : [];

  return {
    id: docSnap.id,
    createdAt: toIso(data.createdAt) || cleanText(data.createdAt || ''),
    updatedAt: toIso(data.updatedAt) || cleanText(data.updatedAt || ''),
    resolvedAt: toIso(data.resolvedAt) || cleanText(data.resolvedAt || ''),

    status: cleanText(data.status || 'Submitted'),
    recordStatus: cleanText(data.recordStatus || 'active'),

    sourceType: cleanText(data.sourceType || 'general'),
    targetId: cleanText(data.targetId || ''),
    targetLabel: cleanText(data.targetLabel || 'General Plaza request'),
    context: cleanText(data.context || ''),
    region: cleanText(data.region || ''),

    requesterId: cleanText(data.authorId || data.createdByUserId || ''),
    requesterName: cleanText(data.authorName || data.name || 'Hustler'),
    requesterEmail: cleanText(data.authorEmail || '').toLowerCase(),

    objective: cleanText(data.objective || 'Connection request'),
    message: cleanText(data.message || ''),

    providerId: cleanText(data.providerId || ''),
    providerName: cleanText(data.providerName || ''),
    serviceCategory: cleanText(data.serviceCategory || ''),
    serviceTags,
    serviceProviderType: cleanText(data.serviceProviderType || ''),
    servicePriceType: cleanText(data.servicePriceType || ''),
    serviceDeliveryTime: cleanText(data.serviceDeliveryTime || ''),
    requestIntent: cleanText(data.requestIntent || ''),
    requestPriority: cleanText(data.requestPriority || 'normal'),

    routeKey: cleanText(data.routeKey || data.sourceType || 'general'),
    routeLabel: cleanText(data.routeLabel || data.targetLabel || 'General Plaza request'),
    matchingStatus: cleanText(data.matchingStatus || ''),
    matchingPriority: cleanText(data.matchingPriority || ''),

    adminRoutingLane: cleanText(data.adminRoutingLane || ''),
    adminAssignedToUid: cleanText(data.adminAssignedToUid || ''),
    adminAssignedToName: cleanText(data.adminAssignedToName || ''),
    adminDecision: cleanText(data.adminDecision || ''),
    adminRouteNote: cleanText(data.adminRouteNote || ''),
    adminRoutedBy: cleanText(data.adminRoutedBy || ''),
    adminRoutedAt: toIso(data.adminRoutedAt) || cleanText(data.adminRoutedAt || ''),

    headline: cleanText(data.headline || ''),
    experience: cleanText(data.experience || ''),
    portfolioLink: cleanText(data.portfolioLink || ''),

    attachmentMeta: Array.isArray(data.attachmentMeta) ? data.attachmentMeta : [],
    matchedEntityLabels,
    decisionSummary: cleanText(data.decisionSummary || ''),
    resolutionSummary: cleanText(data.resolutionSummary || ''),
    statusHistory: Array.isArray(data.statusHistory) ? data.statusHistory : []
  };
}

function normalizeAdminPlazaRequestStatus(value = '') {
  const raw = cleanText(value);

  const allowed = new Set([
    'Draft',
    'Submitted',
    'Under Review',
    'Matched',
    'Conversation Opened',
    'Closed'
  ]);

  return allowed.has(raw) ? raw : '';
}

function normalizeAdminPlazaRoutingLane(value = '') {
  const raw = cleanText(value).toLowerCase();

  if (raw === 'academy' || raw === 'academy_operator') return 'academy_operator';
  if (raw === 'plaza' || raw === 'plaza_provider') return 'plaza_provider';
  if (raw === 'federation' || raw === 'federation_escalation') return 'federation_escalation';
  if (raw === 'regional' || raw === 'regional_leader') return 'regional_leader';
  if (raw === 'conversation' || raw === 'open_conversation') return 'open_conversation';
  if (raw === 'manual' || raw === 'manual_review') return 'manual_review';

  return 'manual_review';
}

function getAdminPlazaRoutingLaneLabel(lane = '') {
  const clean = normalizeAdminPlazaRoutingLane(lane);

  const labels = {
    academy_operator: 'Academy Operator',
    plaza_provider: 'Plaza Provider',
    federation_escalation: 'Federation Escalation',
    regional_leader: 'Regional Leader',
    open_conversation: 'Open Conversation',
    manual_review: 'Manual Review'
  };

  return labels[clean] || 'Manual Review';
}

async function buildAdminPlazaRoutingDeskSnapshot(limit = 80) {
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 80, 1), 200);

  const snap = await firestore
    .collection('plazaRequests')
    .orderBy('updatedAt', 'desc')
    .limit(safeLimit)
    .get();

  const requests = snap.docs
    .map(mapAdminPlazaRequestDoc)
    .filter((item) => item.recordStatus !== 'deleted');

  const summary = requests.reduce((acc, item) => {
    const statusKey = item.status || 'Unknown';
    const laneKey = item.adminRoutingLane || item.routeKey || 'unrouted';

    acc.total += 1;
    acc.byStatus[statusKey] = (acc.byStatus[statusKey] || 0) + 1;
    acc.byLane[laneKey] = (acc.byLane[laneKey] || 0) + 1;

    if (!item.adminRoutingLane) acc.unrouted += 1;
    if (item.status === 'Submitted' || item.status === 'Under Review') acc.needsReview += 1;
    if (item.matchingPriority === 'high' || item.requestPriority === 'high') acc.highPriority += 1;

    return acc;
  }, {
    total: 0,
    unrouted: 0,
    needsReview: 0,
    highPriority: 0,
    byStatus: {},
    byLane: {}
  });

  return {
    summary,
    requests
  };
}

function buildAdminPlazaRequestRoutePatch(body = {}, adminUsername = 'admin') {
  const lane = normalizeAdminPlazaRoutingLane(body.routingLane || body.adminRoutingLane);
  const laneLabel = getAdminPlazaRoutingLaneLabel(lane);
  const nextStatus = normalizeAdminPlazaRequestStatus(body.status);
  const now = Timestamp.now();

  const routeLabel =
    cleanText(body.routeLabel) ||
    cleanText(body.targetLabel) ||
    `${laneLabel} route`;

  const matchingStatus =
    cleanText(body.matchingStatus) ||
    (lane === 'manual_review' ? 'queued_for_review' : 'routed');

  const matchingPriority =
    cleanText(body.matchingPriority) ||
    cleanText(body.requestPriority) ||
    (lane === 'federation_escalation' ? 'high' : 'normal');

  const adminDecision =
    cleanText(body.adminDecision) ||
    `Route to ${laneLabel}`;

  const decisionSummary =
    cleanText(body.decisionSummary) ||
    `Admin routed this Plaza request to ${laneLabel}.`;

  const resolutionSummary =
    cleanText(body.resolutionSummary) ||
    'Awaiting next operational action from the assigned lane.';

  const matchedEntityLabels = [
    `Route: ${laneLabel}`,
    cleanText(body.assignedToName || body.adminAssignedToName)
      ? `Assigned: ${cleanText(body.assignedToName || body.adminAssignedToName)}`
      : '',
    cleanText(body.serviceCategory)
      ? `Service: ${cleanText(body.serviceCategory)}`
      : '',
    cleanText(body.region)
      ? `Region: ${cleanText(body.region)}`
      : ''
  ].filter(Boolean);

  const patch = {
    adminRoutingLane: lane,
    adminAssignedToUid: cleanText(body.assignedToUid || body.adminAssignedToUid || ''),
    adminAssignedToName: cleanText(body.assignedToName || body.adminAssignedToName || ''),
    adminDecision,
    adminRouteNote: cleanText(body.adminRouteNote || body.adminNote || ''),
    adminRoutedBy: cleanText(adminUsername || 'admin'),
    adminRoutedAt: now,

    routeKey: lane,
    routeLabel,
    matchingStatus,
    matchingPriority,
    decisionSummary,
    resolutionSummary,
    matchedEntityLabels,

    updatedAt: now
  };

  if (nextStatus) {
    patch.status = nextStatus;
  }

  return patch;
}

async function upsertAdminPlazaOpportunityPayoutEarning({
  ownerUid = '',
  ownerEmail = '',
  ownerName = '',
  opportunityId = '',
  opportunityTitle = '',
  payment = {},
  amount = 0,
  currency = 'USD',
  grossAmount = 0,
  platformCommissionAmount = 0,
  commissionRate = 0,
  adminUsername = 'admin'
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

    payerUid: cleanText(payment.payerUid),
    payerEmail: cleanText(payment.payerEmail).toLowerCase(),
    payerName: cleanText(payment.payerName || 'Plaza Buyer'),

    grossAmount: roundAdminMoney(grossAmount),
    platformCommissionAmount: roundAdminMoney(platformCommissionAmount),
    operatorPayoutAmount: roundAdminMoney(amount),
    payoutAmount: roundAdminMoney(amount),
    amount: roundAdminMoney(amount),
    currency: cleanText(currency || 'USD').toUpperCase() || 'USD',

    commissionRate: normalizeAdminPlazaCommissionRate(commissionRate, 0),

    status: 'available',
    payoutStatus: 'unrequested',
    paymentStatus: 'paid',

    createdAt: now,
    updatedAt: now,
    approvedAt: now,
    approvedBy: cleanText(adminUsername || 'admin'),

    metadata: {
      source: 'admin_plaza_payment_settlement',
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
const ADMIN_ECONOMY_NOTIFICATION_LIMIT = 40;

function buildAdminEconomyNotification({
  id = '',
  title = '',
  text = '',
  target = 'wallet',
  targetId = '',
  color = 'var(--green)',
  avatarStr = '₿',
  sourceDivision = 'plaza',
  amount = 0,
  currency = 'USD'
} = {}) {
  const nowIso = new Date().toISOString();

  return {
    id: cleanText(id || `economy_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`),
    title: cleanText(title || 'Wallet update'),
    text: cleanText(text || 'Your Wallet has been updated.'),
    message: cleanText(text || 'Your Wallet has been updated.'),
    body: cleanText(text || 'Your Wallet has been updated.'),

    target: cleanText(target || 'wallet'),
    targetType: cleanText(target || 'wallet'),
    target_type: cleanText(target || 'wallet'),
    targetId: cleanText(targetId),
    target_id: cleanText(targetId),

    color: cleanText(color || 'var(--green)'),
    avatarStr: cleanText(avatarStr || '₿'),
    initial: cleanText(avatarStr || '₿'),

    source: 'admin-review',
    notificationType: 'wallet-payout',
    sourceDivision: cleanText(sourceDivision || 'plaza'),

    amount: roundAdminMoney(amount),
    currency: cleanText(currency || 'USD').toUpperCase() || 'USD',

    createdAt: nowIso,
    created_at: nowIso,

    isRead: false,
    is_read: false,
    read: false,
    readAt: '',
    read_at: ''
  };
}

async function appendAdminEconomyNotificationToUser(ownerUid = '', notification = {}, { requireMirror = false } = {}) {
  const cleanOwnerUid = cleanText(ownerUid);

  if (!cleanOwnerUid) return null;

  const userRef = firestore.collection('users').doc(cleanOwnerUid);
  const userSnap = await userRef.get();
  const user = userSnap.exists ? (userSnap.data() || {}) : {};

  const current = Array.isArray(user.inProductReviewNotifications)
    ? user.inProductReviewNotifications
    : [];

  const normalizedNotification = buildAdminEconomyNotification(notification);
  const notificationId = cleanText(normalizedNotification.id);

  const next = [
    normalizedNotification,
    ...current.filter((item) => cleanText(item?.id) !== notificationId)
  ].slice(0, ADMIN_ECONOMY_NOTIFICATION_LIMIT);

  await userRef.set({
    inProductReviewNotifications: next,
    updatedAt: new Date().toISOString()
  }, { merge: true });
    /* PATCH: Admin yhu_users Supabase safe write sync */
    const mirrored = await syncAdminYhuUserToSupabase(userRef, 'admin:userRef-write');
    if (requireMirror && !mirrored) throw new Error('Member notification sync was not confirmed.');
    /* END PATCH: Admin yhu_users Supabase safe write sync */

  return normalizedNotification;
}

apiRouter.post('/api/admin/economy/payments/:paymentId/settle', requireAdminSession, async (req, res) => {
  try {
    const paymentId = cleanText(req.params.paymentId);

    if (!paymentId) {
      return res.status(400).json({
        success: false,
        message: 'Missing payment id.'
      });
    }

    const payment = await paymentLedgerRepo.getPaymentRecordById(paymentId);

    const sourceDivision = cleanText(payment.sourceDivision).toLowerCase();
    const sourceFeature = cleanText(payment.sourceFeature).toLowerCase();
    const opportunityId = cleanText(payment.sourceRecordId);

    if (sourceFeature === 'verified_badge' && ['academy', 'federation'].includes(sourceDivision)) {
      const payerUid = cleanText(payment.payerUid);
      const badgeCode = sourceDivision === 'federation' ? 'YHF' : 'YHA';
      const badgeAsset = sourceDivision === 'federation'
        ? '/images/yhf%20badge.png'
        : '/images/yha%20badge.png';

      if (!payerUid) {
        return res.status(400).json({
          success: false,
          message: 'This verified badge payment has no payer user id.'
        });
      }

      const now = new Date();
      const expiresAt = new Date(now);
      expiresAt.setMonth(expiresAt.getMonth() + 1);

      const updatedPayment = await paymentLedgerRepo.updatePaymentRecordStatus(paymentId, {
        status: 'paid',
        provider: cleanText(req.body?.provider || payment.provider || 'manual'),
        paymentMethod: cleanText(req.body?.paymentMethod || payment.paymentMethod || 'manual'),
        providerStatus: 'admin_paid',
        metadata: {
          ...(payment.metadata && typeof payment.metadata === 'object' ? payment.metadata : {}),
          adminSettlement: true,
          settledBy: cleanText(req.adminSession?.username || 'admin'),
          settledAt: now.toISOString(),
          badgeActivated: true,
          badgeDivision: sourceDivision,
          badgeCode
        }
      });

      const userRef = firestore.collection('users').doc(payerUid);

      await userRef.set({
        verificationBadges: {
          [sourceDivision]: {
            active: true,
            status: 'active',
            code: badgeCode,
            division: sourceDivision,
            amountMonthly: roundAdminMoney(payment.amount || 0),
            currency: cleanText(payment.currency || 'USD').toUpperCase() || 'USD',
            interval: 'month',
            asset: badgeAsset,
            paymentLedgerId: updatedPayment.id,
            paymentStatus: 'paid',
            activatedAt: now.toISOString(),
            approvedAt: now.toISOString(),
            expiresAt: expiresAt.toISOString(),
            verifiedBy: cleanText(req.adminSession?.username || 'admin'),
            updatedAt: now.toISOString()
          }
        },
        updatedAt: now.toISOString()
      }, { merge: true });
    /* PATCH: Admin yhu_users Supabase safe write sync */
    await syncAdminYhuUserToSupabase(userRef, 'admin:userRef-write');
    /* END PATCH: Admin yhu_users Supabase safe write sync */

      /* PATCH: Admin Verified Badge Supabase settle sync */
      await syncAdminVerifiedBadgeStatusToSupabase({
        userId: payerUid,
        userEmail: payment.payerEmail,
        userName: payment.payerName,
        division: sourceDivision,
        badge: {
          active: true,
          status: 'active',
          code: badgeCode,
          division: sourceDivision,
          amountMonthly: roundAdminMoney(payment.amount || 0),
          currency: cleanText(payment.currency || 'USD').toUpperCase() || 'USD',
          interval: 'month',
          asset: badgeAsset,
          paymentLedgerId: updatedPayment.id,
          paymentStatus: 'paid',
          provider: cleanText(req.body?.provider || payment.provider || 'manual'),
          paymentMethod: cleanText(req.body?.paymentMethod || payment.paymentMethod || 'manual'),
          providerStatus: 'admin_paid',
          activatedAt: now.toISOString(),
          approvedAt: now.toISOString(),
          expiresAt: expiresAt.toISOString(),
          verifiedBy: cleanText(req.adminSession?.username || 'admin'),
          updatedAt: now.toISOString()
        }
      });

      const notification = await appendAdminEconomyNotificationToUser(payerUid, {
        id: `verified_badge_active_${sourceDivision}_${updatedPayment.id}`,
        title: `${badgeCode} badge is now active`,
        text: `Your ${badgeCode} verification badge is now active until ${expiresAt.toISOString().slice(0, 10)}.`,
        target: 'profile',
        targetId: updatedPayment.id,
        color: sourceDivision === 'federation' ? 'var(--amber)' : 'var(--blue)',
        avatarStr: badgeCode,
        sourceDivision,
        amount: roundAdminMoney(payment.amount || 0),
        currency: cleanText(payment.currency || 'USD').toUpperCase() || 'USD'
      });

      return res.json({
        success: true,
        payment: updatedPayment,
        badgeActivation: {
          division: sourceDivision,
          code: badgeCode,
          active: true,
          payerUid,
          expiresAt: expiresAt.toISOString()
        },
        notification
      });
    }

    if (sourceDivision !== 'plaza' || sourceFeature !== 'opportunity_deal') {
      return res.status(400).json({
        success: false,
        message: 'Only Plaza opportunity and verified badge payment ledgers can be settled with this action.'
      });
    }

    if (!opportunityId) {
      return res.status(400).json({
        success: false,
        message: 'This payment ledger has no linked Plaza opportunity id.'
      });
    }

    const opportunityRef = firestore.collection('plazaOpportunities').doc(opportunityId);
    const opportunitySnap = await opportunityRef.get();

    if (!opportunitySnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Linked Plaza opportunity not found.'
      });
    }

    const opportunity = opportunitySnap.data() || {};
    const ownerUid = getAdminPlazaOpportunityOwnerUid(opportunity, payment);

    if (!ownerUid) {
      return res.status(400).json({
        success: false,
        message: 'Linked Plaza opportunity has no owner/operator attached.'
      });
    }

    const currency = cleanText(payment.currency || opportunity.currency || 'USD').toUpperCase() || 'USD';
    const grossAmount = roundAdminMoney(payment.amount || opportunity.pricingAmount || 0);
    const commissionRate = normalizeAdminPlazaCommissionRate(
      payment?.metadata?.commissionRate ??
      opportunity.commissionRate ??
      opportunity.platformCommissionRate ??
      0.2,
      0.2
    );

    const platformCommissionAmount = roundAdminMoney(
      payment.platformCommissionAmount ||
      opportunity.platformCommissionAmount ||
      grossAmount * commissionRate
    );

    const operatorPayoutAmount = roundAdminMoney(
      payment.operatorPayoutAmount ||
      opportunity.operatorPayoutAmount ||
      Math.max(0, grossAmount - platformCommissionAmount)
    );

    const updatedPayment = await paymentLedgerRepo.updatePaymentRecordStatus(paymentId, {
      status: 'paid',
      provider: cleanText(req.body?.provider || payment.provider || 'manual'),
      paymentMethod: cleanText(req.body?.paymentMethod || payment.paymentMethod || 'manual'),
      providerStatus: 'admin_paid',
      metadata: {
        adminSettlement: true,
        settledBy: cleanText(req.adminSession?.username || 'admin'),
        settledAt: new Date().toISOString()
      }
    });

    const opportunityTitle = getAdminPlazaOpportunityTitle(opportunity, payment);

    await opportunityRef.set({
      pricingAmount: grossAmount,
      currency,
      commissionRate,
      platformCommissionAmount,
      operatorPayoutAmount,

      paymentLedgerId: updatedPayment.id,
      paymentLedgerStatus: 'paid',
      paymentStatus: 'paid',
      dealStatus: 'paid',
      paidAt: Timestamp.now(),
      adminSettledAt: Timestamp.now(),
      adminSettledBy: cleanText(req.adminSession?.username || 'admin'),
      updatedAt: Timestamp.now()
    }, { merge: true });

    const payoutEarning = await upsertAdminPlazaOpportunityPayoutEarning({
      ownerUid,
      ownerEmail: cleanText(opportunity.ownerEmail || opportunity.authorEmail || ''),
      ownerName: cleanText(opportunity.ownerName || opportunity.authorName || opportunity.member || 'Plaza Operator'),

      opportunityId,
      opportunityTitle,

      payment: updatedPayment,

      amount: operatorPayoutAmount,
      currency,
      grossAmount,
      platformCommissionAmount,
      commissionRate,
      adminUsername: cleanText(req.adminSession?.username || 'admin')
    });

    const settlementNotification = await appendAdminEconomyNotificationToUser(ownerUid, {
      id: `wallet_plaza_paid_${updatedPayment.id}`,
      title: 'Plaza payout is now available',
      text: `${opportunityTitle} has been marked paid. ${currency} ${operatorPayoutAmount.toFixed(2)} is now available in your Wallet under Plaza.`,
      target: 'wallet',
      targetId: updatedPayment.id,
      color: 'var(--green)',
      avatarStr: '₿',
      sourceDivision: 'plaza',
      amount: operatorPayoutAmount,
      currency
    });

    return res.json({
      success: true,
      payment: updatedPayment,
      payoutEarning,
      notification: settlementNotification,
      opportunity: {
        id: opportunityId,
        paymentLedgerId: updatedPayment.id,
        paymentLedgerStatus: 'paid',
        paymentStatus: 'paid',
        dealStatus: 'paid',
        pricingAmount: grossAmount,
        currency,
        platformCommissionAmount,
        operatorPayoutAmount
      }
    });
  } catch (error) {
    console.error('admin plaza payment settlement error:', error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to settle Plaza payment.'
    });
  }
});


apiRouter.get('/api/admin/plaza/business-chat-analytics', requireAdminSession, async (req, res) => {
  try {
    const analytics = await buildAdminBusinessChatAnalyticsSnapshot();

    return res.json({
      success: true,
      analytics
    });
  } catch (error) {
    console.error('admin business chat analytics error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to load Business Chat analytics.'
    });
  }
});

apiRouter.get('/api/admin/plaza/business-chat-reports', requireAdminSession, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 160, 1), 300);
    const statusFilter = cleanText(req.query.status || '').toLowerCase();

    let reports = await buildAdminBusinessChatReportsSnapshot(limit);

    if (statusFilter && statusFilter !== 'all') {
      reports = reports.filter((item) => cleanText(item.status).toLowerCase() === statusFilter);
    }

    return res.json({
      success: true,
      reports
    });
  } catch (error) {
    console.error('admin business chat reports list error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to load Business Chat reports.'
    });
  }
});


/* PATCH: Admin Plaza Supabase write overrides batch 1 */
apiRouter.post('/api/admin/plaza/business-chat-reports/:reportId/status', requireAdminSession, async (req, res) => {
  try {
    const result = await adminPlazaSupabaseWriteRepo.updateBusinessChatReportStatus(
      req.params.reportId,
      req.body || {},
      req.adminSession?.username || 'admin'
    );

    if (
      result?.conversation?.id &&
      typeof global.yhEmitPlazaBusinessConversationUpdated === 'function'
    ) {
      try {
        await global.yhEmitPlazaBusinessConversationUpdated(
          result.conversation.id
        );
      } catch (error) {
        console.warn(
          'Admin Plaza conversation refresh unavailable:',
          error?.message || error
        );
      }
    }

    return res.json({
      success: true,
      source: 'supabase',
      report: result.report,
      conversation: result.conversation
    });
  } catch (error) {
    console.error('admin business chat report status Supabase override error:', error);

    return res.status(error.statusCode || 500).json({
      success: false,
      source: 'supabase',
      message: error.message || 'Failed to update Business Chat report.'
    });
  }
});

apiRouter.post('/api/admin/plaza/requests/:requestId/route', requireAdminSession, async (req, res) => {
  try {
    const request = await adminPlazaSupabaseWriteRepo.routePlazaRequest(
      req.params.requestId,
      req.body || {},
      req.adminSession?.username || 'admin'
    );

    return res.json({
      success: true,
      source: 'supabase',
      request
    });
  } catch (error) {
    console.error('admin plaza request route Supabase override error:', error);

    return res.status(error.statusCode || 500).json({
      success: false,
      source: 'supabase',
      message: error.message || 'Failed to route Plaza request.'
    });
  }
});

apiRouter.get('/api/admin/plazas/listings', requireAdminSession, async (_req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const listings = await adminPlazaSupabaseRepo.listAdminPlazaListings(300);
    return res.json({ success: true, listings });
  } catch (error) {
    console.error('Admin Plaza listing queue read failed:', error);
    return res.status(503).json({ success: false, message: 'Unable to refresh Plaza listings.' });
  }
});

apiRouter.post('/api/admin/plazas/:listingId/status', requireAdminSession, async (req, res) => {
  try {
    const listing = await adminPlazaSupabaseWriteRepo.updatePlazaListingStatus(
      req.params.listingId,
      req.body || {},
      req.adminSession?.username || 'admin'
    );

    const award = listing?.reputationAward;
    if (award?.created === true || (award?.duplicate === true && award.eventKey && award.occurredAt)) {
      await recordVerifiedDivisionSquadMission({
        missionType: 'plaza_opportunities',
        eventType: 'plaza_opportunity_approved',
        sourceId: listing.id,
        ownerUid: award.ownerUserId,
        eventAt: award.occurredAt
      });
    }

    return res.json({
      success: true,
      source: 'supabase',
      listing
    });
  } catch (error) {
    console.error('admin plaza listing status Supabase override error:', error);

    return res.status(error.statusCode || 500).json({
      success: false,
      source: 'supabase',
      message: error.message || 'Failed to update Plaza listing.'
    });
  }
});
/* END PATCH: Admin Plaza Supabase write overrides batch 1 */

/* PATCH: Admin Plaza Supabase read overrides v1 */
async function buildAdminPlazaRoutingDeskSnapshot(limit = 120) {
  try {
    return await adminPlazaSupabaseRepo.buildAdminPlazaRoutingDeskSnapshot(limit);
  } catch (error) {
    console.error('buildAdminPlazaRoutingDeskSnapshot Supabase override error:', error);
    return {
      summary: {
        total: 0,
        unrouted: 0,
        needsReview: 0,
        highPriority: 0,
        byStatus: {},
        byLane: {}
      },
      requests: []
    };
  }
}

async function buildAdminBusinessChatReportsSnapshot(limit = 160) {
  try {
    return await adminPlazaSupabaseRepo.buildAdminBusinessChatReportsSnapshot(limit);
  } catch (error) {
    console.error('buildAdminBusinessChatReportsSnapshot Supabase override error:', error);
    return [];
  }
}

async function buildAdminBusinessChatAnalyticsSnapshot() {
  try {
    return await adminPlazaSupabaseRepo.buildAdminBusinessChatAnalyticsSnapshot();
  } catch (error) {
    console.error('buildAdminBusinessChatAnalyticsSnapshot Supabase override error:', error);
    return {
      totalBusinessConversations: 0,
      activeDealConversations: 0,
      reportedConversations: 0,
      openReports: 0,
      blockedConversations: 0,
      closedConversations: 0,
      uniqueBlockedUsers: 0,
      totalMessages: 0,
      reportsByStatus: {},
      source: 'supabase'
    };
  }
}
/* END PATCH: Admin Plaza Supabase read overrides v1 */

apiRouter.get('/api/admin/bootstrap', requireAdminSession, async (req, res) => {
  try {
    const state = await buildAdminBootstrapPayload();

    return res.json({
      success: true,
      state,
      user: {
        username: req.adminSession.username,
        role: req.adminSession.role
      }
    });
  } catch (error) {
    console.error('admin bootstrap error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to load admin bootstrap data.'
    });
  }
});

apiRouter.post('/api/admin/support/:ticketCode/status', requireAdminSession, async (req, res) => {
  try {
    const ticket = await adminSupportTicketsSupabaseRepo.updateSupportTicketStatus(
      req.params.ticketCode,
      req.body || {},
      req.adminSession?.username || 'admin'
    );

    return res.json({ success: true, source: 'supabase', ticket });
  } catch (error) {
    console.error('admin support ticket status update error:', error);
    return res.status(error?.statusCode || 500).json({
      success: false,
      source: 'supabase',
      message: error?.message || 'Failed to update support ticket.'
    });
  }
});

apiRouter.post('/api/admin/settings/maintenance-mode', requireAdminSession, async (req, res) => {
  try {
    const enabled =
      req.body?.enabled;

    if (
      typeof enabled !==
      'boolean'
    ) {
      return res
        .status(400)
        .json({
          success: false,
          message:
            'Maintenance mode must be true or false.'
        });
    }

    const settings =
      await adminOperationalSettingsSupabaseRepo
        .updateMaintenanceMode(
          enabled,
          {
            updatedBy:
              req.adminSession
                .username
          }
        );

    if (
      onMaintenanceModeChanged
    ) {
      try {
        await onMaintenanceModeChanged(
          settings
            .maintenanceMode ===
            true
        );
      } catch (
        callbackError
      ) {
        console.error(
          'maintenance mode runtime sync error:',
          callbackError
        );
      }
    }

    return res.json({
      success: true,
      settings,
      maintenanceMode:
        settings
          .maintenanceMode ===
        true
    });
  } catch (error) {
    console.error(
      'admin maintenance mode update error:',
      error
    );

    return res
      .status(
        error?.statusCode ||
        500
      )
      .json({
        success: false,
        message:
          error?.message ||
          'Failed to update maintenance mode.'
      });
  }
});

apiRouter.get('/api/admin/plaza/requests', requireAdminSession, async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 120, 1), 200);
    const statusFilter = cleanText(req.query.status || '');
    const laneFilter = cleanText(req.query.lane || req.query.routingLane || '');

    const desk = await buildAdminPlazaRoutingDeskSnapshot(limit);

    const requests = desk.requests.filter((item) => {
      const statusMatches = !statusFilter || item.status === statusFilter;
      const laneMatches =
        !laneFilter ||
        item.adminRoutingLane === laneFilter ||
        item.routeKey === laneFilter;

      return statusMatches && laneMatches;
    });

    return res.json({
      success: true,
      summary: desk.summary,
      requests
    });
  } catch (error) {
    console.error('admin plaza requests routing desk error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to load Plaza request routing desk.'
    });
  }
});

apiRouter.get('/api/admin/economy/payouts/:payoutId/referral-bank-destination', requireAdminSession, async (req, res) => {
  res.set('Cache-Control','private, no-store');
  if (req.adminSession?.role !== 'Super Admin') return res.sendStatus(403);
  const id = cleanText(req.params.payoutId);
  if (!/^referral_withdrawal_[0-9a-f-]{36}$/.test(id)) return res.sendStatus(404);
  const {data,error} = await yhuSupabaseAdmin.rpc('yhu_referral_bank_destination',{p_id:id});
  if (error) return res.status(503).json({success:false,message:'Bank destination is temporarily unavailable.'});
  if (!data) return res.status(404).json({success:false,message:'Bank details are available during processing only.'});
  // Audit the access without recording bank details.
  console.info('referral_payout_destination_access', { id, actor: req.adminSession.username });
  return res.json({success:true,destination:data});
});

apiRouter.post('/api/admin/economy/payouts/:payoutId/status', requireAdminSession, async (req, res) => {
  try {
    const payoutId =
      cleanText(
        req.params.payoutId
      );

    const requestedStatus =
      cleanText(
        req.body?.status
      ).toLowerCase();

    const adminNote =
      cleanText(
        req.body?.adminNote ||
        ''
      );

    const provider =
      cleanText(
        req.body?.provider ||
        ''
      );

    const method =
      cleanText(
        req.body?.method ||
        ''
      );

    const providerPaymentId =
      cleanText(
        req.body?.providerPaymentId ||
        req.body?.transferReference ||
        req.body?.adminDisbursementReference ||
        ''
      );

    const providerStatus =
      cleanText(
        req.body?.providerStatus ||
        req.body?.disbursementStatus ||
        ''
      );

    if (
      !payoutId ||
      !requestedStatus
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Missing payout id or status.'
      });
    }

    const validStatuses =
      new Set([
        'pending_review',
        'approved',
        'processing',
        'paid',
        'rejected',
        'failed'
      ]);

    if (
      !validStatuses.has(
        requestedStatus
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          'Invalid payout status.'
      });
    }

    const currentPayout =
      await paymentLedgerRepo
        .getPayoutRecordById(
          payoutId
        );

    const sourceDivision =
      cleanText(
        currentPayout.sourceDivision
      ).toLowerCase();

    const sourceFeature =
      cleanText(
        currentPayout.sourceFeature
      ).toLowerCase();

    const isPatronCommission =
      sourceDivision ===
        'plaza' &&
      sourceFeature ===
        'plaza_patron_commission';

    const currentMetadata =
      currentPayout.metadata &&
      typeof currentPayout.metadata ===
        'object'
        ? currentPayout.metadata
        : {};

    const adminUsername =
      cleanText(
        req.adminSession?.username ||
        'admin'
      );

    const adminUpdatedAt =
      new Date()
        .toISOString();

    const verificationMetadata = {};

    if (isPatronCommission) {
      const patronId =
        cleanText(
          currentMetadata.patronId
        );

      const patronPayoutRecordId =
        cleanText(
          currentMetadata
            .patronPayoutRecordId
        );

      const outcomeId =
        cleanText(
          currentMetadata.outcomeId ||
          currentPayout.sourceRecordId
        );

      const recommendationId =
        cleanText(
          currentMetadata
            .recommendationId
        );

      if (
        !patronId ||
        !patronPayoutRecordId ||
        !outcomeId ||
        !recommendationId
      ) {
        return res.status(409).json({
          success: false,
          message:
            'Patron payout verification metadata is incomplete. Do not approve this payout.'
        });
      }

      if (
        patronId !==
        cleanText(
          currentPayout.receiverUid
        )
      ) {
        return res.status(409).json({
          success: false,
          message:
            'Patron payout receiver does not match the verified Patron claim.'
        });
      }

      /*
       * Canonical Patron commission rule.
       *
       * Never trust a client-supplied commission
       * amount or percentage at admin approval.
       */
      const canonicalCommissionRate =
        10;

      const reportedGrossAmount =
        Math.max(
          0,
          toNumber(
            currentMetadata
              .reportedGrossAmount,
            0
          )
        );

      const reportedCurrency =
        cleanText(
          currentMetadata
            .reportedCurrency ||
          currentPayout.currency ||
          'USD'
        )
          .toUpperCase();

      const canonicalCommissionAmount =
        Number(
          (
            reportedGrossAmount *
            (
              canonicalCommissionRate /
              100
            )
          ).toFixed(2)
        );

      const recordedPayoutAmount =
        Number(
          toNumber(
            currentPayout.amount,
            0
          ).toFixed(2)
        );

      if (
        requestedStatus ===
          'approved'
      ) {
        if (
          reportedGrossAmount <= 0 ||
          canonicalCommissionAmount <= 0
        ) {
          return res.status(409).json({
            success: false,
            message:
              'Patron payout has no valid monetary outcome to approve.'
          });
        }

        if (
          Math.abs(
            recordedPayoutAmount -
            canonicalCommissionAmount
          ) > 0.009
        ) {
          return res.status(409).json({
            success: false,
            message:
              'Patron payout amount does not match the canonical commission calculation.'
          });
        }

        if (
          reportedCurrency !==
          cleanText(
            currentPayout.currency
          ).toUpperCase()
        ) {
          return res.status(409).json({
            success: false,
            message:
              'Patron payout currency does not match the recorded monetary outcome.'
          });
        }

        verificationMetadata
          .amountVerificationStatus =
            'verified_by_admin';

        verificationMetadata
          .verifiedGrossAmount =
            reportedGrossAmount;

        verificationMetadata
          .verifiedCommissionRate =
            canonicalCommissionRate;

        verificationMetadata
          .verifiedCommissionAmount =
            canonicalCommissionAmount;

        verificationMetadata
          .verifiedCurrency =
            reportedCurrency;

        verificationMetadata
          .verifiedBy =
            adminUsername;

        verificationMetadata
          .verifiedAt =
            adminUpdatedAt;
      }

      if (
        (
          requestedStatus ===
            'processing' ||
          requestedStatus ===
            'paid'
        ) &&
        cleanText(
          currentMetadata
            .amountVerificationStatus
        ) !==
          'verified_by_admin'
      ) {
        return res.status(409).json({
          success: false,
          message:
            'Patron payout must be admin-verified before processing or payment.'
        });
      }
    }

    const updatedPayout =
      await paymentLedgerRepo
        .updatePayoutRecordStatus(
          payoutId,
          {
            status:
              requestedStatus,

            adminNote,
            provider,
            method,
            providerPaymentId,
            providerStatus,

            metadata: {
              adminUpdatedBy:
                adminUsername,

              adminUpdatedAt,

              adminDisbursementReference:
                providerPaymentId,

              ...verificationMetadata
            }
          }
        );

    const normalizedStatus =
      cleanText(
        updatedPayout.status
      ).toLowerCase();

    let patronPayoutSync = null;
    const followUp = {
      patronPayout: 'not_applicable',
      patronOutcome: 'not_applicable',
      memberNotification: 'not_applicable'
    };
    const confirmFollowUp = async (name, action) => {
      try {
        const result = await action();
        if (!result) throw new Error('No saved result returned.');
        followUp[name] = 'confirmed';
        return result;
      } catch {
        followUp[name] = 'not_confirmed';
        console.warn('Admin payout saved; follow-up not confirmed:', name);
        return null;
      }
    };

    /*
     * Supabase is the current Patron source of truth.
     * Do not write Patron payout state back into the
     * legacy Firestore Patron collections.
     */
    if (isPatronCommission) {
      const metadata =
        updatedPayout.metadata &&
        typeof updatedPayout.metadata ===
          'object'
          ? updatedPayout.metadata
          : {};

      const patronPayoutRecordId =
        cleanText(
          metadata
            .patronPayoutRecordId
        );

      const outcomeId =
        cleanText(
          metadata.outcomeId ||
          updatedPayout.sourceRecordId
        );

      const syncUpdatedAt =
        new Date()
          .toISOString();

      const patronPayoutUpdate = {
        payoutLedgerId:
          updatedPayout.id,

        payoutLedgerStatus:
          updatedPayout.status,

        status:
          updatedPayout.status,

        reviewStatus:
          updatedPayout.status,

        adminNote,

        provider:
          cleanText(
            updatedPayout.provider ||
            provider ||
            'manual'
          ),

        providerPaymentId:
          cleanText(
            updatedPayout
              .providerPaymentId ||
            providerPaymentId ||
            ''
          ),

        amountVerificationStatus:
          cleanText(
            metadata
              .amountVerificationStatus
          ),

        verifiedGrossAmount:
          toNumber(
            metadata
              .verifiedGrossAmount,
            0
          ),

        verifiedCommissionRate:
          toNumber(
            metadata
              .verifiedCommissionRate,
            0
          ),

        verifiedCommissionAmount:
          toNumber(
            metadata
              .verifiedCommissionAmount,
            0
          ),

        verifiedCurrency:
          cleanText(
            metadata
              .verifiedCurrency
          ),

        updatedAt:
          syncUpdatedAt
      };

      if (
        normalizedStatus ===
        'approved'
      ) {
        patronPayoutUpdate
          .approvedAt =
            syncUpdatedAt;
      }

      if (
        normalizedStatus ===
        'processing'
      ) {
        patronPayoutUpdate
          .processingAt =
            syncUpdatedAt;
      }

      if (
        normalizedStatus ===
        'paid'
      ) {
        patronPayoutUpdate
          .paidAt =
            syncUpdatedAt;
      }

      if (
        normalizedStatus ===
        'rejected'
      ) {
        patronPayoutUpdate
          .rejectedAt =
            syncUpdatedAt;
      }

      if (
        normalizedStatus ===
        'failed'
      ) {
        patronPayoutUpdate
          .failedAt =
            syncUpdatedAt;
      }

      if (patronPayoutRecordId) {
        patronPayoutSync = await confirmFollowUp('patronPayout', () =>
          plazaPatronSupabaseRepo.updatePayoutRecord(patronPayoutRecordId, patronPayoutUpdate)
        );
      }

      if (outcomeId) {
        await confirmFollowUp('patronOutcome', () =>
          plazaPatronSupabaseRepo.updateIntroOutcomeRecord(
            outcomeId,
            {
              payoutLedgerId:
                updatedPayout.id,

              payoutStatus:
                updatedPayout.status,

              amountVerificationStatus:
                cleanText(
                  metadata
                    .amountVerificationStatus
                ),

              verifiedGrossAmount:
                toNumber(
                  metadata
                    .verifiedGrossAmount,
                  0
                ),

              verifiedCommissionRate:
                toNumber(
                  metadata
                    .verifiedCommissionRate,
                  0
                ),

              verifiedCommissionAmount:
                toNumber(
                  metadata
                    .verifiedCommissionAmount,
                  0
                ),

              verifiedCurrency:
                cleanText(
                  metadata
                    .verifiedCurrency
                )
            }
          )
        );
      }
    }

    const receiverUid =
      cleanText(
        updatedPayout.receiverUid
      );

    if (receiverUid) {
      const payoutStatusCopy = {
        approved:
          'Your payout has been approved and is waiting for processing.',

        processing:
          'Your payout is now processing.',

        paid:
          'Your payout has been marked as paid.',

        rejected:
          'Your payout request was rejected.',

        failed:
          'Your payout attempt failed.'
      };

      const copy =
        payoutStatusCopy[
          normalizedStatus
        ] ||
        `Your payout status is now ${updatedPayout.status}.`;

      await confirmFollowUp('memberNotification', () => appendAdminEconomyNotificationToUser(
        receiverUid,
        {
          id:
            `payout_${updatedPayout.status}_${updatedPayout.id}`,

          title:
            sourceFeature ===
              'plaza_patron_commission'
              ? 'Plaza Patron payout updated'
              : 'Payout status updated',

          text:
            `${copy}${adminNote ? ` Admin note: ${adminNote}` : ''}`,

          target:
            'wallet',

          targetId:
            updatedPayout.id,

          color:
            normalizedStatus ===
              'paid'
              ? 'var(--green)'
              : normalizedStatus ===
                    'rejected' ||
                  normalizedStatus ===
                    'failed'
                ? 'var(--red)'
                : 'var(--blue)',

          avatarStr:
            '₿',

          sourceDivision:
            updatedPayout
              .sourceDivision ||
            'wallet',

          amount:
            updatedPayout.amount,

          currency:
            updatedPayout.currency
        },
        { requireMirror: true }
      ));
    }

    return res.json({
      success: true,
      payout:
        updatedPayout,
      patronPayoutSync,
      followUp
    });
  } catch (error) {
    console.error(
      'admin payout status update error:',
      error
    );

    return res.status(
      error.statusCode ||
      error.status ||
      500
    ).json({
      success: false,
      message:
        error.message ||
        'Failed to update payout request.'
    });
  }
});


const USER_REVIEW_NOTIFICATION_LIMIT = 40;

function getApplicationReviewNotificationMeta(matchedField = '', nextStatus = '') {
  const field = cleanText(matchedField);
  const status = cleanText(nextStatus).toLowerCase();

  if (field === 'federationApplication') {
    if (status === 'approved') {
      return {
        title: 'Federation application approved',
        text: 'You now have Federation access. Open Federation and activate your strategic layer.',
        target: 'federation-status',
        color: 'var(--green)',
        avatarStr: 'F'
      };
    }

    if (status === 'waitlisted') {
      return {
        title: 'Federation application waitlisted',
        text: 'Your candidacy is still alive, but you need stronger Plaza outcomes and proof before the next review cycle.',
        target: 'federation-status',
        color: 'var(--amber)',
        avatarStr: 'F'
      };
    }

    if (status === 'rejected') {
      return {
        title: 'Federation application not approved',
        text: 'Your current Federation application was not approved. Strengthen your Plaza signal and reapply with stronger leverage.',
        target: 'federation-status',
        color: 'var(--red)',
        avatarStr: 'F'
      };
    }

    return {
      title: 'Federation application updated',
      text: `Your Federation application is now ${cleanText(nextStatus) || 'Under Review'}.`,
      target: 'federation-status',
      color: 'var(--blue)',
      avatarStr: 'F'
    };
  }
  if (field === 'plazaPatronApplication') {
    if (status === 'approved') {
      return {
        title: 'Plaza Patron application approved',
        text: 'You are now the approved Patron / Leader for your selected Plaza. Start coordinating your regional movement.',
        target: 'plaza-patron-status',
        color: 'var(--green)',
        avatarStr: 'P'
      };
    }

    if (status === 'waitlisted') {
      return {
        title: 'Plaza Patron application waitlisted',
        text: 'Your Patron application is waitlisted. Strengthen your leadership proof, local activity, and meetup plan before the next review.',
        target: 'plaza-patron-status',
        color: 'var(--amber)',
        avatarStr: 'P'
      };
    }

    if (status === 'rejected') {
      return {
        title: 'Plaza Patron application not approved',
        text: 'Your Patron application was not approved. You can improve your leadership signal and apply again later.',
        target: 'plaza-patron-status',
        color: 'var(--red)',
        avatarStr: 'P'
      };
    }

    return {
      title: 'Plaza Patron application updated',
      text: `Your Patron application is now ${cleanText(nextStatus) || 'Under Review'}.`,
      target: 'plaza-patron-status',
      color: 'var(--blue)',
      avatarStr: 'P'
    };
  }
  if (field === 'plazaApplication') {
    if (status === 'approved') {
      return {
        title: 'Plaza application approved',
        text: 'You can now enter Plaza. Complete your directory profile and activate your opportunity layer.',
        target: 'plaza-status',
        color: 'var(--green)',
        avatarStr: 'P'
      };
    }

    if (status === 'waitlisted') {
      return {
        title: 'Plaza application waitlisted',
        text: 'Your Plaza application is waitlisted. Improve your Academy profile and economic signal before the next review.',
        target: 'plaza-status',
        color: 'var(--amber)',
        avatarStr: 'P'
      };
    }

    if (status === 'rejected') {
      return {
        title: 'Plaza application not approved',
        text: 'Your Plaza application was not approved. You can submit a stronger application when your signal is clearer.',
        target: 'plaza-status',
        color: 'var(--red)',
        avatarStr: 'P'
      };
    }

    return {
      title: 'Plaza application updated',
      text: `Your Plaza application is now ${cleanText(nextStatus) || 'Under Review'}.`,
      target: 'plaza-status',
      color: 'var(--blue)',
      avatarStr: 'P'
    };
  }

  if (field === 'academyApplication') {
    if (status === 'approved') {
      return {
        title: 'Academy application approved',
        text: 'You now have Academy access. Enter Academy and continue building your roadmap and execution signal.',
        target: 'academy',
        color: 'var(--green)',
        avatarStr: 'A'
      };
    }

    if (status === 'waitlisted') {
      return {
        title: 'Academy application waitlisted',
        text: 'Your Academy application is waitlisted. Refine your entry signal before the next review cycle.',
        target: 'academy',
        color: 'var(--amber)',
        avatarStr: 'A'
      };
    }

    if (status === 'rejected') {
      return {
        title: 'Academy application not approved',
        text: 'Your Academy application was not approved. You can return with a stronger application later.',
        target: 'academy',
        color: 'var(--red)',
        avatarStr: 'A'
      };
    }

    return {
      title: 'Academy application updated',
      text: `Your Academy application is now ${cleanText(nextStatus) || 'Under Review'}.`,
      target: 'academy',
      color: 'var(--blue)',
      avatarStr: 'A'
    };
  }

  return {
    title: 'Application updated',
    text: `Your application is now ${cleanText(nextStatus) || 'Under Review'}.`,
    target: 'dashboard',
    color: 'var(--blue)',
    avatarStr: 'Y'
  };
}

function buildApplicationReviewNotification({ matchedField = '', nextStatus = '', application = {}, nowIso = '' } = {}) {
  const meta = getApplicationReviewNotificationMeta(matchedField, nextStatus);

  return {
    id: `review_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: meta.title,
    text: meta.text,
    message: meta.text,
    body: meta.text,
    target: meta.target,
    targetType: meta.target,
    target_type: meta.target,
    targetId: cleanText(application.id || ''),
    target_id: cleanText(application.id || ''),
    color: meta.color,
    avatarStr: meta.avatarStr,
    initial: meta.avatarStr,
    source: 'admin-review',
    notificationType: 'application-review',
    applicationField: cleanText(matchedField),
    applicationStatus: cleanText(nextStatus),
    isRead: false,
    is_read: false,
    read: false,
    createdAt: nowIso,
    created_at: nowIso
  };
}

function publishSavedApplicationReview(userId, records, notification) {
  if (!userId || !notification?.id || typeof global.yhEmitRealtimeNotification !== 'function') return;
  const saved = Array.isArray(records) && records.find(record => record?.data?.id === notification.id);
  if (!saved) return;
  try {
    global.yhEmitRealtimeNotification(userId, {
      ...saved.data,
      isRead: saved.is_read === true || saved.data.isRead === true,
      readAt: saved.read_at_source || saved.data.readAt
    }, 'member-system');
  } catch (error) {
    console.warn('Application review live delivery skipped:', error?.message);
  }
}

function prependUserInProductNotification(existing = [], notification = null) {
  const current = Array.isArray(existing) ? existing : [];
  const next = notification && typeof notification === 'object'
    ? [notification, ...current]
    : current;

  return next.slice(0, USER_REVIEW_NOTIFICATION_LIMIT);
}

function getFederationConnectionRequestNotificationMeta(request = {}, action = 'status') {
  const opportunityTitle = cleanText(request.opportunityTitle || 'your connection request');
  const currency = cleanText(request.currency || 'USD').toUpperCase() || 'USD';
  const pricingAmount = toNumber(request.pricingAmount, 0);
  const status = cleanText(request.status).toLowerCase();
  const paymentStatus = cleanText(request.paymentStatus).toLowerCase();

  if (action === 'match') {
    return {
      title: 'Federation request matched',
      text: `Admin matched ${opportunityTitle}. Open My Requests to review the routed opportunity and next step.`,
      color: 'var(--green)',
      avatarStr: 'F'
    };
  }

  if (action === 'deal-package') {
    if (paymentStatus === 'paid' || status === 'paid') {
      return {
        title: 'Federation request marked paid',
        text: `Your deal package for ${opportunityTitle} is marked paid. Open My Requests to continue from the live transaction state.`,
        color: 'var(--green)',
        avatarStr: 'F'
      };
    }

    return {
      title: 'Deal package ready',
      text: `A deal package for ${opportunityTitle} is now ready at ${currency} ${pricingAmount}. Open My Requests to review pricing and next steps.`,
      color: 'var(--blue)',
      avatarStr: 'F'
    };
  }

  if (status === 'matched') {
    return {
      title: 'Federation request matched',
      text: `Your request for ${opportunityTitle} is now matched. Open My Requests to review the routed connection path.`,
      color: 'var(--green)',
      avatarStr: 'F'
    };
  }

  if (status === 'pricing_sent') {
    return {
      title: 'Pricing sent',
      text: `Pricing for ${opportunityTitle} is now live. Open My Requests to review the package and decide your next step.`,
      color: 'var(--blue)',
      avatarStr: 'F'
    };
  }

  if (status === 'paid') {
    return {
      title: 'Payment confirmed',
      text: `Your request for ${opportunityTitle} is marked paid. Open My Requests to track delivery and intro progress.`,
      color: 'var(--green)',
      avatarStr: 'F'
    };
  }

  if (status === 'intro_delivered') {
    return {
      title: 'Introduction delivered',
      text: `The intro for ${opportunityTitle} has been delivered. Open My Requests to review the delivered state.`,
      color: 'var(--green)',
      avatarStr: 'F'
    };
  }

  if (status === 'completed') {
    return {
      title: 'Federation request completed',
      text: `Your request for ${opportunityTitle} has reached completion. Open My Requests to review the final state.`,
      color: 'var(--green)',
      avatarStr: 'F'
    };
  }

  if (status === 'rejected') {
    return {
      title: 'Federation request rejected',
      text: `Your request for ${opportunityTitle} was rejected. Open My Requests to review the final state and prepare a stronger next attempt.`,
      color: 'var(--red)',
      avatarStr: 'F'
    };
  }

  return {
    title: 'Federation request updated',
    text: `Your request for ${opportunityTitle} has been updated. Open My Requests to review the latest state.`,
    color: 'var(--blue)',
    avatarStr: 'F'
  };
}

async function appendFederationConnectionRequestNotificationToRequester(request = {}, action = 'status') {
  const requesterUid = cleanText(request.requesterUid);
  const requestId = cleanText(request.id);
  if (!requesterUid || !requestId) return false;

  const meta = getFederationConnectionRequestNotificationMeta(request, action);
  const createdAt = cleanText(request.updatedAt) || new Date().toISOString();
  const key = crypto.createHash('sha256').update(JSON.stringify([
    requesterUid, requestId, action, request.status, createdAt
  ])).digest('hex').slice(0, 40);
  const notification = {
    id: 'fedreq_' + key,
    title: meta.title,
    text: meta.text,
    target: 'federation-requests',
    targetId: requestId,
    color: meta.color,
    avatarStr: meta.avatarStr,
    source: 'admin-federation-connect',
    notificationType: 'federation-connect-request',
    requestStatus: cleanText(request.status || ''),
    isRead: false,
    createdAt
  };

  // The member bell reads this scoped store directly. A Supabase-only
  // member should not need a legacy Firestore user document to be notified.
  let saved;
  try {
    saved = await userNotificationsSupabaseRepo.upsertNotification(requesterUid, notification, {
      source: 'admin:federation-connect',
      sourceField: 'inProductReviewNotifications'
    });
  } catch (error) {
    console.warn('Federation request notification not saved:', error?.message);
    return false;
  }
  if (saved?.data && typeof global.yhEmitRealtimeNotification === 'function') {
    try {
      global.yhEmitRealtimeNotification(requesterUid, {
        ...saved.data,
        isRead: saved.is_read === true || saved.data.isRead === true,
        readAt: saved.read_at_source || saved.data.readAt
      }, 'member-system');
    } catch (error) {
      console.warn('Federation request notification live delivery skipped:', error?.message);
    }
  }
  return Boolean(saved);
}

/* PATCH: Supabase Patron application admin review override v1 */
apiRouter.post('/api/admin/applications/:id/review', requireAdminSession, async (req, res, next) => {
  try {
    const applicationId = cleanText(req.params.id);
    const decision = cleanText(req.body?.decision || req.body?.action).toLowerCase();

    const reviewResult = await adminPatronApplicationsSupabaseRepo.reviewPatronApplication(
      applicationId,
      decision,
      req.adminSession?.username || 'admin'
    );

    if (!reviewResult || reviewResult.handled !== true) {
      return next();
    }

    let universeReferralReward = null;

    if (reviewResult.application?.status === 'Approved' && reviewResult.userSync?.userId) {
      universeReferralReward = await qualifyUniverseReferralRewardForUser({
        referredUid: reviewResult.userSync.userId,
        qualifiedDivision: 'plazaPatronApplication',
        approvedBy: req.adminSession?.username || 'admin',
        approvalSource: 'admin_application_review:plazaPatronApplication:supabase'
      }).catch((error) => {
        console.error('Supabase Patron referral qualification error:', error);
        return null;
      });
    }

    return res.json({
      success: true,
      source: 'supabase',
      application: reviewResult.application,
      alreadyReviewed: false,
      approvalEmailSent: false,
      approvalEmailError: '',
      inProductNotificationQueued: true,
      universeReferralReward
    });
  } catch (error) {
    console.error('Supabase Patron application review override error:', error);

    return res.status(error.statusCode || 500).json({
      success: false,
      source: 'supabase',
      message: error.message || 'Failed to review Patron application.'
    });
  }
});
/* END PATCH: Supabase Patron application admin review override v1 */


/* PATCH: Admin division canonical approval repair v1 */
async function repairAdminReviewedDivisionCanonicalAccessV1({
  userRef = null,
  userId = '',
  matchedField = '',
  nextStatus = '',
  application = {},
  reviewedBy = 'admin'
} = {}) {
  if (!userRef || typeof userRef.get !== 'function' || typeof userRef.set !== 'function') {
    return null;
  }

  const cleanField = cleanText(matchedField);
  const cleanStatus = cleanText(nextStatus);
  const lowerStatus = cleanStatus.toLowerCase();
  const nowIso = new Date().toISOString();

  if (!cleanField || !cleanStatus) return null;

  const rootSnap = await userRef.get();
  if (!rootSnap.exists) return null;

  const rootUser = rootSnap.data() || {};
  const rootApplication =
    rootUser[cleanField] && typeof rootUser[cleanField] === 'object'
      ? rootUser[cleanField]
      : {};

  const baseApplication = {
    ...rootApplication,
    ...(application && typeof application === 'object' ? application : {}),
    status: cleanStatus,
    reviewedAt: application?.reviewedAt || nowIso,
    reviewedBy: cleanText(application?.reviewedBy || reviewedBy || 'admin'),
    updatedAt: nowIso
  };

  const approved = cleanStatus === 'Approved';
  const rejected = cleanStatus === 'Rejected';

  function buildCanonicalPatchForUser(targetUser = {}) {
    const existingApplication =
      targetUser[cleanField] && typeof targetUser[cleanField] === 'object'
        ? targetUser[cleanField]
        : {};

    const mergedApplication = {
      ...existingApplication,
      ...baseApplication,
      id: cleanText(existingApplication.id || baseApplication.id || ''),
      status: cleanStatus,
      reviewedAt: baseApplication.reviewedAt || nowIso,
      reviewedBy: cleanText(baseApplication.reviewedBy || reviewedBy || 'admin'),
      updatedAt: nowIso
    };

    const patch = {
      updatedAt: nowIso,
      [cleanField]: mergedApplication,
      [`${cleanField}Status`]: cleanStatus
    };

    if (cleanField === 'academyApplication') {
      patch.academyApplicationStatus = cleanStatus;
      patch.academyMembershipStatus = lowerStatus;
      patch.canEnterAcademy = approved;
      patch.hasAcademyAccess = approved;
      patch.hasRoadmapAccess = approved;
      patch.academyRoadmapAccess = approved;
      patch.roadmapApplicationStatus = approved ? 'Approved' : cleanStatus;
      patch.roadmapAccessStatus = approved ? 'unlocked' : 'locked';
      patch.accessState = approved ? 'unlocked' : 'locked';

      if (approved) {
        patch.academyMembershipApprovedAt = targetUser.academyMembershipApprovedAt || nowIso;
        patch.academyApprovedAt = targetUser.academyApprovedAt || nowIso;
        patch.academyRejectedAt = '';
      }

      if (rejected) {
        patch.academyRejectedAt = nowIso;
      }
    }

    if (cleanField === 'plazaApplication') {
      patch.plazaApplicationStatus = cleanStatus;
      patch.plazaMembershipStatus = lowerStatus;
      patch.plazaAccessStatus = lowerStatus;
      patch.canEnterPlaza = approved;
      patch.hasPlazaAccess = approved;

      if (approved) {
        patch.plazaApprovedAt = targetUser.plazaApprovedAt || nowIso;
        patch.plazaRejectedAt = '';
      }

      if (rejected) {
        patch.plazaRejectedAt = nowIso;
      }
    }

    if (cleanField === 'federationApplication') {
      patch.federationApplicationStatus = cleanStatus;
      patch.federationMembershipStatus = lowerStatus;
      patch.canEnterFederation = approved;
      patch.hasFederationAccess = approved;

      if (approved) {
        patch.federationApprovedAt = targetUser.federationApprovedAt || nowIso;
        patch.federationRejectedAt = '';
      }

      if (rejected) {
        patch.federationRejectedAt = nowIso;
      }
    }

    return patch;
  }

  const targetRefs = new Map();
  targetRefs.set(userRef.id, userRef);

  const targetEmail = cleanText(
    baseApplication.email ||
    rootUser.email ||
    rootUser.emailLower ||
    rootUser.userEmail ||
    ''
  ).toLowerCase();

  if (targetEmail) {
    const emailQueries = [
      ['email', targetEmail],
      ['emailLower', targetEmail],
      ['userEmail', targetEmail]
    ];

    for (const [field, value] of emailQueries) {
      try {
        const sameEmailSnap = await firestore
          .collection('users')
          .where(field, '==', value)
          .limit(25)
          .get();

        sameEmailSnap.docs.forEach((doc) => {
          targetRefs.set(doc.id, doc.ref);
        });
      } catch (error) {
        console.warn(`Admin same-email access repair query skipped for ${field}:`, error?.message || error);
      }
    }
  }

  const repairedUserIds = [];

  for (const [targetUserId, targetRef] of targetRefs.entries()) {
    try {
      const targetSnap = await targetRef.get();
      if (!targetSnap.exists) continue;

      const targetUser = targetSnap.data() || {};
      const patch = buildCanonicalPatchForUser(targetUser);

      await targetRef.set(patch, { merge: true });

      if (cleanField === 'academyApplication' && approved && cleanText(targetUserId)) {
        await academyFirestoreRepo.setAccessUnlocked(cleanText(targetUserId)).catch((error) => {
          console.warn('Admin canonical Academy access unlock repair skipped:', error?.message || error);
        });
      }

      await syncAdminYhuUserToSupabase(
        targetRef,
        `admin:application-review-canonical-repair:${cleanField}`
      ).catch((error) => {
        console.warn('Admin yhu_users canonical repair sync skipped:', error?.message || error);
      });

      await syncAdminAcademyMemberProfileFromFirestoreUserRef(
        targetUserId,
        targetRef
      ).catch((error) => {
        console.warn('Admin academy member canonical repair sync skipped:', error?.message || error);
      });

      repairedUserIds.push(targetUserId);
    } catch (error) {
      console.warn('Admin same-email canonical access repair skipped:', targetUserId, error?.message || error);
    }
  }

  return {
    status: cleanStatus,
    matchedField: cleanField,
    repairedUserIds
  };
}
/* END PATCH: Admin division canonical approval repair v1 */

apiRouter.post('/api/admin/applications/:id/review', requireAdminSession, async (req, res) => {
  try {
    const applicationId = cleanText(req.params.id);
    const rawDecision = cleanText(req.body?.decision || req.body?.action).toLowerCase();

    const decisionMap = {
      approve: 'Approved',
      approved: 'Approved',
      reject: 'Rejected',
      rejected: 'Rejected',
      waitlist: 'Waitlisted',
      waitlisted: 'Waitlisted'
    };

    const nextStatus = decisionMap[rawDecision];

    if (!applicationId || !nextStatus) {
      return res.status(400).json({
        success: false,
        message: 'Invalid application review request.'
      });
    }

    // Plaza and Federation applications are submitted to canonical yhu_users.

    const canonicalApplicants =
      await yhuUsersSupabaseRepo.listCanonicalUsers({ limit: 5000 });

    const plazaMatches = canonicalPlazaApplicationMatches(canonicalApplicants, applicationId);

    if (plazaMatches.length > 1) {
      return res.status(409).json({ success: false, message: 'Duplicate Plaza application ID.' });
    }

    if (plazaMatches.length === 1) {
      const userId = cleanText(plazaMatches[0].uid);
      const row = await yhuUsersSupabaseRepo.getByUid(userId);

      if (!row) {
        return res.status(404).json({ success: false, message: 'Canonical Plaza user not found.' });
      }

      if (!canonicalPlazaApplicationMatches([{ uid: userId, row }], applicationId).length) {
        return res.status(409).json({ success: false, message: 'Plaza application changed. Reload.' });
      }

      const user = canonicalApplicationRecord(row);
      const previousApplication = user.plazaApplication;
      const status = nextStatus.toLowerCase();
      const alreadyReviewed = cleanText(
        previousApplication.status || user.plazaApplicationStatus
      ).toLowerCase() === status;
      const approved = status === 'approved';
      const nowIso = new Date().toISOString();
      const reviewer = cleanText(req.adminSession?.username || 'admin');
      const application = alreadyReviewed ? previousApplication : {
        ...previousApplication,
        id: applicationId,
        status: nextStatus,
        updatedAt: nowIso,
        reviewedAt: nowIso,
        reviewedBy: reviewer,
        notes: [
          `Plaza access ${status} by admin.`,
          ...(Array.isArray(previousApplication.notes) ? previousApplication.notes : [])
        ]
      };
      const notifications = alreadyReviewed
        ? (Array.isArray(user.inProductReviewNotifications) ? user.inProductReviewNotifications : [])
        : prependUserInProductNotification(user.inProductReviewNotifications, buildApplicationReviewNotification({
            matchedField: 'plazaApplication',
            nextStatus,
            application,
            nowIso
          }));

      if (!alreadyReviewed) {
        await yhuUsersSupabaseRepo.patchByUid(userId, {
          plazaApplication: application,
          plazaApplicationStatus: nextStatus,
          plazaMembershipStatus: status,
          plazaAccessStatus: status,
          hasPlazaAccess: approved,
          canEnterPlaza: approved,
          plazaApplicationReviewedAt: nowIso,
          plazaApplicationReviewedBy: reviewer,
          ...(approved ? { plazaApprovedAt: user.plazaApprovedAt || nowIso, plazaRejectedAt: '' } : {}),
          ...(status === 'rejected' ? { plazaRejectedAt: nowIso } : {}),
          inProductReviewNotifications: notifications,
          updatedAt: nowIso
        }, {
          source: 'admin:plaza-application-review',
          expectedDataHash: row.data_hash,
          publicMetaPatch: {
            hasPlazaAccess: approved,
            canEnterPlaza: approved,
            plazaApplicationStatus: nextStatus,
            plazaMembershipStatus: status,
            plazaAccessStatus: status
          }
        });
      }

      const syncedNotifications = await userNotificationsSupabaseRepo.syncUserNotificationsFromList(
        userId,
        notifications,
        { source: 'admin:plaza-application-review', sourceField: 'inProductReviewNotifications' }
      );
      if (!alreadyReviewed) publishSavedApplicationReview(userId, syncedNotifications, notifications[0]);

      let universeReferralReward = null;
      if (approved && !alreadyReviewed) {
        universeReferralReward = await qualifyUniverseReferralRewardForUser({
          referredUid: userId,
          qualifiedDivision: 'plazaApplication',
          approvedBy: reviewer,
          approvalSource: 'admin_application_review:plazaApplication'
        }).catch(error => {
          console.error('Plaza referral qualification skipped:', error);
          return null;
        });
      }

      return res.json({
        success: true,
        application,
        alreadyReviewed,
        approvalEmailSent: false,
        approvalEmailError: '',
        inProductNotificationQueued: !alreadyReviewed && syncedNotifications.length > 0,
        universeReferralReward
      });
    }

    const federationMatches = canonicalApplicants.filter(({ row }) => {
      const record = {
        ...(row?.raw_data && typeof row.raw_data === 'object' ? row.raw_data : {}),
        ...(row?.data && typeof row.data === 'object' ? row.data : {})
      };

      return cleanText(record.federationApplication?.id) === applicationId;
    });

    if (federationMatches.length > 1) {
      return res.status(409).json({
        success: false,
        message: 'Duplicate Federation application ID.'
      });
    }

    if (federationMatches.length === 1) {
      const userId = cleanText(federationMatches[0].uid);
      const currentRow = await yhuUsersSupabaseRepo.getByUid(userId);

      if (!currentRow) {
        return res.status(404).json({
          success: false,
          message: 'Canonical Federation user not found.'
        });
      }

      const user = {
        ...(currentRow.raw_data && typeof currentRow.raw_data === 'object'
          ? currentRow.raw_data : {}),
        ...(currentRow.data && typeof currentRow.data === 'object'
          ? currentRow.data : {})
      };

      const previousApplication = user.federationApplication || {};

      if (cleanText(previousApplication.id) !== applicationId) {
        return res.status(409).json({
          success: false,
          message: 'Federation application changed. Reload.'
        });
      }

      const currentStatus = cleanText(
        previousApplication.status ||
        user.federationApplicationStatus ||
        user.federationMembershipStatus ||
        ''
      ).toLowerCase();

      if ((['approved', 'rejected'].includes(currentStatus) || (currentStatus === 'waitlisted' && nextStatus === 'Waitlisted'))) {
        if (currentStatus !== nextStatus.toLowerCase()) {
          return res.status(409).json({
            success: false,
            message: 'Federation review is finalized. Reapplication requires a new application.'
          });
        }

        await userNotificationsSupabaseRepo.syncUserNotificationsFromList(
          userId,
          Array.isArray(user.inProductReviewNotifications)
            ? user.inProductReviewNotifications
            : [],
          {
            source: 'admin:federation-review-retry',
            sourceField: 'inProductReviewNotifications'
          }
        );

        return res.json({
          success: true,
          application: previousApplication,
          alreadyReviewed: true,
          approvalEmailSent: false,
          approvalEmailError: '',
          inProductNotificationQueued: false,
          universeReferralReward: null
        });
      }

      const alreadyReviewed =
        currentStatus === nextStatus.toLowerCase();

      const nowIso = new Date().toISOString();
      const reviewer = cleanText(req.adminSession?.username || 'admin');
      const approved = nextStatus === 'Approved';

      const updatedApplication = {
        ...previousApplication,
        status: nextStatus,
        updatedAt: nowIso,
        reviewedAt: nowIso,
        reviewedBy: reviewer,
        notes: alreadyReviewed
          ? (Array.isArray(previousApplication.notes)
              ? previousApplication.notes : [])
          : [
              'Federation access ' + nextStatus.toLowerCase() + ' by admin.',
              ...(Array.isArray(previousApplication.notes)
                ? previousApplication.notes : [])
            ]
      };

      const patch = {
        federationApplication: updatedApplication,
        federationApplicationStatus: nextStatus,
        federationMembershipStatus: nextStatus.toLowerCase(),
        hasFederationAccess: approved,
        canEnterFederation: approved,
        federationApplicationReviewedAt: nowIso,
        federationApplicationReviewedBy: reviewer,
        updatedAt: nowIso
      };

      if (approved) {
        patch.federationApprovedAt = user.federationApprovedAt || nowIso;
        patch.federationRejectedAt = '';
      } else if (nextStatus === 'Rejected') {
        patch.federationRejectedAt = nowIso;
      }

      if (!alreadyReviewed) {
        patch.inProductReviewNotifications =
          prependUserInProductNotification(
            user.inProductReviewNotifications,
            buildApplicationReviewNotification({
              matchedField: 'federationApplication',
              nextStatus,
              application: updatedApplication,
              nowIso
            })
          );
      }

      await yhuUsersSupabaseRepo.patchByUid(userId, patch, {
        source: 'admin:federation-application-review',
        publicMetaPatch: {
          hasFederationAccess: approved
        }
      });

      const syncedNotifications =
        await userNotificationsSupabaseRepo.syncUserNotificationsFromList(
          userId,
          patch.inProductReviewNotifications ||
            user.inProductReviewNotifications || [],
          {
            source: 'admin:federation-application-review',
            sourceField: 'inProductReviewNotifications'
          }
        );
      if (!alreadyReviewed) publishSavedApplicationReview(userId, syncedNotifications, patch.inProductReviewNotifications?.[0]);

      let universeReferralReward = null;

      if (approved && !alreadyReviewed) {
        universeReferralReward =
          await qualifyUniverseReferralRewardForUser({
            referredUid: userId,
            qualifiedDivision: 'federationApplication',
            approvedBy: reviewer,
            approvalSource: 'admin_application_review:federationApplication'
          }).catch(error => {
            console.error('Federation referral qualification skipped:', error);
            return null;
          });
      }

      return res.json({
        success: true,
        application: updatedApplication,
        alreadyReviewed,
        approvalEmailSent: false,
        approvalEmailError: '',
        inProductNotificationQueued:
          !alreadyReviewed && syncedNotifications.length > 0,
        universeReferralReward
      });
    }

    const usersSnap = await firestore.collection('users').limit(300).get();

    let matchedUserDoc = null;
    let matchedField = '';
    let matchedApplication = null;

    usersSnap.docs.some((doc) => {
      const data = doc.data() || {};

      if (data.academyApplication?.id === applicationId) {
        matchedUserDoc = doc;
        matchedField = 'academyApplication';
        matchedApplication = data.academyApplication;
        return true;
      }

      if (data.roadmapApplication?.id === applicationId) {
        matchedUserDoc = doc;
        matchedField = 'roadmapApplication';
        matchedApplication = data.roadmapApplication;
        return true;
      }

      if (data.federationApplication?.id === applicationId) {
        matchedUserDoc = doc;
        matchedField = 'federationApplication';
        matchedApplication = data.federationApplication;
        return true;
      }

      if (data.plazaApplication?.id === applicationId) {
        matchedUserDoc = doc;
        matchedField = 'plazaApplication';
        matchedApplication = data.plazaApplication;
        return true;
      }

      if (data.plazaPatronApplication?.id === applicationId) {
        matchedUserDoc = doc;
        matchedField = 'plazaPatronApplication';
        matchedApplication = data.plazaPatronApplication;
        return true;
      }

      return false;
    });

    if (!matchedUserDoc || !matchedField || !matchedApplication) {
      return res.status(404).json({
        success: false,
        message: 'Application not found.'
      });
    }

    if (matchedField === 'roadmapApplication') {
      return res.status(400).json({
        success: false,
        message: 'Roadmap applications are now generated and unlocked automatically. Manual roadmap review is disabled.'
      });
    }

    const reviewResult = await firestore.runTransaction(async (transaction) => {
      const freshUserSnap = await transaction.get(matchedUserDoc.ref);

      if (!freshUserSnap.exists) {
        const error = new Error('Application owner not found.');
        error.statusCode = 404;
        throw error;
      }

      const freshUser = freshUserSnap.data() || {};
      const currentApplication = freshUser[matchedField] || {};

      if (cleanText(currentApplication.id) !== applicationId) {
        const error = new Error('Application not found.');
        error.statusCode = 404;
        throw error;
      }

      const previousStatus = cleanText(
        currentApplication.status ||
        freshUser[`${matchedField}Status`] ||
        ''
      ).toLowerCase();

      if (
        matchedField === 'federationApplication' &&
        ['approved', 'rejected'].includes(previousStatus)
      ) {
        const conflict = new Error(
          'Federation review is finalized. Reapplication requires a new application.'
        );
        conflict.statusCode = 409;
        throw conflict;
      }

      const approvalEmailAlreadySent = Boolean(
        freshUser.academyApprovalEmailSentAt ||
        currentApplication.approvalEmailSentAt
      );

      const approvalEmailAlreadyClaimed = Boolean(
        freshUser.academyApprovalEmailClaimedAt ||
        currentApplication.approvalEmailClaimedAt
      );

      const alreadyReviewedSameStatus = Boolean(previousStatus && previousStatus === nextStatus.toLowerCase());

      const nowIso = new Date().toISOString();

      const isFederationApplication = matchedField === 'federationApplication';
      const isPlazaApplication = matchedField === 'plazaApplication';
      const isPlazaPatronApplication = matchedField === 'plazaPatronApplication';

      const reviewLabel = isFederationApplication
        ? 'Federation access'
        : isPlazaApplication
          ? 'Plaza access'
          : isPlazaPatronApplication
            ? 'Plaza Patron leadership'
            : (matchedField === 'roadmapApplication' ? 'Roadmap' : 'Academy membership');

      const updatedApplication = {
        ...currentApplication,
        status: nextStatus,
        updatedAt: nowIso,
        reviewedAt: nowIso,
        reviewedBy: req.adminSession.username,
        notes: [
          ...(alreadyReviewedSameStatus ? [] : [`${reviewLabel} ${nextStatus.toLowerCase()} by admin.`]),
          ...(Array.isArray(currentApplication.notes) ? currentApplication.notes : [])
        ]
      };

      const updatePayload = {
        updatedAt: nowIso
      };

      if (isFederationApplication) {
        updatePayload.federationApplication = updatedApplication;
        updatePayload.federationApplicationStatus = nextStatus;
        updatePayload.federationApplicationReviewedAt = nowIso;
        updatePayload.federationApplicationReviewedBy = req.adminSession.username;
        updatePayload.federationMembershipStatus = nextStatus.toLowerCase();

        if (nextStatus === 'Approved') {
          updatePayload.hasFederationAccess = true;
          updatePayload.federationApprovedAt = nowIso;
        } else {
          updatePayload.hasFederationAccess = false;
        }
      } else if (isPlazaApplication) {
        updatePayload.plazaApplication = updatedApplication;
        updatePayload.plazaApplicationStatus = nextStatus;
        updatePayload.plazaApplicationReviewedAt = nowIso;
        updatePayload.plazaApplicationReviewedBy = req.adminSession.username;
        updatePayload.plazaMembershipStatus = nextStatus.toLowerCase();
        updatePayload.plazaAccessStatus = nextStatus.toLowerCase();

        if (nextStatus === 'Approved') {
          updatePayload.hasPlazaAccess = true;
          updatePayload.plazaApprovedAt = nowIso;
          updatePayload.plazaRejectedAt = '';
        } else {
          updatePayload.hasPlazaAccess = false;

          if (nextStatus === 'Rejected') {
            updatePayload.plazaRejectedAt = nowIso;
          }
        }
      } else if (isPlazaPatronApplication) {
        updatePayload.plazaPatronApplication = updatedApplication;
        updatePayload.plazaPatronApplicationStatus = nextStatus;
        updatePayload.plazaPatronApplicationReviewedAt = nowIso;
        updatePayload.plazaPatronApplicationReviewedBy = req.adminSession.username;
        updatePayload.plazaPatronStatus = nextStatus.toLowerCase();

        if (nextStatus === 'Approved') {
          updatePayload.hasPlazaPatronRole = true;
          updatePayload.plazaPatronApprovedAt = nowIso;
          updatePayload.plazaPatronRejectedAt = '';
          updatePayload.plazaPatronBenefits = [
            'Official Plaza Patron badge',
            'Featured profile inside assigned Plaza',
            'Priority regional directory placement',
            'Visible leadership title on Plaza Atlas and Region Hub',
            'Create and lead official Plaza meetups',
            'Host regional Plaza chat and welcome new members',
            'Route regional requests, introductions, opportunities, and collaborations',
            'Recommend high-value members for Federation review',
            'Coordinate with other Patrons across continents',
            'Earn eligibility for commission from admin-verified successful introductions',
            'Earn eligibility for bonuses from verified connection outcomes',
            'Earn eligibility for revenue share from paid meetups, sponsorships, and premium local events'
          ];
          updatePayload.plazaPatronPrivileges = [
            'lead_regional_chat',
            'create_official_meetups',
            'route_connection_requests',
            'recommend_federation_candidates',
            'receive_connection_commission_eligibility',
            'host_official_plaza_events',
            'coordinate_regional_opportunities',
            'access_patron_priority_visibility'
          ];
          updatePayload.plazaPatronCommissionPolicy = {
            introCommissionRange: '5%–15%',
            introCommissionLabel: 'Connection commission',
            meetupRevenueShare: 'Eligible',
            federationEscalationBonus: 'Eligible after verified high-value handoff',
            adminControlled: true,
            note: 'Final payout rules remain admin-controlled and can vary by deal, event, region, and verified outcome.'
          };

          const regionId = cleanText(updatedApplication.regionId || '');

          if (regionId) {
            const regionRef = firestore.collection('plazaRegions').doc(regionId);

            transaction.set(regionRef, {
              patronName: cleanText(
                updatedApplication.fullName ||
                updatedApplication.name ||
                freshUser.fullName ||
                freshUser.name ||
                freshUser.displayName ||
                freshUser.username ||
                'Plaza Patron'
              ),
              patronRole: cleanText(updatedApplication.preferredRole || 'Regional Patron'),
              patronUserId: freshUserSnap.id,
              patronStatus: 'active',
              patronContactHint: cleanText(
                updatedApplication.plazaPlan ||
                `Approved Patron / Leader for ${cleanText(updatedApplication.region || 'this Plaza')}.`
              ),
              patronBenefits: [
                'Official Plaza Patron badge',
                'Featured profile inside assigned Plaza',
                'Priority regional directory placement',
                'Visible leadership title on Plaza Atlas and Region Hub',
                'Create and lead official Plaza meetups',
                'Host regional Plaza chat and welcome new members',
                'Route regional requests, introductions, opportunities, and collaborations',
                'Recommend high-value members for Federation review',
                'Coordinate with other Patrons across continents',
                'Earn eligibility for commission from admin-verified successful introductions',
                'Earn eligibility for bonuses from verified connection outcomes',
                'Earn eligibility for revenue share from paid meetups, sponsorships, and premium local events'
              ],
              patronPrivileges: [
                'lead_regional_chat',
                'create_official_meetups',
                'route_connection_requests',
                'recommend_federation_candidates',
                'receive_connection_commission_eligibility',
                'host_official_plaza_events',
                'coordinate_regional_opportunities',
                'access_patron_priority_visibility'
              ],
              patronCommissionPolicy: {
                introCommissionRange: '5%–15%',
                introCommissionLabel: 'Connection commission',
                meetupRevenueShare: 'Eligible',
                federationEscalationBonus: 'Eligible after verified high-value handoff',
                adminControlled: true,
                note: 'Final payout rules remain admin-controlled and can vary by deal, event, region, and verified outcome.'
              },
              patronAuthority: {
                canLeadRegionalChat: true,
                canCreateOfficialMeetups: true,
                canRouteRequests: true,
                canRecommendFederationCandidates: true,
                canHostOfficialEvents: true,
                canQualifyForCommission: true
              },
              updatedAt: Timestamp.now()
            }, { merge: true });
          }
        } else {
          updatePayload.hasPlazaPatronRole = false;

          if (nextStatus === 'Rejected') {
            updatePayload.plazaPatronRejectedAt = nowIso;
          }
        }

        if (updatedApplication.id) {
          transaction.set(
            firestore.collection('plazaPatronApplications').doc(updatedApplication.id),
            {
              ...updatedApplication,
              userId: freshUserSnap.id,
              updatedAt: Timestamp.now()
            },
            { merge: true }
          );
        }
      } else {
        updatePayload.academyApplication = updatedApplication;
        updatePayload.academyApplicationStatus = nextStatus;
        updatePayload.academyApplicationReviewedAt = nowIso;
        updatePayload.academyApplicationReviewedBy = req.adminSession.username;
        updatePayload.academyMembershipStatus = nextStatus.toLowerCase();

        if (nextStatus === 'Approved') {
          updatePayload.hasAcademyAccess = true;
          updatePayload.hasRoadmapAccess = true;
          updatePayload.academyRoadmapAccess = true;
          updatePayload.roadmapAccessStatus = 'unlocked';
          updatePayload.accessState = 'unlocked';
          updatePayload.academyMembershipApprovedAt = nowIso;
          updatePayload.academyApprovedAt = nowIso;
        } else {
          updatePayload.hasAcademyAccess = false;
          updatePayload.hasRoadmapAccess = false;
          updatePayload.academyRoadmapAccess = false;

          if (nextStatus === 'Rejected') {
            updatePayload.roadmapAccessStatus = 'locked';
            updatePayload.accessState = 'locked';
            updatePayload.academyRejectedAt = nowIso;
          }
        }
      }

      let shouldSendApprovalEmail = false;
      let recipientEmail = '';
      let recipientName = '';

      if (matchedField === 'academyApplication' && nextStatus === 'Approved') {
        recipientEmail = cleanText(
          updatedApplication.email ||
          freshUser.email ||
          ''
        );

        recipientName = cleanText(
          freshUser.fullName ||
          freshUser.name ||
          freshUser.displayName ||
          updatedApplication.name ||
          freshUser.username ||
          'Member'
        );

        if (!recipientEmail) {
          updatedApplication.approvalEmailError = 'No applicant email found for the approval notification.';
          updatePayload.academyApprovalEmailError = updatedApplication.approvalEmailError;
        } else if (!alreadyReviewedSameStatus && !approvalEmailAlreadySent && !approvalEmailAlreadyClaimed) {
          shouldSendApprovalEmail = true;

          updatedApplication.approvalEmailClaimedAt = nowIso;
          updatedApplication.approvalEmailClaimedBy = req.adminSession.username;

          updatePayload.academyApprovalEmailClaimedAt = nowIso;
          updatePayload.academyApprovalEmailClaimedBy = req.adminSession.username;
        }
      }

      const reviewNotification = buildApplicationReviewNotification({
        matchedField,
        nextStatus,
        application: updatedApplication,
        nowIso
      });

      updatePayload.inProductReviewNotifications = prependUserInProductNotification(
        freshUser.inProductReviewNotifications,
        reviewNotification
      );

      updatePayload[matchedField] = updatedApplication;

      transaction.set(matchedUserDoc.ref, updatePayload, { merge: true });

      return {
        alreadyReviewed: alreadyReviewedSameStatus,
        application: updatedApplication,
        reviewNotification,
        shouldSendApprovalEmail,
        recipientEmail,
        recipientName,
        approvalEmailSent: false,
        approvalEmailError: ''
      };
    });

    /* PATCH: Admin division canonical approval repair v1 */
    await repairAdminReviewedDivisionCanonicalAccessV1({
      userRef: matchedUserDoc.ref,
      userId: matchedUserDoc.id,
      matchedField,
      nextStatus,
      application: reviewResult.application,
      reviewedBy: req.adminSession?.username || 'admin'
    });
    /* END PATCH: Admin division canonical approval repair v1 */

    /* PATCH: Admin User Notifications Supabase transaction sync */
    const syncedReviewNotifications = await syncAdminUserInProductNotificationsFromUserRef(
      matchedUserDoc.ref,
      'admin:application-review-transaction'
    );
    /* END PATCH: Admin User Notifications Supabase transaction sync */

    /* PATCH: Admin canonical access mirror sync after application review v1 */
    if (matchedField === 'academyApplication' && nextStatus === 'Approved') {
      await academyFirestoreRepo.setAccessUnlocked(matchedUserDoc.id).catch((error) => {
        console.warn('Admin Academy roadmap unlock sync skipped:', error?.message || error);
      });
    }

    await syncAdminYhuUserToSupabase(
      matchedUserDoc.ref,
      `admin:application-review:${matchedField}`
    );

    await syncAdminAcademyMemberProfileFromFirestoreUserRef(
      matchedUserDoc.id,
      matchedUserDoc.ref
    );
    /* END PATCH: Admin canonical access mirror sync after application review v1 */
    if (!reviewResult.alreadyReviewed) {
      publishSavedApplicationReview(matchedUserDoc.id, syncedReviewNotifications, reviewResult.reviewNotification);
    }

    let approvalEmailSent = false;
    let approvalEmailError = reviewResult.approvalEmailError || '';
    let responseApplication = reviewResult.application;

    if (reviewResult.shouldSendApprovalEmail) {
      try {
        await sendSystemMail({
          to: reviewResult.recipientEmail,
          subject: 'YH Universe - Academy Application Approved',
          html: renderAcademyApprovalEmail({ name: reviewResult.recipientName })
        });

        const approvalEmailSentAt = new Date().toISOString();

        responseApplication = {
          ...responseApplication,
          approvalEmailSentAt,
          approvalEmailSentTo: reviewResult.recipientEmail,
          approvalEmailError: ''
        };

        await matchedUserDoc.ref.set({
          academyApprovalEmailSentAt: approvalEmailSentAt,
          academyApprovalEmailSentTo: reviewResult.recipientEmail,
          academyApprovalEmailError: '',
          academyApplication: responseApplication
        }, { merge: true });
    /* PATCH: Admin yhu_users Supabase matched user write sync */
    await syncAdminYhuUserToSupabase(matchedUserDoc.ref, 'admin:matchedUserDoc-write');
    /* END PATCH: Admin yhu_users Supabase matched user write sync */

    /* PATCH: Academy Member Profile Supabase admin application write sync */
    await syncAdminAcademyMemberProfileFromFirestoreUserRef(matchedUserDoc.id, matchedUserDoc.ref);
    /* END PATCH: Academy Member Profile Supabase admin application write sync */

        approvalEmailSent = true;
      } catch (mailError) {
        approvalEmailError = cleanText(mailError?.message || 'Failed to send approval email.');
        console.error('academy approval email error:', mailError);

        responseApplication = {
          ...responseApplication,
          approvalEmailError
        };

        await matchedUserDoc.ref.set({
          academyApprovalEmailError: approvalEmailError,
          academyApplication: responseApplication
        }, { merge: true }).catch(() => null);
    /* PATCH: Admin yhu_users Supabase matched user write sync */
    await syncAdminYhuUserToSupabase(matchedUserDoc.ref, 'admin:matchedUserDoc-write');
    /* END PATCH: Admin yhu_users Supabase matched user write sync */

    /* PATCH: Academy Member Profile Supabase admin application write sync */
    await syncAdminAcademyMemberProfileFromFirestoreUserRef(matchedUserDoc.id, matchedUserDoc.ref);
    /* END PATCH: Academy Member Profile Supabase admin application write sync */
      }
    }

    let universeReferralReward = null;

    if (nextStatus === 'Approved' && reviewResult.alreadyReviewed !== true) {
      universeReferralReward = await qualifyUniverseReferralRewardForUser({
        referredUid: matchedUserDoc.id,
        qualifiedDivision: matchedField,
        approvedBy: req.adminSession?.username || 'admin',
        approvalSource: `admin_application_review:${matchedField}`
      }).catch((error) => {
        console.error('universe referral qualification error:', error);
        return null;
      });
    }

    return res.json({
      success: true,
      application: responseApplication,
      alreadyReviewed: reviewResult.alreadyReviewed === true,
      approvalEmailSent,
      approvalEmailError,
      inProductNotificationQueued: reviewResult.alreadyReviewed !== true,
      universeReferralReward
    });
  } catch (error) {
    console.error('admin application review error:', error);

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message || 'Failed to review application.'
    });
  }
});
  /* PATCH: Admin Academy Member Profile Supabase helpers */
async function syncAdminAcademyMemberProfileFromFirestoreUserRef(userId = '', userRef = null) {
  const cleanUserId = cleanText(userId);

  if (!cleanUserId || !userRef || typeof userRef.get !== 'function') return null;

  try {
    const snap = await userRef.get();
    if (!snap.exists) return null;

    return academyMemberProfileSupabaseRepo.upsertProfileFromUserData(
      cleanUserId,
      snap.data() || {}
    );
  } catch (error) {
    console.warn('Admin academy member profile Supabase write sync skipped:', error?.message || error);
    return null;
  }
}
/* END PATCH: Admin Academy Member Profile Supabase helpers */

/* PATCH: Admin yhu_users Supabase safe write sync helper */
async function syncAdminYhuUserToSupabase(userRef = null, source = 'admin') {
    try {
        return await yhuUsersSupabaseRepo.syncFromFirestoreUserRef(userRef, { source });
    } catch (error) {
        console.warn('Admin yhu_users Supabase sync skipped:', error?.message || error);
        return null;
    }
}
/* END PATCH: Admin yhu_users Supabase safe write sync helper */

apiRouter.post('/api/admin/members/:id/status', requireAdminSession, async (req, res) => {
  try {
    const memberId = cleanText(req.params.id);
    const nextStatus = cleanText(req.body?.status);

    if (!memberId || !nextStatus) {
      return res.status(400).json({
        success: false,
        message: 'Member id and status are required.'
      });
    }

    const userRef = firestore.collection('users').doc(memberId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Member not found.'
      });
    }

    await userRef.set({
      status: nextStatus,
      memberStatus: nextStatus,
      updatedAt: new Date().toISOString()
    }, { merge: true });
    /* PATCH: Admin yhu_users Supabase safe write sync */
    await syncAdminYhuUserToSupabase(userRef, 'admin:userRef-write');
    /* END PATCH: Admin yhu_users Supabase safe write sync */

    /* PATCH: Academy Member Profile Supabase admin write sync */
    await syncAdminAcademyMemberProfileFromFirestoreUserRef(memberId, userRef);
    /* END PATCH: Academy Member Profile Supabase admin write sync */

    const normalizedNextStatus = cleanText(nextStatus).toLowerCase();
    let universeReferralReward = null;

    if (['approved', 'active', 'verified'].includes(normalizedNextStatus)) {
      universeReferralReward = await qualifyUniverseReferralRewardForUser({
        referredUid: memberId,
        qualifiedDivision: 'universe',
        approvedBy: req.adminSession?.username || 'admin',
        approvalSource: 'admin_member_status'
      }).catch((error) => {
        console.error('universe referral member-status qualification error:', error);
        return null;
      });
    }

    return res.json({
      success: true,
      status: nextStatus,
      universeReferralReward
    });
  } catch (error) {
    console.error('admin member status error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update member status.'
    });
  }
});

apiRouter.post('/api/admin/academy/:memberId/nudge', requireAdminSession, async (req, res) => {
  try {
    const memberId = cleanText(req.params.memberId);
    if (!memberId) {
      return res.status(400).json({
        success: false,
        message: 'Member id is required.'
      });
    }

    const userRef = firestore.collection('users').doc(memberId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Academy member not found.'
      });
    }

    const user = userSnap.data() || {};
    const memberName = cleanText(
      user.fullName || user.name || user.displayName || user.username || 'Academy Member'
    );
    const nowIso = new Date().toISOString();

    await userRef.set({
      adminAcademyLastCheckIn: 'Nudge sent',
      updatedAt: nowIso
    }, { merge: true });
    /* PATCH: Admin yhu_users Supabase safe write sync */
    await syncAdminYhuUserToSupabase(userRef, 'admin:userRef-write');
    /* END PATCH: Admin yhu_users Supabase safe write sync */

    /* PATCH: Academy Member Profile Supabase admin write sync */
    await syncAdminAcademyMemberProfileFromFirestoreUserRef(memberId, userRef);
    /* END PATCH: Academy Member Profile Supabase admin write sync */

    await createAdminBroadcastWithSupabaseSync({
      audience: memberName,
      subject: 'Manual roadmap nudge',
      message: `Admin sent a roadmap nudge to ${memberName}.`,
      sentAt: nowIso,
      createdBy: req.adminSession.username
    });

    return res.json({ success: true });
  } catch (error) {
    console.error('admin academy nudge error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to send academy nudge.'
    });
  }
});

apiRouter.post('/api/admin/academy/:memberId/track', requireAdminSession, async (req, res) => {
  try {
    const memberId = cleanText(req.params.memberId);
    if (!memberId) {
      return res.status(400).json({
        success: false,
        message: 'Member id is required.'
      });
    }

    const userRef = firestore.collection('users').doc(memberId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Academy member not found.'
      });
    }

    await userRef.set({
      adminAcademyStatus: 'On Track',
      updatedAt: new Date().toISOString()
    }, { merge: true });
    /* PATCH: Admin yhu_users Supabase safe write sync */
    await syncAdminYhuUserToSupabase(userRef, 'admin:userRef-write');
    /* END PATCH: Admin yhu_users Supabase safe write sync */

    /* PATCH: Academy Member Profile Supabase admin write sync */
    await syncAdminAcademyMemberProfileFromFirestoreUserRef(memberId, userRef);
    /* END PATCH: Academy Member Profile Supabase admin write sync */

    return res.json({ success: true });
  } catch (error) {
    console.error('admin academy track error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update academy status.'
    });
  }
});
function getAcademyRoutedMissionNotificationMeta(action = '', data = {}) {
  const cleanAction = cleanText(action).toLowerCase();
  const title = cleanText(data.title || data.routedSourceTitle || data.companyName || 'Academy routed mission');
  const decision = cleanText(data.decision || '').toLowerCase();
  const payoutAmount = toNumber(data.operatorPayoutAmount, 0);
  const currency = cleanText(data.currency || 'USD').toUpperCase() || 'USD';

  if (cleanAction === 'routed') {
    return {
      title: 'New Academy mission assigned',
      text: `Admin assigned you a new mission: ${title}. Open Academy Missions and check Assigned Missions.`,
      color: 'var(--blue)',
      avatarStr: 'A',
      status: 'assigned'
    };
  }

  if (cleanAction === 'submitted') {
    return {
      title: 'Academy mission submitted',
      text: `Your mission "${title}" has been submitted for admin review.`,
      color: 'var(--amber)',
      avatarStr: 'A',
      status: 'submitted'
    };
  }

  if (cleanAction === 'reviewed') {
    if (decision === 'approved') {
      return {
        title: 'Academy mission approved',
        text: payoutAmount > 0
          ? `Your mission "${title}" was approved. Earnings added: ${currency} ${payoutAmount}.`
          : `Your mission "${title}" was approved.`,
        color: 'var(--green)',
        avatarStr: 'A',
        status: 'approved'
      };
    }

    if (decision === 'revision_requested') {
      return {
        title: 'Academy mission needs revision',
        text: `Admin requested a revision for "${title}". Open Assigned Missions and review the admin note.`,
        color: 'var(--amber)',
        avatarStr: 'A',
        status: 'revision_requested'
      };
    }

    if (decision === 'rejected') {
      return {
        title: 'Academy mission rejected',
        text: `Admin rejected "${title}". Open Assigned Missions and review the reason.`,
        color: 'var(--red)',
        avatarStr: 'A',
        status: 'rejected'
      };
    }
  }

  return {
    title: 'Academy mission updated',
    text: `Your Academy mission "${title}" has been updated.`,
    color: 'var(--blue)',
    avatarStr: 'A',
    status: 'updated'
  };
}

async function appendAcademyRoutedMissionNotificationToOperator(memberId = '', payload = {}) {
  const operatorUid = cleanText(memberId);
  if (!operatorUid) return false;

  const userRef = firestore.collection('users').doc(operatorUid);
  const userSnap = await userRef.get();

  if (!userSnap.exists) return false;

  const user = userSnap.data() || {};
  const nowIso = new Date().toISOString();
  const meta = getAcademyRoutedMissionNotificationMeta(payload.action, payload);

  const notification = {
    id: `academy_mission_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title: meta.title,
    text: meta.text,
    message: meta.text,
    body: meta.text,
    target: 'academy-assigned-missions',
    targetType: 'academy-assigned-missions',
    target_type: 'academy-assigned-missions',
    targetId: cleanText(payload.leadId || payload.missionId || ''),
    target_id: cleanText(payload.leadId || payload.missionId || ''),
    color: meta.color,
    avatarStr: meta.avatarStr,
    initial: meta.avatarStr,
    source: 'admin-academy-missions',
    notificationType: 'academy-routed-mission',
    missionId: cleanText(payload.leadId || payload.missionId || ''),
    missionStatus: cleanText(meta.status),
    sourceDivision: cleanText(payload.sourceDivision || ''),
    isRead: false,
    is_read: false,
    read: false,
    createdAt: nowIso,
    created_at: nowIso
  };

  await userRef.set({
    inProductReviewNotifications: prependUserInProductNotification(
      user.inProductReviewNotifications,
      notification
    ),
    updatedAt: nowIso
  }, { merge: true });
  /* PATCH: Admin User Notifications Supabase sync after Firestore write */
  await syncAdminUserInProductNotificationsFromUserRef(userRef, 'admin:user-notification-write');
  /* END PATCH: Admin User Notifications Supabase sync after Firestore write */
    /* PATCH: Admin yhu_users Supabase safe write sync */
    await syncAdminYhuUserToSupabase(userRef, 'admin:userRef-write');
    /* END PATCH: Admin yhu_users Supabase safe write sync */

  return true;
}

/* PATCH: Admin Academy Lead Supabase dual-sync helpers */
function adminAcademyLeadDualSyncText(value = '', fallback = '') {
  if (value === null || value === undefined) return fallback;
  return String(value).trim();
}

async function syncAdminAcademyLeadToSupabaseRecord(memberId = '', lead = {}, options = {}) {
  const cleanMemberId = adminAcademyLeadDualSyncText(memberId);
  const leadId = adminAcademyLeadDualSyncText(lead?.id || lead?.leadId);

  if (!cleanMemberId || !leadId || !academyLeadSupabaseRepo?.buildAcademyLeadPayload) {
    return null;
  }

  try {
    const sourceDocumentPath = `users/${cleanMemberId}/academyLeadMissions/${leadId}`;

    const payload = academyLeadSupabaseRepo.buildAcademyLeadPayload({
      sourceCollectionPath: `users/${cleanMemberId}/academyLeadMissions`,
      sourceCollectionRoot: 'academyLeadMissions',
      sourceDocumentId: leadId,
      sourceDocumentPath,
      ownerUserId: cleanMemberId,
      data: {
        ...(lead && typeof lead === 'object' ? lead : {}),
        id: leadId,
        ownerUid: lead?.ownerUid || cleanMemberId,
        ownerUserId: lead?.ownerUserId || cleanMemberId,
        dualSyncedFrom: adminAcademyLeadDualSyncText(options.source || 'admin-academy-lead'),
        dualSyncedAt: new Date().toISOString()
      }
    });

    return await academyLeadSupabaseRepo.upsertAcademyLeadRecord(payload);
  } catch (error) {
    console.error('Admin Academy lead Supabase dual-sync failed:', error?.message || error);
    return null;
  }
}

async function syncAdminAcademyPayoutToSupabaseRecord(memberId = '', payout = {}, options = {}) {
  const cleanMemberId = adminAcademyLeadDualSyncText(memberId);
  const payoutId = adminAcademyLeadDualSyncText(payout?.id || payout?.payoutId || payout?.leadId);

  if (!cleanMemberId || !payoutId || !academyLeadSupabaseRepo?.buildAcademyLeadPayload) {
    return null;
  }

  try {
    const sourceDocumentPath = `users/${cleanMemberId}/academyLeadPayouts/${payoutId}`;

    const payload = academyLeadSupabaseRepo.buildAcademyLeadPayload({
      sourceCollectionPath: `users/${cleanMemberId}/academyLeadPayouts`,
      sourceCollectionRoot: 'academyLeadPayouts',
      sourceDocumentId: payoutId,
      sourceDocumentPath,
      ownerUserId: cleanMemberId,
      data: {
        ...(payout && typeof payout === 'object' ? payout : {}),
        id: payoutId,
        ownerUid: payout?.ownerUid || cleanMemberId,
        ownerUserId: payout?.ownerUserId || cleanMemberId,
        dualSyncedFrom: adminAcademyLeadDualSyncText(options.source || 'admin-academy-payout'),
        dualSyncedAt: new Date().toISOString()
      }
    });

    return await academyLeadSupabaseRepo.upsertAcademyLeadRecord(payload);
  } catch (error) {
    console.error('Admin Academy payout Supabase dual-sync failed:', error?.message || error);
    return null;
  }
}
/* END PATCH: Admin Academy Lead Supabase dual-sync helpers */

apiRouter.post('/api/admin/academy/route-opportunity-mission', requireAdminSession, async (req, res) => {
  try {
    const body = req.body || {};
    const sourceType = cleanText(body.sourceType).toLowerCase();
    const sourceId = cleanText(body.sourceId);
    const memberId = cleanText(body.memberId || body.operatorId);
    const customMissionBrief = cleanText(body.missionBrief);

    if (!sourceType || !sourceId || !memberId) {
      return res.status(400).json({
        success: false,
        message: 'sourceType, sourceId, and memberId are required.'
      });
    }

    const userRef = firestore.collection('users').doc(memberId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Academy operator not found.'
      });
    }

    const operator = userSnap.data() || {};
    const operatorName = cleanText(
      operator.fullName ||
      operator.name ||
      operator.displayName ||
      operator.username ||
      memberId
    );

    let sourceRef = null;
    let sourceSnap = null;
    let sourceData = null;
    let plazaSupabaseRow = null;
    let sourceRecordPath = '';
    let sourceCollection = '';
    let sourceDivision = '';
    let sourceFeature = '';
    let missionType = '';
    let accessScopes = ['academy'];
    let networkTags = ['admin-routed'];
    let title = '';
    let description = '';
    let ownerName = '';
    let sourceStatus = '';
    let currency = 'USD';
    let valueAmount = 0;
    let commissionRate = 0;
    let commissionAmount = 0;
    let operatorPayoutAmount = 0;
    let region = '';
    let typeLabel = '';
    let academyNeed = '';

    if (sourceType === 'plaza' || sourceType === 'plaza_listing' || sourceType === 'plaza-opportunity') {
      sourceCollection = 'plazaOpportunities';
      sourceDivision = 'plaza';
      sourceFeature = 'opportunities';
      missionType = 'plaza_job';
      accessScopes = ['academy', 'plazas'];
      networkTags = ['admin-routed', 'plaza-job'];

      plazaSupabaseRow = await adminPlazaSupabaseWriteRepo.getRawRecord('opportunity', sourceId);

      if (plazaSupabaseRow) {
        const plazaData = plazaSupabaseRow.data && typeof plazaSupabaseRow.data === 'object'
          ? plazaSupabaseRow.data
          : {};

        sourceData = {
          ...plazaData,
          title: cleanText(plazaData.title || plazaSupabaseRow.title || ''),
          text: cleanText(plazaData.text || plazaSupabaseRow.body || ''),
          description: cleanText(plazaData.description || plazaSupabaseRow.summary || ''),
          authorName: cleanText(plazaData.authorName || plazaData.ownerName || ''),
          ownerName: cleanText(plazaData.ownerName || plazaData.authorName || ''),
          status: cleanText(plazaData.status || plazaSupabaseRow.status || ''),
          region: cleanText(plazaData.region || plazaSupabaseRow.region || 'Global')
        };

        sourceRecordPath = 'yhu_plaza_records/opportunity/' + sourceId;
      } else {
        sourceRef = firestore.collection(sourceCollection).doc(sourceId);
        sourceSnap = await sourceRef.get();

        if (!sourceSnap.exists) {
          return res.status(404).json({
            success: false,
            message: 'Plaza opportunity not found.'
          });
        }

        sourceData = sourceSnap.data() || {};
        sourceRecordPath = sourceCollection + '/' + sourceId;
      }
      title = cleanText(sourceData.title || 'Plaza opportunity');
      description = cleanText(sourceData.text || sourceData.description || '');
      ownerName = cleanText(sourceData.authorName || sourceData.ownerName || sourceData.member || 'Plaza Member');
      sourceStatus = cleanText(sourceData.status || sourceData.reviewStatus || '');
      currency = cleanText(sourceData.currency || 'USD').toUpperCase() || 'USD';
      valueAmount = Math.max(
        toNumber(sourceData.budgetMax, 0),
        toNumber(sourceData.budgetMin, 0)
      );
      commissionRate = toNumber(sourceData.commissionRate, 0);
      commissionAmount = valueAmount > 0 && commissionRate > 0
        ? Math.round((valueAmount * commissionRate) / 100)
        : 0;
      region = cleanText(sourceData.region || 'Global');
      typeLabel = cleanText(sourceData.type || 'Plaza Opportunity');
      academyNeed = cleanText(
        sourceData.academyMissionNeed ||
        sourceData.operatorNeed ||
        sourceData.monetizationNote ||
        description
      );
    } else if (sourceType === 'federation' || sourceType === 'federation_deal_room' || sourceType === 'federation-deal-room') {
      sourceCollection = 'federationDealRooms';
      sourceDivision = 'federation';
      sourceFeature = 'deal_rooms';
      missionType = 'federation_task';
      accessScopes = ['academy', 'federation'];
      networkTags = ['admin-routed', 'federation-task'];

      sourceRef = firestore.collection(sourceCollection).doc(sourceId);
      sourceSnap = await sourceRef.get();

      if (!sourceSnap.exists) {
        return res.status(404).json({
          success: false,
          message: 'Federation Deal Room not found.'
        });
      }

      sourceData = sourceSnap.data() || {};
      title = cleanText(sourceData.title || 'Federation Deal Room');
      description = cleanText(sourceData.description || '');
      ownerName = cleanText(sourceData.creatorName || 'Federation Member');
      sourceStatus = cleanText(sourceData.adminStatus || sourceData.dealStatus || '');
      currency = cleanText(sourceData.currency || 'USD').toUpperCase() || 'USD';
      valueAmount = toNumber(sourceData.expectedValueAmount, 0);
      commissionRate = toNumber(sourceData.platformCommissionRate, 0);
      commissionAmount = toNumber(
        sourceData.platformCommissionAmount,
        valueAmount > 0 && commissionRate > 0
          ? Math.round((valueAmount * commissionRate) / 100)
          : 0
      );
      region = 'Federation';
      typeLabel = cleanText(sourceData.roomType || 'Federation Deal Room');
      academyNeed = cleanText(sourceData.academyMissionNeed || sourceData.partnerNeed || description);
    } else {
      return res.status(400).json({
        success: false,
        message: 'Invalid sourceType. Use plaza or federation_deal_room.'
      });
    }

    const missionBrief = customMissionBrief || academyNeed || description || 'Admin-routed Academy operator mission.';
    const now = Timestamp.now();
    const nowIso = new Date().toISOString();

    const createdLead = await academyFirestoreRepo.createLeadMissionLead(memberId, {
      tier: sourceDivision === 'federation' ? 'Strategic Task' : 'Opportunity',
      companyName: title,
      companyWebsite: '',
      contactName: ownerName,
      contactRole: typeLabel,
      contactType: missionType,
      email: '',
      phone: '',
      city: region,
      country: '',
      sourceMethod: `admin_routed_${sourceDivision}`,
      callOutcome: 'Assigned by admin',
      interestLevel: 'high',
      rapportLevel: 'admin-routed',
      pipelineStage: 'assigned',
      priority: sourceDivision === 'federation' ? 'high' : 'medium',
      nextAction: missionBrief,
      channel: 'admin',
      taskStatus: 'assigned',
      callType: 'opportunity_mission',
      objection: '',
      notes: [
        `Source: ${sourceDivision} / ${sourceFeature} / ${sourceId}`,
        description,
        missionBrief
      ].filter(Boolean).join('\n\n'),
      followUpDueDate: '',

      sellerPriceAmount: 0,
      currency,
      universeCommissionRate: commissionRate,
      saleEnabled: false,

      sourceDivision,
      sourceFeature,
      sourceRecordId: sourceId,
      sourceRecordPath: sourceRecordPath || `${sourceCollection}/${sourceId}`,
      routedFromAdmin: true,
      routedSourceTitle: title,
      assignedByAdmin: cleanText(req.adminSession?.username || 'admin'),
      assignedAt: now,
      assignmentStatus: 'assigned',
      missionType,
      missionBrief,
      academyMissionNeed: academyNeed,
      opportunityOwnerName: ownerName,
      opportunityValueAmount: valueAmount,
      platformCommissionRate: commissionRate,
      platformCommissionAmount: commissionAmount,
      operatorPayoutAmount,

      accessScopes,
      federationReady: sourceDivision === 'federation',
      plazaReady: sourceDivision === 'plaza',
      federationListingStatus: sourceDivision === 'federation' ? 'admin_routed' : 'not_listed',
      networkTags,
      strategicValue: sourceDivision === 'federation' ? 'high' : 'medium',
      status: 'active'
    });

    await userRef.collection('academyLeadMissions').doc(createdLead.id).set({
      sourceStatusAtRouting: sourceStatus,
      routedFromAdmin: true,
      assignedByAdmin: cleanText(req.adminSession?.username || 'admin'),
      assignedAt: now,
      updatedAt: now
    }, { merge: true });

    const academyRouteMarker = {
      routedToAcademy: true,
      lastRoutedAcademyMissionId: createdLead.id,
      lastRoutedAcademyMemberId: memberId,
      lastRoutedAcademyMemberName: operatorName,
      lastRoutedAcademyAt: now,
      lastRoutedAcademyBy: cleanText(req.adminSession?.username || 'admin'),
      updatedAt: now
    };

    if (plazaSupabaseRow) {
      await adminPlazaSupabaseWriteRepo.updateRawRecord('opportunity', sourceId, {
        data: {
          ...academyRouteMarker,
          lastRoutedAcademyAt: nowIso,
          updatedAt: nowIso
        },
        updated_at_source: nowIso
      });
    } else {
      await sourceRef.set(academyRouteMarker, { merge: true });
    }

    await createAdminBroadcastWithSupabaseSync({
      audience: operatorName,
      subject: 'Academy Opportunity Mission routed',
      message: `Admin routed ${title} from ${sourceDivision} to ${operatorName}.`,
      sentAt: nowIso,
      createdBy: cleanText(req.adminSession?.username || 'admin')
    });

    await appendAcademyRoutedMissionNotificationToOperator(memberId, {
      action: 'routed',
      leadId: createdLead.id,
      title,
      sourceDivision,
      sourceFeature,
      missionType,
      currency,
      operatorPayoutAmount
    });

    const freshLead = await academyFirestoreRepo.getLeadMissionLeadById(memberId, createdLead.id);

    await universeCollectionMirrorRepo.mirrorAcademyLead({
        action: 'admin_routed',
        operatorUid: memberId,
        operator: {
            id: memberId,
            name: operatorName
        },
        lead: freshLead
    });

    /* PATCH: Admin routed Academy mission Supabase dual-sync */
    await syncAdminAcademyLeadToSupabaseRecord(
      memberId,
      freshLead,
      { source: 'admin-route-opportunity-mission' }
    );
    /* END PATCH: Admin routed Academy mission Supabase dual-sync */


    return res.json({
        success: true,
        message: 'Opportunity routed to Academy Mission.',
        mission: freshLead,
        memberId,
        sourceType: sourceDivision,
        sourceId
    });
  } catch (error) {
    console.error('admin route opportunity mission error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to route opportunity to Academy Mission.'
    });
  }
});
/* PATCH: YHU admin lead review reason, tier payout and routing v1 */
const YHU_ADMIN_LEAD_REVIEW_PAYOUT_RULES = Object.freeze({
  tier1: 9,
  tier2: 6,
  tier3: 3,
  level1: 9,
  level2: 6,
  level3: 3,
  currency: 'USD'
});

function normalizeAdminLeadReviewDecisionV1(value = '') {
  const raw = cleanText(value).toLowerCase().replace(/[\s-]+/g, '_');

  if (raw === 'approve' || raw === 'approved') return 'approved';
  if (raw === 'reject' || raw === 'rejected') return 'rejected';
  if (raw === 'revision' || raw === 'needs_revision' || raw === 'revision_requested') return 'revision_requested';

  return raw;
}

function normalizeAdminLeadReviewTierV1(value = '', lead = {}) {
  const raw = cleanText(
    value ||
    lead.tier ||
    lead.leadTier ||
    lead.contactTier ||
    lead.payoutTier ||
    lead.level ||
    lead.leadLevel ||
    lead.strategicValue ||
    lead.priority ||
    ''
  ).toLowerCase().replace(/[\s-]+/g, '_');

  if (['tier1', 'tier_1', 't1', 'level1', 'level_1', 'l1', 'high', 'hot', 'premium', 'strategic', 'enterprise', 'vip'].includes(raw)) return 'tier1';
  if (['tier2', 'tier_2', 't2', 'level2', 'level_2', 'l2', 'medium', 'warm', 'standard', 'qualified'].includes(raw)) return 'tier2';
  if (['tier3', 'tier_3', 't3', 'level3', 'level_3', 'l3', 'low', 'cold', 'basic', 'normal'].includes(raw)) return 'tier3';

  return '';
}

function getAdminLeadTierPayoutInfoV1(lead = {}) {
  const tier = normalizeAdminLeadReviewTierV1('', lead);
  const fallbackAmount = Math.max(0, toNumber(lead.operatorPayoutAmount || lead.payoutAmount || 0, 0));
  const amount = tier
    ? Number(YHU_ADMIN_LEAD_REVIEW_PAYOUT_RULES[tier] || 0)
    : fallbackAmount;

  return {
    tier: tier || 'manual_fallback',
    amount: Math.max(0, toNumber(amount, 0)),
    currency: cleanText(lead.currency || YHU_ADMIN_LEAD_REVIEW_PAYOUT_RULES.currency || 'USD').toUpperCase() || 'USD',
    rule: tier ? 'backend_tier_rule' : 'existing_record_fallback',
    source: tier ? 'tier' : 'existing_record'
  };
}

function adminLeadReviewScopeSetV1(lead = {}) {
  const values = [
    ...(Array.isArray(lead.accessScopes) ? lead.accessScopes : []),
    ...(Array.isArray(lead.networkScopes) ? lead.networkScopes : []),
    ...(Array.isArray(lead.divisionScopes) ? lead.divisionScopes : []),
    lead.sourceDivision,
    lead.targetDivision,
    lead.routeDivision
  ];

  return new Set(values.map((item) => cleanText(item).toLowerCase()).filter(Boolean));
}

function shouldAdminLeadAutoRouteToPlazaV1(lead = {}) {
  const scopes = adminLeadReviewScopeSetV1(lead);
  return lead.plazaReady === true || lead.routeToPlaza === true || scopes.has('plaza') || scopes.has('plazas');
}

function shouldAdminLeadAutoRouteToFederationV1(lead = {}) {
  const scopes = adminLeadReviewScopeSetV1(lead);
  return lead.federationReady === true || lead.routeToFederation === true || scopes.has('federation');
}

function adminLeadReviewTitleV1(lead = {}, leadId = '') {
  return cleanText(
    lead.routedSourceTitle ||
    lead.title ||
    lead.companyName ||
    lead.opportunityTitle ||
    lead.contactName ||
    leadId ||
    'Academy lead mission'
  );
}

function adminLeadReviewSummaryV1(lead = {}) {
  return cleanText(
    lead.missionBrief ||
    lead.academyMissionNeed ||
    lead.description ||
    lead.notes ||
    lead.nextAction ||
    ''
  ).slice(0, 600);
}

function adminLeadReviewLeadDataV1(lead = {}, context = {}) {
  const nowIso = context.nowIso || new Date().toISOString();

  return {
    ...(lead && typeof lead === 'object' ? lead : {}),
    id: context.leadId || lead.id || lead.leadId,
    leadId: context.leadId || lead.leadId || lead.id,
    ownerUid: context.memberId || lead.ownerUid || lead.memberId,
    memberId: context.memberId || lead.memberId || lead.ownerUid,
    operatorUid: context.memberId || lead.operatorUid || lead.memberId || lead.ownerUid,
    operatorName: context.operatorName || lead.operatorName || lead.memberName || 'Operator',
    sourceDivision: cleanText(lead.sourceDivision || 'academy'),
    sourceFeature: cleanText(lead.sourceFeature || 'academy_lead_mission'),
    status: cleanText(context.status || lead.status || 'active'),
    reviewStatus: cleanText(context.reviewStatus || lead.reviewStatus || 'approved'),
    adminReviewNote: cleanText(context.adminNote || lead.adminReviewNote || ''),
    adminDecisionReason: cleanText(context.adminNote || lead.adminDecisionReason || ''),
    adminReviewedBy: cleanText(context.adminName || lead.adminReviewedBy || 'admin'),
    adminReviewedAt: nowIso,
    updatedAt: nowIso
  };
}

async function routeApprovedAcademyLeadToPlazaV1({ lead = {}, memberId = '', leadId = '', operator = {}, adminName = 'admin', adminNote = '', payoutInfo = {}, nowIso = '' } = {}) {
  if (!shouldAdminLeadAutoRouteToPlazaV1(lead)) return null;
  if (!adminPlazaSupabaseWriteRepo?.upsertSmokeRecord) return null;

  const routeId = cleanText(lead.plazaRouteId || `academy_lead_${memberId}_${leadId}`);
  const title = adminLeadReviewTitleV1(lead, leadId);
  const summary = adminLeadReviewSummaryV1(lead);
  const leadData = adminLeadReviewLeadDataV1(lead, {
    memberId,
    leadId,
    operatorName: cleanText(operator.fullName || operator.name || operator.username || memberId),
    adminName,
    adminNote,
    nowIso,
    status: 'active',
    reviewStatus: 'approved'
  });

  const row = await adminPlazaSupabaseWriteRepo.upsertSmokeRecord({
    record_type: 'opportunity',
    source_collection_path: 'plazaOpportunities',
    source_document_id: routeId,
    source_document_path: `plazaOpportunities/${routeId}`,
    owner_user_id: memberId,
    target_user_id: cleanText(lead.targetUserId || lead.providerUid || ''),
    status: 'active',
    review_status: 'approved',
    title,
    summary,
    body: summary || cleanText(lead.notes || ''),
    region: cleanText(lead.region || lead.country || 'Global'),
    category: cleanText(lead.serviceCategory || lead.contactType || lead.missionType || 'academy_lead'),
    tags: Array.from(new Set([
      'academy-lead',
      'admin-approved',
      payoutInfo.tier,
      ...(Array.isArray(lead.networkTags) ? lead.networkTags : []),
      ...(Array.isArray(lead.tags) ? lead.tags : [])
    ].map((item) => cleanText(item).toLowerCase()).filter(Boolean))).slice(0, 12),
    public_meta: {
      title,
      sourceDivision: 'academy',
      sourceFeature: 'approved_lead_mission',
      reviewedBy: adminName,
      routeSource: 'admin_lead_approval'
    },
    private_meta: {
      memberId,
      leadId,
      sourceRecordPath: `users/${memberId}/academyLeadMissions/${leadId}`,
      adminNote,
      payoutTier: payoutInfo.tier,
      payoutAmount: payoutInfo.amount,
      payoutCurrency: payoutInfo.currency
    },
    data: {
      ...leadData,
      routeSource: 'admin_lead_approval',
      routedFromAdmin: true,
      routedToPlaza: true,
      plazaRouteId: routeId,
      plazaRoutedBy: adminName,
      plazaRoutedAt: nowIso,
      adminRoutingLane: 'plaza_provider',
      routeKey: 'plaza_provider',
      routeLabel: 'Approved Academy lead',
      payoutTier: payoutInfo.tier,
      operatorPayoutAmount: payoutInfo.amount,
      currency: payoutInfo.currency
    },
    created_at_source: cleanText(lead.createdAt || lead.assignedAt || nowIso),
    updated_at_source: nowIso
  });

  return {
    target: 'plaza',
    routeId,
    recordType: 'opportunity',
    status: 'active',
    rowId: row?.id || '',
    source: 'supabase'
  };
}

async function routeApprovedAcademyLeadToFederationV1({ lead = {}, memberId = '', leadId = '', operator = {}, adminName = 'admin', adminNote = '', payoutInfo = {}, nowIso = '' } = {}) {
  if (!shouldAdminLeadAutoRouteToFederationV1(lead)) return null;
  if (!federationConnectSupabaseRepo?.buildFederationPayload || !federationConnectSupabaseRepo?.upsertFederationRecord) return null;

  const routeId = cleanText(lead.federationRouteId || `academy_lead_${memberId}_${leadId}`);
  const title = adminLeadReviewTitleV1(lead, leadId);
  const summary = adminLeadReviewSummaryV1(lead);
  const operatorName = cleanText(operator.fullName || operator.name || operator.username || memberId);
  const leadData = adminLeadReviewLeadDataV1(lead, {
    memberId,
    leadId,
    operatorName,
    adminName,
    adminNote,
    nowIso,
    status: 'pending_admin_match',
    reviewStatus: 'approved'
  });

  const payload = federationConnectSupabaseRepo.buildFederationPayload({
    recordType: 'connection_request',
    sourceCollectionPath: 'federationConnectionRequests',
    sourceDocumentId: routeId,
    sourceDocumentPath: `federationConnectionRequests/${routeId}`,
    data: {
      ...leadData,
      id: routeId,
      requestId: routeId,
      leadId,
      leadPath: `users/${memberId}/academyLeadMissions/${leadId}`,
      ownerUid: memberId,
      operatorUid: memberId,
      operatorName,
      requesterUid: memberId,
      requesterName: operatorName,
      requesterEmail: cleanText(operator.email || '').toLowerCase(),
      opportunityTitle: title,
      title,
      description: summary,
      requestMode: 'approved_academy_lead',
      status: 'pending_admin_match',
      adminStatus: 'approved_lead_ready',
      reviewStatus: 'approved',
      paymentStatus: 'not_started',
      payoutStatus: payoutInfo.amount > 0 ? 'approved' : 'not_started',
      commissionStatus: 'not_started',
      category: cleanText(lead.contactType || lead.serviceCategory || lead.missionType || 'academy_lead'),
      contactName: cleanText(lead.contactName || ''),
      contactRole: cleanText(lead.contactRole || ''),
      contactType: cleanText(lead.contactType || ''),
      companyName: cleanText(lead.companyName || ''),
      companyWebsite: cleanText(lead.companyWebsite || ''),
      city: cleanText(lead.city || ''),
      country: cleanText(lead.country || ''),
      strategicValue: cleanText(lead.strategicValue || payoutInfo.tier || 'standard'),
      platformCommissionRate: toNumber(lead.platformCommissionRate, 0),
      platformCommissionAmount: toNumber(lead.platformCommissionAmount, 0),
      operatorPayoutAmount: payoutInfo.amount,
      currency: payoutInfo.currency,
      adminNote,
      matchedBy: adminName,
      matchedAt: nowIso,
      routedFromAdmin: true,
      routeSource: 'admin_lead_approval',
      routedToFederation: true,
      federationRouteId: routeId,
      createdAt: cleanText(lead.createdAt || lead.assignedAt || nowIso),
      updatedAt: nowIso
    }
  });

  const row = await federationConnectSupabaseRepo.upsertFederationRecord(payload);

  return {
    target: 'federation',
    routeId,
    recordType: 'connection_request',
    status: 'pending_admin_match',
    rowId: row?.id || '',
    source: 'supabase'
  };
}
/* END PATCH: YHU admin lead review reason, tier payout and routing v1 */

apiRouter.post('/api/admin/academy/lead-missions/:memberId/:leadId/review', requireAdminSession, async (req, res) => {
  try {
    const memberId = cleanText(req.params.memberId);
    const leadId = cleanText(req.params.leadId);
    const body = req.body || {};
    const decision = normalizeAdminLeadReviewDecisionV1(body.decision || body.status || '');
    const adminName = cleanText(req.adminSession?.username || 'admin');
    const adminNote = cleanText(body.adminNote || body.reason || body.note || '').slice(0, 1200);

    const allowed = new Set([
      'approved',
      'rejected',
      'revision_requested'
    ]);

    if (!memberId || !leadId || !allowed.has(decision)) {
      return res.status(400).json({
        success: false,
        message: 'memberId, leadId, and a valid review decision are required.'
      });
    }

    if (!adminNote) {
      return res.status(400).json({
        success: false,
        message: decision === 'approved'
          ? 'Approval reason is required.'
          : decision === 'rejected'
            ? 'Rejection reason is required.'
            : 'Revision reason is required.'
      });
    }

    const userRef = firestore.collection('users').doc(memberId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Academy operator not found.'
      });
    }

    const operator = userSnap.data() || {};
    const leadRef = userRef.collection('academyLeadMissions').doc(leadId);
    const leadSnap = await leadRef.get();

    if (!leadSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Lead Mission record not found.'
      });
    }

    const lead = leadSnap.data() || {};
    const now = Timestamp.now();
    const nowIso = new Date().toISOString();
    const payoutInfo = getAdminLeadTierPayoutInfoV1(lead);
    const currency = cleanText(payoutInfo.currency || lead.currency || body.currency || 'USD').toUpperCase() || 'USD';
    const operatorPayoutAmount = decision === 'approved'
      ? Math.max(0, toNumber(payoutInfo.amount, 0))
      : 0;

    const patch = {
      reviewStatus: decision,
      assignmentStatus: decision === 'approved'
        ? 'approved'
        : decision === 'rejected'
          ? 'rejected'
          : 'revision_requested',
      taskStatus: decision === 'approved'
        ? 'completed'
        : decision === 'rejected'
          ? 'rejected'
          : 'revision_requested',
      pipelineStage: decision === 'approved'
        ? 'completed'
        : decision === 'rejected'
          ? 'rejected'
          : 'revision_requested',
      reviewedAt: now,
      reviewedAtIso: nowIso,
      reviewedBy: adminName,
      adminReviewNote: adminNote,
      adminDecisionReason: adminNote,
      adminDecision: decision,
      reviewReasonRequired: true,
      payoutTier: decision === 'approved' ? payoutInfo.tier : '',
      payoutRule: decision === 'approved' ? payoutInfo.rule : '',
      payoutSource: decision === 'approved' ? payoutInfo.source : '',
      computedOperatorPayoutAmount: operatorPayoutAmount,
      operatorPayoutAmount,
      currency,
      updatedAt: now
    };

    if (decision === 'approved') {
      patch.completedAt = now;
      patch.callOutcome = 'Approved by admin';
      patch.nextAction = 'Mission approved. Earnings can be withdrawn when available.';
      patch.earningStatus = operatorPayoutAmount > 0 ? 'approved' : 'not_earned';
    }

    if (decision === 'revision_requested') {
      patch.callOutcome = 'Revision requested by admin';
      patch.nextAction = adminNote;
      patch.earningStatus = 'revision_requested';
    }

    if (decision === 'rejected') {
      patch.callOutcome = 'Rejected by admin';
      patch.nextAction = adminNote;
      patch.earningStatus = 'rejected';
      patch.operatorPayoutAmount = 0;
      patch.computedOperatorPayoutAmount = 0;
    }

    await leadRef.set(patch, { merge: true });

    let earning = null;
    let payoutLedgerRecord = null;
    const routes = [];

    if (decision === 'approved' && operatorPayoutAmount > 0) {
      const payoutRef = userRef.collection('academyLeadPayouts').doc(`earning_${leadId}`);

      const payoutPayload = {
        id: payoutRef.id,
        leadId,
        sourceDivision: cleanText(lead.sourceDivision || 'academy'),
        sourceFeature: cleanText(lead.sourceFeature || 'routed_mission'),
        sourceRecordId: cleanText(lead.sourceRecordId || leadId),
        title: adminLeadReviewTitleV1(lead, leadId),
        amount: operatorPayoutAmount,
        currency,
        status: 'approved',
        paymentStatus: 'earned',
        payoutStatus: 'not_requested',
        operatorUid: memberId,
        operatorName: cleanText(operator.fullName || operator.name || operator.username || memberId),
        receiverUid: memberId,
        receiverName: cleanText(operator.fullName || operator.name || operator.username || memberId),
        receiverEmail: cleanText(operator.email || '').toLowerCase(),
        approvedBy: adminName,
        approvedAt: now,
        approvedAtIso: nowIso,
        updatedAt: now,
        createdAt: lead.assignedAt || now,
        payoutTier: payoutInfo.tier,
        payoutRule: payoutInfo.rule,
        payoutSource: payoutInfo.source,
        adminReviewNote: adminNote,
        metadata: {
          missionType: cleanText(lead.missionType || ''),
          payoutTier: payoutInfo.tier,
          payoutRule: payoutInfo.rule,
          payoutSource: payoutInfo.source,
          platformCommissionRate: toNumber(lead.platformCommissionRate, 0),
          platformCommissionAmount: toNumber(lead.platformCommissionAmount, 0),
          opportunityValueAmount: toNumber(lead.opportunityValueAmount, 0),
          sourceRecordPath: `users/${memberId}/academyLeadMissions/${leadId}`,
          adminReviewReason: adminNote
        }
      };

      await payoutRef.set(payoutPayload, { merge: true });
      earning = {
        id: payoutRef.id,
        ...payoutPayload
      };

      try {
        payoutLedgerRecord = await paymentLedgerRepo.createPayoutRequest({
          id: payoutRef.id,
          receiverUid: memberId,
          receiverEmail: cleanText(operator.email || '').toLowerCase(),
          receiverName: cleanText(operator.fullName || operator.name || operator.username || memberId),
          sourceDivision: cleanText(lead.sourceDivision || 'academy'),
          sourceFeature: 'academy_lead_mission_approval',
          sourceRecordId: leadId,
          sourcePaymentId: '',
          amount: operatorPayoutAmount,
          currency,
          method: 'manual',
          provider: 'manual',
          providerStatus: 'earned',
          status: 'approved',
          adminNote,
          metadata: {
            academyLeadMissionId: leadId,
            sourceRecordPath: `users/${memberId}/academyLeadMissions/${leadId}`,
            payoutTier: payoutInfo.tier,
            payoutRule: payoutInfo.rule,
            payoutSource: payoutInfo.source,
            approvedBy: adminName,
            approvedAt: nowIso
          }
        });
      } catch (error) {
        console.error('Admin lead approval payout ledger sync failed:', error?.message || error);
      }

      await leadRef.set({
        operatorPayoutAmount,
        computedOperatorPayoutAmount: operatorPayoutAmount,
        payoutTier: payoutInfo.tier,
        payoutRule: payoutInfo.rule,
        payoutSource: payoutInfo.source,
        earningLedgerId: payoutRef.id,
        paymentLedgerPayoutId: payoutLedgerRecord?.id || payoutRef.id,
        earningStatus: 'approved',
        earningApprovedAt: now,
        earningApprovedAtIso: nowIso,
        updatedAt: now
      }, { merge: true });
    }

    if (decision === 'approved') {
      const routeContext = {
        lead: {
          ...lead,
          ...patch,
          id: leadId,
          leadId
        },
        memberId,
        leadId,
        operator,
        adminName,
        adminNote,
        payoutInfo: {
          ...payoutInfo,
          amount: operatorPayoutAmount,
          currency
        },
        nowIso
      };

      const plazaRoute = await routeApprovedAcademyLeadToPlazaV1(routeContext).catch((error) => {
        console.error('Admin lead approval Plaza auto-route failed:', error?.message || error);
        return { target: 'plaza', error: error?.message || String(error) };
      });

      if (plazaRoute) routes.push(plazaRoute);

      const federationRoute = await routeApprovedAcademyLeadToFederationV1(routeContext).catch((error) => {
        console.error('Admin lead approval Federation auto-route failed:', error?.message || error);
        return { target: 'federation', error: error?.message || String(error) };
      });

      if (federationRoute) routes.push(federationRoute);

      if (routes.length) {
        await leadRef.set({
          autoRoutedByAdmin: true,
          autoRouteTargets: routes.map((item) => item.target).filter(Boolean),
          autoRouteResults: routes,
          routedToPlaza: routes.some((item) => item.target === 'plaza' && !item.error),
          routedToFederation: routes.some((item) => item.target === 'federation' && !item.error),
          plazaRouteId: routes.find((item) => item.target === 'plaza')?.routeId || lead.plazaRouteId || '',
          federationRouteId: routes.find((item) => item.target === 'federation')?.routeId || lead.federationRouteId || '',
          autoRoutedAt: now,
          autoRoutedAtIso: nowIso,
          updatedAt: now
        }, { merge: true });
      }
    }

    await createAdminBroadcastWithSupabaseSync({
      audience: cleanText(operator.fullName || operator.name || operator.username || memberId),
      subject: 'Academy routed mission reviewed',
      message: `Admin marked Lead Mission ${leadId} as ${decision.replace(/_/g, ' ')}. Reason: ${adminNote}`,
      sentAt: nowIso,
      createdBy: adminName
    });

    await appendAcademyRoutedMissionNotificationToOperator(memberId, {
      action: 'reviewed',
      leadId,
      title: adminLeadReviewTitleV1(lead, leadId),
      decision,
      adminNote,
      currency,
      operatorPayoutAmount,
      payoutTier: payoutInfo.tier,
      sourceDivision: cleanText(lead.sourceDivision || 'academy'),
      sourceFeature: cleanText(lead.sourceFeature || 'routed_mission'),
      autoRouteTargets: routes.map((item) => item.target).filter(Boolean)
    });

    const freshSnap = await leadRef.get();
    const freshLeadForMirror = {
      id: freshSnap.id,
      ...(freshSnap.data() || {})
    };

    await universeCollectionMirrorRepo.mirrorAcademyLead({
      action: `admin_review_${decision}`,
      operatorUid: memberId,
      operator: {
        id: memberId,
        name: cleanText(operator.fullName || operator.name || operator.username || memberId),
        email: cleanText(operator.email || '')
      },
      lead: freshLeadForMirror
    });

    /* PATCH: Admin Academy review Supabase dual-sync */
    await syncAdminAcademyLeadToSupabaseRecord(
      memberId,
      freshLeadForMirror,
      { source: `admin-academy-review-${decision}` }
    );

    if (earning) {
      await syncAdminAcademyPayoutToSupabaseRecord(
        memberId,
        earning,
        { source: `admin-academy-review-payout-${decision}` }
      );
    }
    /* END PATCH: Admin Academy review Supabase dual-sync */

    return res.json({
      success: true,
      lead: freshLeadForMirror,
      earning,
      payoutLedgerRecord,
      routes,
      payout: {
        amount: operatorPayoutAmount,
        currency,
        tier: payoutInfo.tier,
        rule: payoutInfo.rule,
        source: payoutInfo.source
      },
      reason: adminNote
    });
  } catch (error) {
    console.error('admin academy routed mission review error:', error);
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode ? error.message : 'Failed to review Academy routed mission.'
    });
  }
});
apiRouter.post('/api/admin/academy/lead-missions/:memberId/:leadId/network', requireAdminSession, async (req, res) => {
  try {
    const memberId = cleanText(req.params.memberId);
    const leadId = cleanText(req.params.leadId);

    if (!memberId || !leadId) {
      return res.status(400).json({
        success: false,
        message: 'Member id and lead id are required.'
      });
    }

    const userRef = firestore.collection('users').doc(memberId);
    const userSnap = await userRef.get();

    if (!userSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Academy member not found.'
      });
    }

    const existingLead =
      await academyFirestoreRepo.getLeadMissionLeadById(
        memberId,
        leadId
      );

    if (!existingLead) {
      return res.status(404).json({
        success: false,
        message: 'Lead Mission record not found.'
      });
    }

    const body = req.body || {};
    const patch = {};

    if (Object.prototype.hasOwnProperty.call(body, 'federationReady')) {
      patch.federationReady = body.federationReady === true;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'plazaReady')) {
      patch.plazaReady = body.plazaReady === true;
    }

    if (Object.prototype.hasOwnProperty.call(body, 'strategicValue')) {
      patch.strategicValue = normalizeAdminStrategicValue(body.strategicValue);
    }

    const pricingPatch = normalizeAdminLeadPricingPatch(body, existingLead);
    Object.assign(patch, pricingPatch);

    if (!Object.keys(patch).length) {
      return res.status(400).json({
        success: false,
        message: 'No valid Lead Mission network fields were provided.'
      });
    }

    const routing = buildNextLeadMissionAccessScopes(existingLead, patch);
    const nowIso = new Date().toISOString();

    const directLeadPatch = {};
    [
      'strategicValue',
      'sellerPriceAmount',
      'currency',
      'universeCommissionRate',
      'universeCommissionAmount',
      'buyerPriceAmount',
      'saleEnabled',
      'saleStatus',
      'saleReviewStatus',
      'federationListingStatus'
    ].forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        directLeadPatch[key] = patch[key];
      }
    });

    const updatePayload = {
      ...routing,
      ...directLeadPatch,
      sourceDivision:
        cleanText(
          existingLead.sourceDivision ||
          'academy'
        ) || 'academy',

      adminNetworkUpdatedAt:
        nowIso,

      adminNetworkUpdatedBy:
        req.adminSession.username,

      updatedAt:
        nowIso
    };

    const updatedLeadForMirror =
      await academyFirestoreRepo.updateLeadMissionLead(
        memberId,
        leadId,
        updatePayload
      );

    if (!updatedLeadForMirror) {
      return res.status(404).json({
        success: false,
        message: 'Lead Mission record not found.'
      });
    }

    /*
     * Firestore is compatibility-only.
     * Update an existing mirror when present,
     * but never require or create one.
     */
    try {
      const legacyLeadRef =
        userRef
          .collection('academyLeadMissions')
          .doc(leadId);

      const legacyLeadSnap =
        await legacyLeadRef.get();

      if (legacyLeadSnap.exists) {
        await legacyLeadRef.set(
          {
            ...updatePayload,
            updatedAt: Timestamp.now()
          },
          {
            merge: true
          }
        );
      }
    } catch (mirrorError) {
      console.warn(
        'Admin Academy Lead Mission Firestore mirror skipped:',
        mirrorError?.message ||
        mirrorError
      );
    }

    await createAdminBroadcastWithSupabaseSync({
      audience: cleanText(userSnap.data()?.fullName || userSnap.data()?.name || userSnap.data()?.username || memberId),
      subject: 'Lead Mission network routing updated',
      message: `Admin updated Lead Mission ${leadId}: ${Object.keys(patch).join(', ')}.`,
      sentAt: nowIso,
      createdBy: req.adminSession.username
    });

    await universeCollectionMirrorRepo.mirrorAcademyLead({
      action: 'admin_network_updated',
      operatorUid: memberId,
      operator: {
        id: memberId,
        name: cleanText(userSnap.data()?.fullName || userSnap.data()?.name || userSnap.data()?.username || memberId),
        email: cleanText(userSnap.data()?.email || '')
      },
      lead: updatedLeadForMirror
    });

    /* PATCH: Admin Academy network Supabase dual-sync */
    await syncAdminAcademyLeadToSupabaseRecord(
      memberId,
      updatedLeadForMirror,
      { source: 'admin-academy-network-update' }
    );
    /* END PATCH: Admin Academy network Supabase dual-sync */


    return res.json({
      success: true,
      lead: updatedLeadForMirror
    });
  } catch (error) {
    console.error(
      'admin lead mission network update error:',
      error
    );

    const statusCode =
      Number(
        error?.statusCode ||
        error?.status
      );

    return res
      .status(
        Number.isFinite(statusCode) &&
        statusCode >= 400 &&
        statusCode < 600
          ? statusCode
          : 500
      )
      .json({
        success: false,
        message:
          error?.message ||
          'Failed to update Lead Mission network routing.'
      });
  }
});
function normalizeAdminDealPackage(body = {}) {
  const pricingAmount = Math.max(0, toNumber(body.pricingAmount, 0));
  const platformCommissionRate = Math.max(0, Math.min(100, toNumber(body.platformCommissionRate, 0)));

  const manualCommission =
    body.platformCommissionAmount !== undefined &&
    body.platformCommissionAmount !== null &&
    body.platformCommissionAmount !== ''
      ? Math.max(0, toNumber(body.platformCommissionAmount, 0))
      : null;

  const platformCommissionAmount = manualCommission !== null
    ? manualCommission
    : Math.round((pricingAmount * platformCommissionRate) / 100);

  const operatorPayoutAmount =
    body.operatorPayoutAmount !== undefined &&
    body.operatorPayoutAmount !== null &&
    body.operatorPayoutAmount !== ''
      ? Math.max(0, toNumber(body.operatorPayoutAmount, 0))
      : Math.max(0, pricingAmount - platformCommissionAmount);

  return {
    pricingAmount,
    currency: cleanText(body.currency || 'USD').toUpperCase() || 'USD',
    platformCommissionRate,
    platformCommissionAmount,
    operatorPayoutAmount,
    paymentStatus: cleanText(body.paymentStatus || 'not_started'),
    payoutStatus: cleanText(body.payoutStatus || 'not_started'),
    commissionStatus: cleanText(body.commissionStatus || 'not_started'),
    dealNotes: cleanText(body.dealNotes || '').slice(0, 2000)
  };
}
function getAcademyMirrorDealStatusFromFederationRequest(request = {}) {
  const status = cleanText(request.status).toLowerCase();
  const paymentStatus = cleanText(request.paymentStatus).toLowerCase();

  if (status === 'completed') return 'completed';
  if (status === 'intro_delivered') return 'intro_delivered';
  if (status === 'paid' || paymentStatus === 'paid') return 'paid';
  if (status === 'pricing_sent') return 'priced';
  if (status === 'matched') return 'matched';

  return 'under_review';
}

function getAcademyMirrorPayoutStatusFromFederationRequest(request = {}) {
  const payoutStatus = cleanText(request.payoutStatus).toLowerCase();
  const paymentStatus = cleanText(request.paymentStatus).toLowerCase();
  const status = cleanText(request.status).toLowerCase();

  if (payoutStatus === 'paid') return 'paid';
  if (payoutStatus === 'approved') return 'approved';
  if (payoutStatus === 'held') return 'held';

  if (status === 'paid' || status === 'intro_delivered' || status === 'completed' || paymentStatus === 'paid') {
    return 'approved';
  }

  return 'pending_review';
}

async function syncFederationRequestToAcademyEconomy(request = {}, action = 'status') {
  try {
    const requestId = cleanText(request.id);
    const ownerUid = cleanText(request.ownerUid);
    const leadId = cleanText(request.leadId);

    if (!requestId || !ownerUid || !leadId) {
      return false;
    }

    const userRef = firestore.collection('users').doc(ownerUid);
    const leadRef = userRef.collection('academyLeadMissions').doc(leadId);
    const leadSnap = await leadRef.get();

    if (!leadSnap.exists) {
      return false;
    }

    const now = Timestamp.now();

    const pricingAmount = Math.max(0, toNumber(request.pricingAmount, 0));
    const platformCommissionRate = Math.max(0, Math.min(100, toNumber(request.platformCommissionRate, 0)));
    const platformCommissionAmount = Math.max(0, toNumber(request.platformCommissionAmount, 0));
    const operatorPayoutAmount = Math.max(0, toNumber(request.operatorPayoutAmount, 0));
    const currency = cleanText(request.currency || 'USD').toUpperCase() || 'USD';

    const dealStatus = getAcademyMirrorDealStatusFromFederationRequest(request);
    const payoutStatus = getAcademyMirrorPayoutStatusFromFederationRequest(request);

    const mirrorId = `fedreq_${requestId}`;
    const dealRef = userRef.collection('academyLeadDeals').doc(mirrorId);
    const payoutRef = userRef.collection('academyLeadPayouts').doc(mirrorId);

    const [dealSnap, payoutSnap] = await Promise.all([
      dealRef.get(),
      payoutRef.get()
    ]);

    const opportunityTitle = cleanText(request.opportunityTitle || 'Federation paid introduction');
    const adminNote = cleanText(
      request.dealNotes ||
      request.requestReason ||
      `Federation Connect package synced from ${action}.`
    ).slice(0, 900);

    await dealRef.set({
      leadId,
      federationRequestId: requestId,
      dealType: 'federation_paid_introduction',
      dealStatus,
      grossValue: pricingAmount,
      currency,
      platformCommissionRate,
      platformCommissionAmount,
      operatorPayoutAmount,
      paymentStatus: cleanText(request.paymentStatus || 'not_started'),
      payoutStatus: cleanText(request.payoutStatus || 'not_started'),
      commissionStatus: cleanText(request.commissionStatus || 'not_started'),
      opportunityTitle,
      operatorVisibleNote: adminNote,
      sourceDivision: 'federation',
      sourceFeature: 'connect',
      ...(dealSnap.exists ? {} : { createdAt: now }),
      updatedAt: now
    }, { merge: true });

    if (operatorPayoutAmount > 0 || pricingAmount > 0) {
      await payoutRef.set({
        leadId,
        federationRequestId: requestId,
        basisType: 'federation_paid_introduction',
        amount: operatorPayoutAmount,
        currency,
        status: payoutStatus,
        adminNote,
        sourceDivision: 'federation',
        sourceFeature: 'connect',
        dealGrossValue: pricingAmount,
        platformCommissionRate,
        platformCommissionAmount,
        paymentStatus: cleanText(request.paymentStatus || 'not_started'),
        commissionStatus: cleanText(request.commissionStatus || 'not_started'),
        ...(payoutSnap.exists ? {} : { createdAt: now }),
        ...(['approved', 'paid'].includes(payoutStatus) ? { approvedAt: now } : {}),
        ...(payoutStatus === 'paid' ? { paidAt: now } : {}),
        updatedAt: now
      }, { merge: true });
    }

    await leadRef.set({
      federationRequestId: requestId,
      lastFederationRequestStatus: cleanText(request.status || ''),
      lastFederationDealStatus: dealStatus,
      lastFederationDealValue: pricingAmount,
      lastFederationOperatorPayout: operatorPayoutAmount,
      lastFederationPaymentStatus: cleanText(request.paymentStatus || 'not_started'),
      lastFederationEconomySyncedAt: now,
      updatedAt: now
    }, { merge: true });

    return true;
  } catch (error) {
    console.error('sync federation request to academy economy error:', error);
    return false;
  }
}

function buildAdminMatchedFederationOpportunitySnapshot(lead = {}, ownerUid = '', leadId = '') {
  const contactRole = cleanText(lead.contactRole || lead.role || lead.contactType || 'strategic contact');
  const city = cleanText(lead.city);
  const country = cleanText(lead.country);
  const location = [city, country].filter(Boolean).join(', ');

  return {
    id: `${cleanText(ownerUid)}_${cleanText(leadId)}`,
    ownerUid: cleanText(ownerUid),
    leadId: cleanText(leadId),
    title: formatFederationOpportunityTitle(contactRole, location),
    category: cleanText(lead.contactType || lead.category || lead.industry || 'Strategic Network'),
    contactRole,
    contactType: cleanText(lead.contactType || lead.category || 'Strategic Network'),
    companyName: cleanText(lead.companyName),
    companyWebsite: cleanText(lead.companyWebsite),
    contactName: cleanText(lead.contactName),
    city,
    country,
    strategicValue: cleanText(lead.strategicValue || 'standard'),
    tier: cleanText(lead.tier),
    sourceDivision: cleanText(lead.sourceDivision || 'academy') || 'academy',
    pipelineStage: cleanText(lead.pipelineStage || lead.callOutcome || ''),
    sourceMethod: cleanText(lead.sourceMethod),
    channel: cleanText(lead.channel),
    priority: cleanText(lead.priority),
    hasEmail: Boolean(cleanText(lead.email)),
    hasPhone: Boolean(cleanText(lead.phone)),
    hasDirectContact: Boolean(cleanText(lead.email) || cleanText(lead.phone)),
    companyLabel: lead.companyName ? 'Private organization on file' : 'Private organization',
    summary: cleanText(
      lead.notes ||
      lead.description ||
      'Academy-sourced lead matched by admin.'
    ).slice(0, 260)
  };
}

/* PATCH: Admin Federation Supabase write dual-sync helpers batch 1 */
function adminFederationDualSyncText(value = '', fallback = '') {
  if (value === null || value === undefined) return fallback;
  return String(value).trim();
}

function adminFederationDualSyncNowIso() {
  return new Date().toISOString();
}

async function syncAdminFederationConnectionRequestToSupabaseRecord(requestId = '', data = {}, options = {}) {
  const cleanRequestId = adminFederationDualSyncText(requestId || data?.id);

  if (!cleanRequestId || !federationConnectSupabaseRepo?.buildFederationPayload) {
    return null;
  }

  try {
    const normalized = federationConnectSupabaseRepo.normalizeValue({
      ...(data && typeof data === 'object' ? data : {}),
      id: cleanRequestId,
      updatedAt: data?.updatedAt || data?.adminUpdatedAt || adminFederationDualSyncNowIso()
    });

    const payload = federationConnectSupabaseRepo.buildFederationPayload({
      sourceCollectionPath: 'federationConnectionRequests',
      sourceDocumentId: cleanRequestId,
      sourceDocumentPath: `federationConnectionRequests/${cleanRequestId}`,
      data: {
        ...normalized,
        id: cleanRequestId,
        sourceDatabase: 'supabase',
        dualSyncedFrom: adminFederationDualSyncText(options.source || 'admin-federation-write'),
        adminSyncedBy: adminFederationDualSyncText(options.adminUsername || '')
      }
    });

    return await federationConnectSupabaseRepo.upsertFederationRecord(payload);
  } catch (error) {
    console.error('Admin Federation connection request Supabase dual-sync failed:', error?.message || error);
    return null;
  }
}

async function syncAdminFederationDealRoomToSupabaseRecord(roomId = '', data = {}, options = {}) {
  const cleanRoomId = adminFederationDualSyncText(roomId || data?.id);

  if (!cleanRoomId || !federationConnectSupabaseRepo?.buildFederationPayload) {
    return null;
  }

  try {
    const normalized = federationConnectSupabaseRepo.normalizeValue({
      ...(data && typeof data === 'object' ? data : {}),
      id: cleanRoomId,
      roomId: data?.roomId || cleanRoomId,
      updatedAt: data?.updatedAt || adminFederationDualSyncNowIso()
    });

    // The explicit admin-only marker is stored privately in the canonical row,
    // never in the public-facing data that room mappers consume.
    delete normalized.squadXpDeliveryRequestedAtV1;
    delete normalized.squadXpFirstApprovalIneligibleV1;
    const payload = federationConnectSupabaseRepo.buildFederationPayload({
      sourceCollectionPath: 'federationDealRooms',
      sourceDocumentId: cleanRoomId,
      sourceDocumentPath: `federationDealRooms/${cleanRoomId}`,
      data: {
        ...normalized,
        id: cleanRoomId,
        roomId: normalized.roomId || cleanRoomId,
        sourceDatabase: 'supabase',
        dualSyncedFrom: adminFederationDualSyncText(options.source || 'admin-federation-write'),
        adminSyncedBy: adminFederationDualSyncText(options.adminUsername || '')
      }
    });

    if (options.squadXpDeliveryRequestedAtV1) {
      payload.private_meta.squadXpDeliveryRequestedAtV1 = options.squadXpDeliveryRequestedAtV1;
    }
    return await federationConnectSupabaseRepo.upsertFederationRecord(payload);
  } catch (error) {
    console.error('Admin Federation deal room Supabase dual-sync failed:', error?.message || error);
    return null;
  }
}
/* END PATCH: Admin Federation Supabase write dual-sync helpers batch 1 */

function federationAdminLeadMatchConflict(requestContext, ownerUid, leadId) {
  if (!requestContext.snapshot.exists) return null;

  for (const request of requestContext.sourceData) {
    if (cleanText(request.requesterUid) === ownerUid) {
      return 'A requester cannot be matched with their own lead.';
    }
  }

  for (const request of requestContext.sourceData) {
    const status = cleanText(request.status || 'pending_admin_match').toLowerCase();
    const adminStatus = cleanText(request.adminStatus).toLowerCase();
    const requestMode = cleanText(request.requestMode).toLowerCase();
    const linkedLeadId = cleanText(request.leadId);
    const confirmingSelectedLead =
      requestMode === 'selected_lead' &&
      linkedLeadId === leadId &&
      cleanText(request.ownerUid) === ownerUid;
    const paymentStarted = [request.paymentStatus, request.dealPackage?.paymentStatus]
      .map(value => cleanText(value).toLowerCase())
      .some(value => value && value !== 'not_started');

    if (
      !['pending_admin_match', 'pending_review'].includes(status) ||
      !['', 'pending_admin_match', 'pending_review', 'active'].includes(adminStatus) ||
      requestMode === 'approved_academy_lead' ||
      (linkedLeadId && !confirmingSelectedLead) ||
      request.paidAt ||
      paymentStarted
    ) {
      return 'This request cannot be matched. It already has a different lead, is past review, or has a payment in progress.';
    }
  }
  return null;
}

apiRouter.post('/api/admin/federation/connection-requests/:requestId/match', requireAdminSession, async (req, res) => {
  try {
    const requestId = cleanText(req.params.requestId);
    const ownerUid = cleanText(req.body?.ownerUid || req.body?.memberId);
    const leadId = cleanText(req.body?.leadId);

    if (!requestId || !ownerUid || !leadId) {
      return res.status(400).json({
        success: false,
        message: 'Request id, owner uid, and lead id are required.'
      });
    }

    const requestContext =
      await getAdminFederationEditableRecord(
        'federationConnectionRequests',
        requestId
      );

    const requestRef = requestContext.ref;
    const requestSnap = requestContext.snapshot;

    if (!requestSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Federation connection request not found.'
      });
    }

    const matchConflict = federationAdminLeadMatchConflict(requestContext, ownerUid, leadId);
    if (matchConflict) {
      return res.status(409).json({
        success: false,
        message: matchConflict
      });
    }

    const lead = await academyFirestoreRepo.getLeadMissionLeadById(ownerUid, leadId);

    if (!lead) {
      return res.status(404).json({
        success: false,
        message: 'Selected Lead Mission record not found.'
      });
    }

    if (lead.federationReady !== true) {
      return res.status(403).json({
        success: false,
        message: 'Selected lead is not marked Federation-ready.'
      });
    }

    const opportunitySnapshot = buildAdminMatchedFederationOpportunitySnapshot(lead, ownerUid, leadId);

    const matchResult = await firestore.runTransaction(async transaction => {
      // Payment and status writers can change the request while the lead is being loaded.
      // Check both sources again; Firestore will retry if its document changes before commit.
      const latestContext = await getAdminFederationEditableRecord(
        'federationConnectionRequests',
        requestId,
        transaction
      );
      if (!latestContext.snapshot.exists) return { notFound: true };
      const conflict = federationAdminLeadMatchConflict(latestContext, ownerUid, leadId);
      if (conflict) return { conflict };

      const now = Timestamp.now();
      transaction.set(latestContext.ref, {
        ...latestContext.mirrorData,
        ownerUid,
        leadId,
        leadPath: `users/${ownerUid}/academyLeadMissions/${leadId}`,
        requestMode: 'matched_by_admin',
        opportunityId: opportunitySnapshot.id,
        opportunityTitle: opportunitySnapshot.title,
        opportunitySnapshot,
        status: 'matched',
        adminStatus: 'matched',
        matchedAt: now,
        matchedBy: req.adminSession.username,
        updatedAt: now,
        adminUpdatedAt: now,
        adminUpdatedBy: req.adminSession.username
      }, { merge: true });
      return { request: latestContext.snapshot.data() };
    });

    if (matchResult.notFound) {
      return res.status(404).json({ success: false, message: 'Federation connection request not found.' });
    }
    if (matchResult.conflict) {
      return res.status(409).json({ success: false, message: matchResult.conflict });
    }

    await createAdminBroadcastWithSupabaseSync({
      audience: cleanText(matchResult.request.requesterName || matchResult.request.requesterEmail || 'Federation requester'),
      subject: 'Federation connection request matched',
      message: `Admin matched request ${requestId} to lead ${leadId}.`,
      sentAt: new Date().toISOString(),
      createdBy: req.adminSession.username
    });

    const updatedSnap = await requestRef.get();
    const updatedRequest = mapAdminFederationConnectionRequestDoc(updatedSnap);

    /* PATCH: Admin Federation match request Supabase sync batch 1 */
    await syncAdminFederationConnectionRequestToSupabaseRecord(
      requestId,
      updatedSnap.data() || {},
      {
        source: 'api/admin/federation/connection-requests/match',
        adminUsername: req.adminSession.username
      }
    );
    /* END PATCH: Admin Federation match request Supabase sync batch 1 */


    const requesterNotificationQueued =
      await appendFederationConnectionRequestNotificationToRequester(updatedRequest, 'match');

    return res.json({
      success: true,
      request: updatedRequest,
      requesterNotificationQueued
    });
  } catch (error) {
    console.error('admin federation request match error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to match Federation connection request.'
    });
  }
});
apiRouter.post('/api/admin/federation/connection-requests/:requestId/deal-package', requireAdminSession, async (req, res) => {
  try {
    const requestId = cleanText(req.params.requestId);

    if (!requestId) {
      return res.status(400).json({
        success: false,
        message: 'Federation request id is required.'
      });
    }

    const requestContext =
      await getAdminFederationEditableRecord(
        'federationConnectionRequests',
        requestId
      );

    const requestRef = requestContext.ref;
    const requestSnap = requestContext.snapshot;

    if (!requestSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Federation connection request not found.'
      });
    }

    const dealPackage = normalizeAdminDealPackage(req.body || {});
    const now = Timestamp.now();

    const nextStatus =
      dealPackage.paymentStatus === 'paid'
        ? 'paid'
        : 'pricing_sent';

    await requestRef.set({
      ...requestContext.mirrorData,
      dealPackage,
      pricingAmount: dealPackage.pricingAmount,
      currency: dealPackage.currency,
      platformCommissionRate: dealPackage.platformCommissionRate,
      platformCommissionAmount: dealPackage.platformCommissionAmount,
      operatorPayoutAmount: dealPackage.operatorPayoutAmount,
      paymentStatus: dealPackage.paymentStatus,
      payoutStatus: dealPackage.payoutStatus,
      commissionStatus: dealPackage.commissionStatus,
      dealNotes: dealPackage.dealNotes,
      status: nextStatus,
      adminStatus: 'pricing_sent',
      pricingSentAt: now,
      pricingUpdatedAt: now,
      pricingUpdatedBy: req.adminSession.username,
      updatedAt: now,
      adminUpdatedAt: now,
      adminUpdatedBy: req.adminSession.username
    }, { merge: true });

    const updatedSnap = await requestRef.get();
    const updatedRequest = mapAdminFederationConnectionRequestDoc(updatedSnap);

    /* PATCH: Admin Federation deal-package Supabase sync batch 1 */
    await syncAdminFederationConnectionRequestToSupabaseRecord(
      requestId,
      updatedSnap.data() || {},
      {
        source: 'api/admin/federation/connection-requests/deal-package',
        adminUsername: req.adminSession.username
      }
    );
    /* END PATCH: Admin Federation deal-package Supabase sync batch 1 */


    const academyEconomySynced =
      await syncFederationRequestToAcademyEconomy(updatedRequest, 'deal-package');

    const requesterNotificationQueued =
      await appendFederationConnectionRequestNotificationToRequester(updatedRequest, 'deal-package');

    return res.json({
      success: true,
      request: updatedRequest,
      academyEconomySynced,
      requesterNotificationQueued
    });
  } catch (error) {
    console.error('admin federation deal package update error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update Federation deal package.'
    });
  }
});

apiRouter.post('/api/admin/federation/deal-rooms/:roomId/status', requireAdminSession, async (req, res) => {
  try {
    const roomId = cleanText(req.params.roomId);
    const nextStatus = cleanText(req.body?.adminStatus || req.body?.status || 'pending_admin_review').toLowerCase();

    const allowed = new Set([
      'pending_admin_review',
      'approved',
      'in_discussion',
      'commission_due',
      'commission_paid',
      'closed',
      'rejected'
    ]);

    if (!roomId || !allowed.has(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid Deal Room status update.'
      });
    }

    const roomContext =
      await getAdminFederationEditableRecord(
        'federationDealRooms',
        roomId
      );

    const roomRef = roomContext.ref;
    const snap = roomContext.snapshot;

    if (!snap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Federation Deal Room not found.'
      });
    }

const room =
  snap.data() || {};

const expectedValueAmount =
  Math.max(
    0,
    Number(
      room.expectedValueAmount ||
      0
    )
  );

/*
 * Reassert the canonical commission rule
 * during admin review so older/tampered
 * Deal Rooms cannot carry a client-defined
 * economic rate forward.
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

    const commissionStatus =
      nextStatus === 'commission_due'
        ? 'due'
        : nextStatus === 'commission_paid'
          ? 'paid'
          : undefined;

    const previousStatus = cleanText(room.adminStatus || 'pending_admin_review').toLowerCase();
    const approvalSources = [room, ...(roomContext.sourceData || [])];
    // Reopening a rejected or closed room must not manufacture a first approval.
    const firstApprovalIneligible = ['closed', 'rejected'].includes(nextStatus) ||
      approvalSources.some(source => source.squadXpFirstApprovalIneligibleV1 === true ||
        ['closed', 'rejected'].includes(cleanText(source.adminStatus).toLowerCase()));
    const firstApproval = nextStatus === 'approved' && !firstApprovalIneligible &&
      ['pending_admin_review', 'pending review', 'review'].includes(previousStatus);
    // Save the original approval time with the room before forwarding Squad XP.
    const priorApprovalAt = approvalSources.map(source => cleanText(source.squadXpApprovedAt)).find(Boolean);
    const persistedMarker = priorApprovalAt && approvalSources.some(source =>
      cleanText(source.squadXpDeliveryRequestedAtV1) === priorApprovalAt
    ) ? priorApprovalAt : '';
    const squadXpApprovedAt = priorApprovalAt || (firstApproval ? new Date().toISOString() : '');
    const squadXpDeliveryRequestedAtV1 = persistedMarker ||
      (firstApproval && !priorApprovalAt ? squadXpApprovedAt : '');
    const patch = {
      ...(squadXpApprovedAt ? { squadXpApprovedAt } : {}),
      ...(squadXpDeliveryRequestedAtV1 ? { squadXpDeliveryRequestedAtV1 } : {}),
      ...(firstApprovalIneligible ? { squadXpFirstApprovalIneligibleV1: true } : {}),
      adminStatus: nextStatus,

      dealStatus:
        nextStatus === 'closed'
          ? 'closed'
          : nextStatus === 'rejected'
            ? 'rejected'
            : nextStatus === 'approved'
              ? 'approved'
              : nextStatus === 'in_discussion'
                ? 'in_discussion'
                : room.dealStatus ||
                  'proposed',

      platformCommissionRate,
      platformCommissionAmount,

      updatedAt:
        Timestamp.now(),

      reviewedBy:
        cleanText(
          req.adminSession?.username ||
          'admin'
        )
    };

    if (commissionStatus) {
      patch.commissionStatus = commissionStatus;
    }

    await roomRef.set({ ...roomContext.mirrorData, ...patch }, { merge: true });

    const freshSnap = await roomRef.get();

    /* PATCH: Admin Federation deal-room status Supabase sync batch 1 */
    const federationDealRoomAdminRecord = mapAdminFederationDealRoomDoc(freshSnap);
    const savedFederationRoom = await syncAdminFederationDealRoomToSupabaseRecord(
      roomId,
      freshSnap.data() || {},
      {
        source: 'api/admin/federation/deal-rooms/status',
        adminUsername: req.adminSession?.username || 'admin',
        squadXpDeliveryRequestedAtV1: nextStatus === 'approved' ? squadXpDeliveryRequestedAtV1 : ''
      }
    );
    /* END PATCH: Admin Federation deal-room status Supabase sync batch 1 */

    if (!savedFederationRoom && nextStatus === 'approved') {
      // The old mirror may already reflect the change. An explicit retry uses
      // the original trusted approval marker and does not create a new event.
      return res.status(503).json({
        success: false,
        message: 'Canonical Federation approval could not be confirmed. Refresh or retry the approval; Squad XP delivery was not confirmed.'
      });
    }

    if (savedFederationRoom && nextStatus === 'approved' && squadXpApprovedAt &&
        federationDealRoomAdminRecord.adminStatus === 'approved') {
      await recordVerifiedDivisionSquadMission({
        missionType: 'federation_deal_rooms',
        eventType: 'federation_deal_room_approved',
        sourceId: roomId,
        ownerUid: federationDealRoomAdminRecord.creatorUid,
        eventAt: squadXpApprovedAt
      });
    }


    return res.json({
      success: true,
      room: mapAdminFederationDealRoomDoc(freshSnap)
    });
  } catch (error) {
    console.error('admin federation deal room status update error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update Federation Deal Room.'
    });
  }
});

apiRouter.post('/api/admin/federation/connection-requests/:requestId/status', requireAdminSession, async (req, res) => {
  try {
    const requestId = cleanText(req.params.requestId);
    const nextStatus = cleanText(req.body?.status).toLowerCase();

    const allowedStatuses = new Set([
      'pending_admin_match',
      'pending_review',
      'matched',
      'pricing_sent',
      'paid',
      'intro_delivered',
      'completed',
      'rejected'
    ]);

    if (!requestId || !allowedStatuses.has(nextStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Valid request id and status are required.'
      });
    }

    const requestContext =
      await getAdminFederationEditableRecord(
        'federationConnectionRequests',
        requestId
      );

    const requestRef = requestContext.ref;
    const requestSnap = requestContext.snapshot;

    if (!requestSnap.exists) {
      return res.status(404).json({
        success: false,
        message: 'Federation connection request not found.'
      });
    }

    const now = Timestamp.now();

    const statusPatch = {
      status: nextStatus,
      adminStatus: nextStatus === 'rejected' ? 'rejected' : 'active',
      updatedAt: now,
      adminUpdatedAt: now,
      adminUpdatedBy: req.adminSession.username
    };

    if (nextStatus === 'paid') {
      statusPatch.paymentStatus = 'paid';
      statusPatch.paidAt = now;
    }

    if (nextStatus === 'intro_delivered') {
      statusPatch.introDeliveredAt = now;
    }

    if (nextStatus === 'completed') {
      statusPatch.completedAt = now;
    }

    await requestRef.set({ ...requestContext.mirrorData, ...statusPatch }, { merge: true });

    const updatedSnap = await requestRef.get();
    const updatedRequest = mapAdminFederationConnectionRequestDoc(updatedSnap);

    /* PATCH: Admin Federation request status Supabase sync batch 1 */
    await syncAdminFederationConnectionRequestToSupabaseRecord(
      requestId,
      updatedSnap.data() || {},
      {
        source: 'api/admin/federation/connection-requests/status',
        adminUsername: req.adminSession.username
      }
    );
    /* END PATCH: Admin Federation request status Supabase sync batch 1 */


    const academyEconomySynced =
      await syncFederationRequestToAcademyEconomy(updatedRequest, 'status');

    const requesterNotificationQueued =
      await appendFederationConnectionRequestNotificationToRequester(updatedRequest, 'status');

    return res.json({
      success: true,
      request: updatedRequest,
      academyEconomySynced,
      requesterNotificationQueued
    });
  } catch (error) {
    console.error('admin federation request status update error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to update Federation connection request.'
    });
  }
});

apiRouter.post('/api/admin/broadcasts', requireAdminSession, async (req, res) => {
  try {
    const audience = cleanText(req.body?.audience);
    const subject = cleanText(req.body?.subject);
    const message = cleanText(req.body?.message);

    if (!audience || !subject || !message) {
      return res.status(400).json({
        success: false,
        message: 'Audience, subject, and message are required.'
      });
    }

    const nowIso = new Date().toISOString();
    const ref = await createAdminBroadcastWithSupabaseSync({
      audience,
      subject,
      message,
      sentAt: nowIso,
      createdBy: req.adminSession.username
    });

    return res.status(201).json({
      success: true,
      broadcast: {
        id: ref.id,
        audience,
        subject,
        message,
        sentAt: nowIso
      }
    });
  } catch (error) {
    console.error('admin broadcast error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to send broadcast.'
    });
  }
});
apiRouter.post('/api/admin/applications/:applicationId/division-override', requireAdminSession, async (req, res) => {
  try {
    const applicationId = cleanText(req.params.applicationId);
    const requestedDivision = cleanText(req.body?.division || '').toLowerCase();
    const unlocked = req.body?.unlocked === true;
    const reason = cleanText(req.body?.reason || req.body?.adminNote || '');
    const expiresAt = cleanText(req.body?.expiresAt || '');

    if (!applicationId) {
      return res.status(400).json({
        success: false,
        message: 'Application id is required.'
      });
    }

    const plazaMatches = canonicalPlazaApplicationMatches(
      await yhuUsersSupabaseRepo.listCanonicalUsers({ limit: 5000 }),
      applicationId
    );

    if (plazaMatches.length > 1) {
      return res.status(409).json({ success: false, message: 'Duplicate Plaza application ID.' });
    }

    const canonicalPlazaUid = cleanText(plazaMatches[0]?.uid);
    let canonicalPlazaHash;
    let matchedUserDoc = null;
    let matchedUser = null;
    let matchedField = '';
    let inferredDivision = '';

    if (canonicalPlazaUid) {
      const row = await yhuUsersSupabaseRepo.getByUid(canonicalPlazaUid);
      if (!row || !canonicalPlazaApplicationMatches([{ uid: canonicalPlazaUid, row }], applicationId).length) {
        return res.status(409).json({ success: false, message: 'Plaza application changed. Reload.' });
      }
      canonicalPlazaHash = row.data_hash;
      matchedUser = canonicalApplicationRecord(row);
      matchedField = 'plazaApplication';
      inferredDivision = 'plaza';
    }

    const usersSnap = canonicalPlazaUid ? null : await firestore.collection('users').limit(5000).get();
    usersSnap?.forEach((docSnap) => {
      if (matchedUserDoc) return;

      const user = docSnap.data() || {};
      const plazaApplication =
        user.plazaApplication && typeof user.plazaApplication === 'object'
          ? user.plazaApplication
          : null;

      const federationApplication =
        user.federationApplication && typeof user.federationApplication === 'object'
          ? user.federationApplication
          : null;

      if (cleanText(plazaApplication?.id) === applicationId) {
        matchedUserDoc = docSnap;
        matchedUser = user;
        matchedField = 'plazaApplication';
        inferredDivision = 'plaza';
        return;
      }

      if (cleanText(federationApplication?.id) === applicationId) {
        matchedUserDoc = docSnap;
        matchedUser = user;
        matchedField = 'federationApplication';
        inferredDivision = 'federation';
      }
    });

    if ((!canonicalPlazaUid && !matchedUserDoc) || !matchedUser || !matchedField) {
      return res.status(404).json({
        success: false,
        message: 'Application owner not found.'
      });
    }

    const division = ['plaza', 'federation'].includes(requestedDivision)
      ? requestedDivision
      : inferredDivision;

    if (!['plaza', 'federation'].includes(division)) {
      return res.status(400).json({
        success: false,
        message: 'Division must be plaza or federation.'
      });
    }

    const nowIso = new Date().toISOString();

    const override = {
      division,
      active: unlocked,
      unlocked,
      status: unlocked ? 'active' : 'inactive',
      reason: reason || (unlocked
        ? `Manual ${division} application unlock granted by admin.`
        : `Manual ${division} application unlock removed by admin.`),
      expiresAt,
      updatedAt: nowIso,
      updatedBy: cleanText(req.adminSession?.username || 'admin')
    };

    const existingOverrides =
      matchedUser.divisionApplicationOverrides &&
      typeof matchedUser.divisionApplicationOverrides === 'object'
        ? matchedUser.divisionApplicationOverrides
        : {};

    const currentApplication =
      matchedUser[matchedField] && typeof matchedUser[matchedField] === 'object'
        ? matchedUser[matchedField]
        : {};

    const currentRequirement =
      currentApplication.academyUnlockRequirement &&
      typeof currentApplication.academyUnlockRequirement === 'object'
        ? currentApplication.academyUnlockRequirement
        : {};

    const currentTrack = cleanText(currentRequirement.track || '').toLowerCase();
    const shouldRestoreDirectStrategic =
      currentApplication.directStrategicApplicant === true ||
      cleanText(currentApplication.applicationTrack || '').toLowerCase() === 'direct_strategic' ||
      cleanText(currentApplication.membershipType || '').toLowerCase() === 'direct_strategic';

    const restoredTrack = shouldRestoreDirectStrategic
      ? 'direct_strategic'
      : 'academy_progression';

    const nextRequirement = {
      ...currentRequirement,
      track: unlocked
        ? 'admin_override'
        : currentTrack === 'admin_override'
          ? restoredTrack
          : (currentRequirement.track || restoredTrack),
      unlocked,
      label: unlocked
        ? 'Admin Override'
        : shouldRestoreDirectStrategic
          ? 'Direct Strategic Review'
          : (currentRequirement.label === 'Admin Override' ? 'Academy Score Locked' : (currentRequirement.label || 'Academy Score Locked')),
      copy: override.reason,
      divisionOverride: override
    };

    const nextApplication = {
      ...currentApplication,
      divisionOverride: override,
      academyUnlockRequirement: nextRequirement,
      updatedAt: nowIso,
      adminOverrideUpdatedAt: nowIso,
      adminOverrideUpdatedBy: override.updatedBy
    };

    const patch = {
      divisionApplicationOverrides: {
        ...existingOverrides,
        [division]: override
      },
      [matchedField]: nextApplication,
      updatedAt: nowIso,
      adminDivisionOverrideUpdatedAt: nowIso,
      adminDivisionOverrideUpdatedBy: override.updatedBy
    };

    if (canonicalPlazaUid) {
      await yhuUsersSupabaseRepo.patchByUid(canonicalPlazaUid, patch, {
        source: 'admin:plaza-application-override',
        expectedDataHash: canonicalPlazaHash
      });
    } else {
      await matchedUserDoc.ref.set(patch, { merge: true });
      await syncAdminYhuUserToSupabase(matchedUserDoc.ref, 'admin:matchedUserDoc-write');
      await syncAdminAcademyMemberProfileFromFirestoreUserRef(matchedUserDoc.id, matchedUserDoc.ref);
    }

    return res.json({
      success: true,
      division,
      override,
      application: nextApplication
    });
  } catch (error) {
    console.error('admin division override error:', error);

    return res.status(500).json({
      success: false,
      message: 'Failed to update division override.'
    });
  }
});
apiRouter.post('/api/admin/logout', async (req, res) => {
  const env = getEnvConfig();
  const cookies = parseCookies(req);
  const sessionId = cookies[ADMIN_SESSION_COOKIE];

  try {
    if (sessionId) {
      await deleteAdminSession(sessionId);
    }

    clearSessionCookie(res, env.secureCookies);

    return res.json({
      success: true,
      redirectTo: adminLoginPath
    });
  } catch (error) {
    console.error('Admin session logout error:', error);
    clearSessionCookie(res, env.secureCookies);

    return res.status(503).json({
      success: false,
      redirectTo: adminLoginPath,
      message: 'Admin session could not be fully revoked.'
    });
  }
});

return { pageRouter, apiRouter };
}
module.exports = {
  createAdminRouters,
  createPasswordHash
};

if (require.main === module) {
  const password = process.argv[2];

  if (!password) {
    console.error('Usage: node routes/admin-auth-routes.js "YourPasswordHere"');
    process.exit(1);
  }

  console.log(createPasswordHash(password));
}

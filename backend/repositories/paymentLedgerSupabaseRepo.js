const { firestore } = require('../../config/firebaseAdmin');
const { yhuSupabaseAdmin } = require('../../config/supabaseAdmin');
const yhuUsers = require('./yhuUsersSupabaseRepo');
const { createHash } = require('node:crypto');

const TABLE = 'yhu_payment_ledger_records';

const usersCol = firestore.collection('users');
const universeReferralLedgerCol = firestore.collection('universeReferralLedger');

function nowIso() {
    return new Date().toISOString();
}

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

function roundMoney(value = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

function normalizeCurrency(value = 'USD') {
    return cleanText(value || 'USD').toUpperCase().slice(0, 12) || 'USD';
}

function normalizeLedgerIdPart(value = '') {
    return cleanText(value)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 90);
}

function buildPaymentRecordId(sourceDivision = '', sourceFeature = '', sourceRecordId = '') {
    const division = normalizeLedgerIdPart(sourceDivision || 'unknown');
    const feature = normalizeLedgerIdPart(sourceFeature || 'general');
    const record = normalizeLedgerIdPart(sourceRecordId || String(Date.now()));
    return ('pay_' + division + '_' + feature + '_' + record).slice(0, 240);
}

function buildPayoutRecordId(receiverUid = '', sourceRecordId = '') {
    const receiver = normalizeLedgerIdPart(receiverUid || 'receiver');
    const record = normalizeLedgerIdPart(
        sourceRecordId || String(Date.now()) + '_' + Math.random().toString(36).slice(2, 8)
    );

    return ('payout_' + receiver + '_' + record).slice(0, 240);
}

function normalizePaymentProvider(value = 'unselected') {
    const raw = cleanLower(value || 'unselected');

    if (raw === 'stripe') return 'stripe';
    if (raw === 'oxapay') return 'oxapay';
    if (raw === 'manual') return 'manual';
    if (raw === 'google_play') return 'google_play';
    if (
        raw === 'apple' ||
        raw === 'apple_iap' ||
        raw === 'app_store'
    ) {
        return 'apple';
    }

    return 'unselected';
}

function normalizePaymentStatus(value = 'draft') {
    const raw = cleanLower(value || 'draft');

    if (raw === 'draft') return 'draft';
    if (raw === 'checkout_started') return 'checkout_started';
    if (raw === 'pending') return 'pending';
    if (raw === 'paid') return 'paid';
    if (raw === 'failed') return 'failed';
    if (raw === 'expired') return 'expired';
    if (raw === 'refunded') return 'refunded';
    if (raw === 'cancelled' || raw === 'canceled') return 'cancelled';

    return 'draft';
}

function resolvePaymentStatusTransition(
    currentValue = 'draft',
    requestedValue = 'draft'
) {
    const current =
        normalizePaymentStatus(
            currentValue || 'draft'
        );

    const requested =
        normalizePaymentStatus(
            requestedValue || current
        );

    /*
     * A completed payment is historical fact.
     * Late/out-of-order provider events must not
     * regress it back to pending/failed/expired.
     *
     * Refund is the only valid post-paid terminal
     * transition.
     */
    if (current === 'paid') {
        if (
            requested === 'paid' ||
            requested === 'refunded'
        ) {
            return requested;
        }

        return 'paid';
    }

    /*
     * Once refunded, the original payment record
     * remains refunded. A later webhook cannot turn
     * the same transaction back into paid/pending.
     */
    if (current === 'refunded') {
        return 'refunded';
    }

    return requested;
}

function normalizePayoutMethod(value = 'local_bank') {
    const raw = cleanLower(value || 'local_bank');

    if (raw === 'local_bank') return 'local_bank';
    if (raw === 'bank' || raw === 'bank_transfer') return 'local_bank';
    if (raw === 'card' || raw === 'credit_card' || raw === 'debit_card') return 'card';
    if (raw === 'crypto' || raw === 'cryptocurrency') return 'crypto';
    if (raw === 'manual') return 'manual';

    return 'local_bank';
}

function normalizePayoutStatus(value = 'pending_review') {
    const raw = cleanLower(value || 'pending_review');

    if (raw === 'pending_review') return 'pending_review';
    if (raw === 'approved') return 'approved';
    if (raw === 'processing') return 'processing';
    if (raw === 'paid') return 'paid';
    if (raw === 'rejected') return 'rejected';
    if (raw === 'failed') return 'failed';

    return 'pending_review';
}

function maskMiddle(value = '', visibleStart = 4, visibleEnd = 4) {
    const clean = cleanText(value);

    if (!clean) return '';
    if (clean.length <= visibleStart + visibleEnd + 2) {
        return clean.slice(0, 2) + '***';
    }

    return clean.slice(0, visibleStart) + '***' + clean.slice(-visibleEnd);
}

function toIso(value) {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (value instanceof Date) return value.toISOString();
    if (typeof value.toDate === 'function') return value.toDate().toISOString();

    if (typeof value === 'object') {
        if (Number.isFinite(value._seconds)) return new Date(value._seconds * 1000).toISOString();
        if (Number.isFinite(value.seconds)) return new Date(value.seconds * 1000).toISOString();
    }

    return cleanText(value);
}

function rowData(row = {}) {
    return row && row.data && typeof row.data === 'object' ? row.data : {};
}

function collectionPathForRecordType(recordType = '') {
    if (recordType === 'payout') return 'yhPayoutLedger';
    if (recordType === 'universe_referral_commission') return 'universeReferralCommissionLedger';
    return 'yhPaymentLedger';
}

function sourceDocumentPathFor(recordType = '', id = '') {
    return collectionPathForRecordType(recordType) + '/' + cleanText(id);
}

function mapPaymentDataFromInput(input = {}, existing = {}) {
    const now = nowIso();

    return {
        ...existing,

        id: cleanText(input.id || existing.id),
        sourceDivision: cleanText(input.sourceDivision ?? existing.sourceDivision),
        sourceFeature: cleanText(input.sourceFeature ?? existing.sourceFeature),
        sourceRecordId: cleanText(input.sourceRecordId ?? existing.sourceRecordId),

        payerUid: cleanText(input.payerUid ?? existing.payerUid),
        payerEmail: cleanText(input.payerEmail ?? existing.payerEmail).toLowerCase(),
        payerName: cleanText(input.payerName ?? existing.payerName),

        provider: normalizePaymentProvider(input.provider ?? existing.provider ?? 'unselected'),
        providerOptions: Array.isArray(input.providerOptions)
            ? input.providerOptions.map(normalizePaymentProvider).filter((item) => item !== 'unselected')
            : Array.isArray(existing.providerOptions)
                ? existing.providerOptions
                : ['stripe', 'oxapay', 'manual'],
        providerPaymentId: cleanText(input.providerPaymentId ?? existing.providerPaymentId),
        providerCheckoutUrl: cleanText(input.providerCheckoutUrl ?? existing.providerCheckoutUrl),
        providerStatus: cleanText(input.providerStatus ?? existing.providerStatus),

        amount: toNumber(input.amount ?? existing.amount, 0),
        currency: normalizeCurrency(input.currency ?? existing.currency ?? 'USD'),

        cryptoAmount: toNumber(input.cryptoAmount ?? existing.cryptoAmount, 0),
        cryptoCurrency: cleanText(input.cryptoCurrency ?? existing.cryptoCurrency).toUpperCase(),
        cryptoNetwork: cleanText(input.cryptoNetwork ?? existing.cryptoNetwork),

        status: normalizePaymentStatus(input.status ?? existing.status ?? 'draft'),
        paymentMethod: cleanText(input.paymentMethod ?? existing.paymentMethod ?? 'unselected'),

        platformCommissionAmount: toNumber(input.platformCommissionAmount ?? existing.platformCommissionAmount, 0),
        operatorPayoutAmount: toNumber(input.operatorPayoutAmount ?? existing.operatorPayoutAmount, 0),

        metadata: {
            ...(existing.metadata && typeof existing.metadata === 'object' ? existing.metadata : {}),
            ...(input.metadata && typeof input.metadata === 'object' ? input.metadata : {})
        },

        createdAt: toIso(existing.createdAt) || toIso(input.createdAt) || now,
        updatedAt: now,

        paidAt: input.paidAt !== undefined
            ? toIso(input.paidAt)
            : normalizePaymentStatus(input.status ?? existing.status) === 'paid'
                ? (toIso(existing.paidAt) || now)
                : toIso(existing.paidAt),

        expiresAt: toIso(input.expiresAt ?? existing.expiresAt)
    };
}

function mapPayoutDataFromInput(input = {}, existing = {}) {
    const now = nowIso();

    const rawAccountNumber = cleanText(input.accountNumber);
    const rawWalletAddress = cleanText(input.walletAddress);

    return {
        ...existing,

        id: cleanText(input.id || existing.id),

        receiverUid: cleanText(input.receiverUid ?? existing.receiverUid),
        receiverEmail: cleanText(input.receiverEmail ?? existing.receiverEmail).toLowerCase(),
        receiverName: cleanText(input.receiverName ?? existing.receiverName),

        sourceDivision: cleanText(input.sourceDivision ?? existing.sourceDivision ?? 'academy'),
        sourceFeature: cleanText(input.sourceFeature ?? existing.sourceFeature),
        sourcePaymentId: cleanText(input.sourcePaymentId ?? existing.sourcePaymentId),
        sourceRecordId: cleanText(input.sourceRecordId ?? existing.sourceRecordId),

        method: normalizePayoutMethod(input.method ?? existing.method),
        provider: normalizePaymentProvider(input.provider ?? existing.provider ?? 'manual'),
        providerPaymentId: cleanText(
            input.providerPaymentId ??
            input.transferReference ??
            input.adminDisbursementReference ??
            existing.providerPaymentId
        ),
        providerStatus: cleanText(input.providerStatus ?? input.disbursementStatus ?? existing.providerStatus),

        amount: toNumber(input.amount ?? existing.amount, 0),
        currency: normalizeCurrency(input.currency ?? existing.currency ?? 'USD'),

        bankCountry: cleanText(input.bankCountry ?? existing.bankCountry),
        bankName: cleanText(input.bankName ?? existing.bankName),
        accountName: cleanText(input.accountName ?? existing.accountName),
        accountNumberMasked: rawAccountNumber
            ? maskMiddle(rawAccountNumber, 2, 3)
            : cleanText(input.accountNumberMasked ?? existing.accountNumberMasked),

        cardLast4: cleanText(input.cardLast4 || input.cardNumber || existing.cardLast4).slice(-4),

        cryptoCurrency: cleanText(input.cryptoCurrency ?? existing.cryptoCurrency).toUpperCase().slice(0, 20),
        cryptoNetwork: cleanText(input.cryptoNetwork ?? existing.cryptoNetwork).slice(0, 80),
        walletAddressMasked: rawWalletAddress
            ? maskMiddle(rawWalletAddress, 6, 6)
            : cleanText(input.walletAddressMasked ?? existing.walletAddressMasked),

        status: normalizePayoutStatus(input.status ?? existing.status ?? 'pending_review'),
        adminNote: cleanText(input.adminNote ?? existing.adminNote),

        metadata: {
            ...(existing.metadata && typeof existing.metadata === 'object' ? existing.metadata : {}),
            ...(input.metadata && typeof input.metadata === 'object' ? input.metadata : {})
        },

        createdAt: toIso(existing.createdAt) || toIso(input.createdAt) || now,
        approvedAt: toIso(existing.approvedAt),
        processingAt: toIso(existing.processingAt),
        paidAt: toIso(existing.paidAt),
        rejectedAt: toIso(existing.rejectedAt),
        failedAt: toIso(existing.failedAt),
        updatedAt: now
    };
}

function mapPaymentRecordFromData(data = {}, fallbackId = '') {
    return {
        id: cleanText(data.id || fallbackId),

        sourceDivision: cleanText(data.sourceDivision),
        sourceFeature: cleanText(data.sourceFeature),
        sourceRecordId: cleanText(data.sourceRecordId),

        payerUid: cleanText(data.payerUid),
        payerEmail: cleanText(data.payerEmail).toLowerCase(),
        payerName: cleanText(data.payerName),

        provider: normalizePaymentProvider(data.provider),
        providerOptions: Array.isArray(data.providerOptions)
            ? data.providerOptions.map(normalizePaymentProvider).filter((item) => item !== 'unselected')
            : ['stripe', 'oxapay', 'manual'],
        providerPaymentId: cleanText(data.providerPaymentId),
        providerCheckoutUrl: cleanText(data.providerCheckoutUrl),
        providerStatus: cleanText(data.providerStatus),

        amount: toNumber(data.amount, 0),
        currency: normalizeCurrency(data.currency),

        cryptoAmount: toNumber(data.cryptoAmount, 0),
        cryptoCurrency: cleanText(data.cryptoCurrency).toUpperCase(),
        cryptoNetwork: cleanText(data.cryptoNetwork),

        status: normalizePaymentStatus(data.status),
        paymentMethod: cleanText(data.paymentMethod || 'unselected'),

        platformCommissionAmount: toNumber(data.platformCommissionAmount, 0),
        operatorPayoutAmount: toNumber(data.operatorPayoutAmount, 0),

        metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : {},

        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
        paidAt: toIso(data.paidAt),
        expiresAt: toIso(data.expiresAt)
    };
}

function mapPayoutRecordFromData(data = {}, fallbackId = '') {
    return {
        id: cleanText(data.id || fallbackId),

        receiverUid: cleanText(data.receiverUid),
        receiverEmail: cleanText(data.receiverEmail).toLowerCase(),
        receiverName: cleanText(data.receiverName),

        sourceDivision: cleanText(data.sourceDivision || 'academy'),
        sourceFeature: cleanText(data.sourceFeature || ''),
        sourcePaymentId: cleanText(data.sourcePaymentId),
        sourceRecordId: cleanText(data.sourceRecordId),

        method: normalizePayoutMethod(data.method),
        provider: normalizePaymentProvider(data.provider || 'manual'),
        providerPaymentId: cleanText(data.providerPaymentId),
        providerStatus: cleanText(data.providerStatus),

        amount: toNumber(data.amount, 0),
        currency: normalizeCurrency(data.currency),

        bankCountry: cleanText(data.bankCountry),
        bankName: cleanText(data.bankName),
        accountName: cleanText(data.accountName),
        accountNumberMasked: cleanText(data.accountNumberMasked),

        cardLast4: cleanText(data.cardLast4).slice(-4),

        cryptoCurrency: cleanText(data.cryptoCurrency).toUpperCase(),
        cryptoNetwork: cleanText(data.cryptoNetwork),
        walletAddressMasked: cleanText(data.walletAddressMasked),

        status: normalizePayoutStatus(data.status),
        adminNote: cleanText(data.adminNote),

        metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : {},

        createdAt: toIso(data.createdAt),
        approvedAt: toIso(data.approvedAt),
        processingAt: toIso(data.processingAt),
        paidAt: toIso(data.paidAt),
        rejectedAt: toIso(data.rejectedAt),
        failedAt: toIso(data.failedAt),
        updatedAt: toIso(data.updatedAt)
    };
}

function mapCommissionRecordFromData(data = {}, fallbackId = '') {
    return {
        id: cleanText(data.id || fallbackId),
        type: 'universe_referral_commission',

        referrerUid: cleanText(data.referrerUid),
        referrerEmail: cleanText(data.referrerEmail).toLowerCase(),
        referrerName: cleanText(data.referrerName),
        referrerUsername: cleanText(data.referrerUsername),

        referredUid: cleanText(data.referredUid),
        referredEmail: cleanText(data.referredEmail).toLowerCase(),
        referredName: cleanText(data.referredName),
        referredUsername: cleanText(data.referredUsername),

        referralCode: cleanText(data.referralCode),
        referralLedgerId: cleanText(data.referralLedgerId),

        sourceDivision: cleanText(data.sourceDivision),
        sourceFeature: cleanText(data.sourceFeature),
        sourceRecordId: cleanText(data.sourceRecordId),
        sourcePaymentId: cleanText(data.sourcePaymentId),

        provider: normalizePaymentProvider(data.provider),
        providerPaymentId: cleanText(data.providerPaymentId),

        paymentAmount: toNumber(data.paymentAmount, 0),
        grossAmount: toNumber(data.grossAmount, 0),
        commissionRatePercent: toNumber(data.commissionRatePercent, 0),
        commissionRate: toNumber(data.commissionRate, 0),
        commissionAmount: toNumber(data.commissionAmount || data.amount, 0),
        amount: toNumber(data.amount || data.commissionAmount, 0),
        currency: normalizeCurrency(data.currency),

        status: cleanText(data.status || 'available'),
        metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : {},

        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt)
    };
}

function mapPaymentRecordRow(row = {}) {
    return mapPaymentRecordFromData(rowData(row), row.source_document_id);
}

function mapPayoutRecordRow(row = {}) {
    return mapPayoutRecordFromData(rowData(row), row.source_document_id);
}

function mapPaymentRecordDoc(docSnap) {
    return mapPaymentRecordFromData(docSnap.data() || {}, docSnap.id);
}

function mapPayoutRecordDoc(docSnap) {
    return mapPayoutRecordFromData(docSnap.data() || {}, docSnap.id);
}

async function getRow(recordType = '', id = '') {
    const { data, error } = await yhuSupabaseAdmin
        .from(TABLE)
        .select('*')
        .eq('record_type', recordType)
        .eq('source_document_id', cleanText(id))
        .maybeSingle();

    if (error) throw new Error('Payment ledger Supabase get failed: ' + error.message);
    return data || null;
}

async function listRows(recordType = '', limit = 300) {
    const safeLimit = Math.max(1, Math.min(500, Number(limit) || 300));

    const { data, error } = await yhuSupabaseAdmin
        .from(TABLE)
        .select('*')
        .eq('record_type', recordType)
        .order('updated_at_source', { ascending: false, nullsFirst: false })
        .limit(safeLimit);

    if (error) throw new Error('Payment ledger Supabase list failed: ' + error.message);
    return Array.isArray(data) ? data : [];
}

async function upsertLedgerRow(recordType = '', id = '', data = {}, { insertOnce = false } = {}) {
    const cleanId = cleanText(id);
    const collectionPath = collectionPathForRecordType(recordType);
    const documentPath = sourceDocumentPathFor(recordType, cleanId);
    const now = nowIso();

    const row = {
        firebase_app: 'supabase',
        source_collection_path: collectionPath,
        source_collection_root: collectionPath,
        source_document_id: cleanId,
        source_document_path: documentPath,
        record_type: recordType,

        user_id: cleanText(
            data.payerUid ||
            data.receiverUid ||
            data.referrerUid ||
            data.referredUid ||
            data.userId ||
            ''
        ),

        payer_uid: cleanText(data.payerUid),
        receiver_uid: cleanText(data.receiverUid),
        referrer_uid: cleanText(data.referrerUid),
        referred_uid: cleanText(data.referredUid),

        source_division: cleanLower(data.sourceDivision),
        source_feature: cleanLower(data.sourceFeature),
        source_record_id: cleanText(data.sourceRecordId),
        source_payment_id: cleanText(data.sourcePaymentId),

        provider: normalizePaymentProvider(data.provider),
        provider_payment_id: cleanText(data.providerPaymentId),
        provider_status: cleanText(data.providerStatus),

        status: cleanLower(data.status),
        method: cleanLower(data.method),
        payment_method: cleanText(data.paymentMethod),

        amount: toNumber(data.amount, 0),
        currency: normalizeCurrency(data.currency),

        platform_commission_amount: toNumber(data.platformCommissionAmount, 0),
        operator_payout_amount: toNumber(data.operatorPayoutAmount, 0),
        commission_amount: toNumber(data.commissionAmount || data.amount, 0),

        data,

        created_at_source: toIso(data.createdAt) || now,
        updated_at_source: toIso(data.updatedAt) || now,
        paid_at_source: toIso(data.paidAt) || null,
        updated_at: now
    };

    const { data: saved, error } = await yhuSupabaseAdmin
        .from(TABLE)
        .upsert(row, { onConflict: 'source_document_path', ignoreDuplicates: insertOnce })
        .select('*')
        .maybeSingle();

    if (error) throw new Error('Payment ledger Supabase upsert failed: ' + error.message);
    if (!saved && insertOnce) return getRow(recordType, cleanId);
    if (!saved) throw new Error('Payment ledger Supabase upsert did not return a row.');
    return saved;
}

async function upsertPaymentRecord(input = {}) {
    const id = cleanText(input.id) || buildPaymentRecordId(
        input.sourceDivision,
        input.sourceFeature,
        input.sourceRecordId
    );

    const existingRow =
        await getRow(
            'payment',
            id
        ).catch(() => null);

    const existingData =
        rowData(existingRow);

    const requestedStatus =
        normalizePaymentStatus(
            input.status ??
            existingData.status ??
            'draft'
        );

    const effectiveStatus =
        resolvePaymentStatusTransition(
            existingData.status ||
            'draft',
            requestedStatus
        );

    const data =
        mapPaymentDataFromInput(
            {
                ...input,
                id,
                status:
                    effectiveStatus
            },
            existingData
        );

    const saved = await upsertLedgerRow('payment', id, data);
    const payment = mapPaymentRecordRow(saved);

    if (payment.status === 'paid') {
        await maybeCreateUniverseReferralCommissionForPayment(payment);
    }

    return payment;
}

async function getPaymentRecordById(paymentId = '') {
    const cleanId = cleanText(paymentId);

    if (!cleanId) {
        throw new Error('Missing payment id.');
    }

    const row = await getRow('payment', cleanId);

    if (!row) {
        const error = new Error('Payment record not found.');
        error.statusCode = 404;
        throw error;
    }

    return mapPaymentRecordRow(row);
}

async function updatePaymentRecordStatus(paymentId = '', input = {}) {
    const cleanId = cleanText(paymentId);

    if (!cleanId) {
        throw new Error('Missing payment id.');
    }

    const row = await getRow('payment', cleanId);

    if (!row) {
        const error = new Error('Payment record not found.');
        error.statusCode = 404;
        throw error;
    }

    const current =
        rowData(row);

    const requestedStatus =
        normalizePaymentStatus(
            input.status ??
            current.status ??
            'draft'
        );

    const effectiveStatus =
        resolvePaymentStatusTransition(
            current.status ||
            'draft',
            requestedStatus
        );

    const nextInput = {
        ...input,
        id: cleanId,
        status:
            effectiveStatus
    };

    const data =
        mapPaymentDataFromInput(
            nextInput,
            current
        );

    const saved = await upsertLedgerRow('payment', cleanId, data);
    const payment = mapPaymentRecordRow(saved);

    if (payment.status === 'paid') {
        await maybeCreateUniverseReferralCommissionForPayment(payment);
    }

    return payment;
}

async function listPaymentsForUser(uid = '', limit = 80) {
    const cleanUid = cleanText(uid);
    if (!cleanUid) return [];

    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 80));

    const { data, error } = await yhuSupabaseAdmin
        .from(TABLE)
        .select('*')
        .eq('record_type', 'payment')
        .eq('payer_uid', cleanUid)
        .order('updated_at_source', { ascending: false, nullsFirst: false })
        .limit(safeLimit);

    if (error) throw new Error('Payment ledger Supabase user list failed: ' + error.message);

    return (Array.isArray(data) ? data : [])
        .map(mapPaymentRecordRow)
        .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

async function listAdminPaymentRecords(limit = 300) {
    const rows = await listRows('payment', limit);

    return rows
        .map(mapPaymentRecordRow)
        .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

async function createPayoutRequest(input = {}) {
    const id = cleanText(input.id) || buildPayoutRecordId(input.receiverUid, input.sourceRecordId);
    const existingRow = await getRow('payout', id).catch(() => null);
    const existingData = rowData(existingRow);

    const data = mapPayoutDataFromInput(
        {
            ...input,
            id
        },
        existingData
    );

    const saved = await upsertLedgerRow('payout', id, data);
    return mapPayoutRecordRow(saved);
}

async function listWalletReservationRows(uid) {
    const { readWalletBalanceRows } = require('../services/yhuWalletBalanceReads');
    const rows = await readWalletBalanceRows(yhuSupabaseAdmin, {
        table: TABLE,
        recordType: 'payout',
        ownerColumn: 'receiver_uid',
        uid,
        // Financial projection only; exclude bank details and unrelated metadata.
        fields: 'source_document_path,source_document_id,source_division,source_feature,provider_status,amount,currency,status,data_division:data->>sourceDivision,data_feature:data->>sourceFeature,data_provider_status:data->>providerStatus,data_amount:data->>amount,data_currency:data->>currency,data_status:data->>status'
    });

    return rows.map(row => ({
        id: cleanText(row.source_document_id),
        sourceDivision: cleanText(row.source_division || row.data_division || 'academy'),
        sourceFeature: cleanLower(row.source_feature || row.data_feature),
        providerStatus: cleanLower(row.provider_status || row.data_provider_status),
        amount: toNumber(row.amount ?? row.data_amount, 0),
        currency: normalizeCurrency(row.currency || row.data_currency),
        status: normalizePayoutStatus(row.status || row.data_status)
    }));
}

async function listPayoutsForUser(uid = '', limit = 80) {
    const cleanUid = cleanText(uid);
    if (!cleanUid) return [];

    const safeLimit = Math.max(1, Math.min(200, Number(limit) || 80));

    const { data, error } = await yhuSupabaseAdmin
        .from(TABLE)
        .select('*')
        .eq('record_type', 'payout')
        .eq('receiver_uid', cleanUid)
        .order('updated_at_source', { ascending: false, nullsFirst: false })
        .limit(safeLimit);

    if (error) throw new Error('Payment ledger Supabase payout user list failed: ' + error.message);

    return (Array.isArray(data) ? data : [])
        .map(mapPayoutRecordRow)
        .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

async function findPayoutSummaryForUser(uid = '', payoutId = '') {
    const owner = cleanText(uid);
    const id = cleanText(payoutId);
    if (!owner || !id) return null;

    const { data, error } = await yhuSupabaseAdmin
        .from(TABLE)
        .select('source_document_id,source_division,source_feature,method,provider,status,amount,currency')
        .eq('record_type', 'payout')
        .eq('receiver_uid', owner)
        .eq('source_document_id', id)
        .maybeSingle();

    if (error) throw new Error('Payment ledger Supabase payout summary read failed');
    if (!data) return null;

    return {
        id: cleanText(data.source_document_id),
        sourceDivision: cleanText(data.source_division),
        sourceFeature: cleanText(data.source_feature),
        method: normalizePayoutMethod(data.method),
        provider: normalizePaymentProvider(data.provider || 'manual'),
        amount: toNumber(data.amount, 0),
        currency: normalizeCurrency(data.currency),
        status: normalizePayoutStatus(data.status)
    };
}

async function listAdminPayoutRecords(limit = 300) {
    const rows = await listRows('payout', limit);

    return rows
        .map(mapPayoutRecordRow)
        .sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

async function getPayoutRecordById(
    payoutId = ''
) {
    const cleanId =
        cleanText(
            payoutId
        );

    if (!cleanId) {
        const error =
            new Error(
                'Missing payout id.'
            );

        error.statusCode = 400;
        throw error;
    }

    const row =
        await getRow(
            'payout',
            cleanId
        );

    if (!row) {
        const error =
            new Error(
                'Payout request not found.'
            );

        error.statusCode = 404;
        throw error;
    }

    return mapPayoutRecordRow(
        row
    );
}

async function updatePayoutRecordStatus(payoutId = '', input = {}) {
    const cleanId = cleanText(payoutId);

    if (!cleanId) {
        throw new Error('Missing payout id.');
    }

    const row = await getRow('payout', cleanId);

    if (!row) {
        const error = new Error('Payout request not found.');
        error.statusCode = 404;
        throw error;
    }

    const current =
        rowData(row);

    const now =
        nowIso();

    const requestedStatus =
        cleanLower(
            input.status ||
            current.status ||
            'pending_review'
        );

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
        const error =
            new Error(
                'Invalid payout status.'
            );

        error.statusCode = 400;
        throw error;
    }

    const currentStatus =
        normalizePayoutStatus(
            current.status ||
            'pending_review'
        );

    const status =
        normalizePayoutStatus(
            requestedStatus
        );
    const isReferralWithdrawal = current.sourceFeature === 'universe_referral_withdrawal';
    if (isReferralWithdrawal && ['paid','rejected','failed'].includes(currentStatus)) {
        if (status === currentStatus) return mapPayoutRecordRow(row);
        throw Object.assign(new Error('This referral withdrawal is closed. A new request is required.'), { statusCode: 409 });
    }
    if (isReferralWithdrawal && (
        (input.provider && normalizePaymentProvider(input.provider) !== 'manual') ||
        (input.method && normalizePayoutMethod(input.method) !== 'local_bank')
    )) throw Object.assign(new Error('Referral withdrawals require manual bank review.'), { statusCode: 400 });

    /*
     * Payout state machine.
     *
     * Prevent direct jumps such as:
     * pending_review -> paid
     *
     * and terminal regressions such as:
     * paid -> pending_review
     */
    const allowedTransitions = {
        pending_review: [
            'pending_review',
            'approved',
            'rejected'
        ],

        approved: [
            'approved',
            'processing',
            'rejected'
        ],

        processing: [
            'processing',
            'paid',
            'failed'
        ],

        failed: [
            'failed',
            'processing',
            'rejected'
        ],

        paid: [
            'paid'
        ],

        rejected: [
            'rejected'
        ]
    };

    if (
        !(
            allowedTransitions[
                currentStatus
            ] || []
        ).includes(
            status
        )
    ) {
        const error =
            new Error(
                `Invalid payout transition: ${currentStatus} -> ${status}.`
            );

        error.statusCode = 409;
        throw error;
    }

    // A charge reversal after a request was filed may remove its balance backing.
    if (isReferralWithdrawal && ['approved','processing'].includes(status)) {
        const {data:backed,error} = await yhuSupabaseAdmin.rpc('yhu_referral_withdrawal_is_backed', {p_uid:current.receiverUid});
        if (error) throw Object.assign(new Error('Could not verify available referral funds.'), {statusCode:503});
        if (backed !== true) throw Object.assign(new Error('Referral earnings no longer cover the reserved withdrawals. Do not send funds.'), {statusCode:409});
    }

    const patch = {
        ...input,
        id: cleanId,
        status,
        method: input.method ? normalizePayoutMethod(input.method) : normalizePayoutMethod(current.method),
        provider: input.provider ? normalizePaymentProvider(input.provider) : normalizePaymentProvider(current.provider || 'manual'),
        providerPaymentId: cleanText(
            input.providerPaymentId ||
            input.transferReference ||
            input.adminDisbursementReference ||
            current.providerPaymentId ||
            ''
        ),
        providerStatus: cleanText(input.providerStatus || input.disbursementStatus || current.providerStatus || ''),
        adminNote: cleanText(input.adminNote || current.adminNote || ''),
        metadata: {
            ...(current.metadata && typeof current.metadata === 'object' ? current.metadata : {}),
            ...(input.metadata && typeof input.metadata === 'object' ? input.metadata : {}),
            adminDisbursementReference: cleanText(
                input.providerPaymentId ||
                input.transferReference ||
                input.adminDisbursementReference ||
                current.providerPaymentId ||
                ''
            ),
            adminDisbursementUpdatedAt: now
        }
    };
    if (
        status === 'paid' &&
        !cleanText(
            patch.providerPaymentId
        )
    ) {
        const error =
            new Error(
                'A payment reference is required before a payout can be marked paid.'
            );

        error.statusCode = 400;
        throw error;
    }
    if (status === 'approved') patch.approvedAt = current.approvedAt || now;
    if (status === 'processing') patch.processingAt = current.processingAt || now;
    if (status === 'paid') patch.paidAt = current.paidAt || now;
    if (status === 'rejected') patch.rejectedAt = current.rejectedAt || now;
    if (status === 'failed') patch.failedAt = current.failedAt || now;

    const data = mapPayoutDataFromInput(patch, current);
    data.approvedAt = toIso(patch.approvedAt || current.approvedAt);
    data.processingAt = toIso(patch.processingAt || current.processingAt);
    data.paidAt = toIso(patch.paidAt || current.paidAt);
    data.rejectedAt = toIso(patch.rejectedAt || current.rejectedAt);
    data.failedAt = toIso(patch.failedAt || current.failedAt);

    if (isReferralWithdrawal) {
        const {data:saved,error} = await yhuSupabaseAdmin.from(TABLE)
            .update({status:data.status,provider_status:data.providerStatus,provider_payment_id:data.providerPaymentId,
                paid_at_source:data.paidAt || null,updated_at_source:data.updatedAt,updated_at:data.updatedAt,data})
            .eq('id',row.id).eq('status',row.status).eq('updated_at',row.updated_at).select('*').maybeSingle();
        if (error) throw new Error('Could not update the referral withdrawal.');
        if (!saved) throw Object.assign(new Error('Referral withdrawal changed during review. Reload before retrying.'), { statusCode: 409 });
        return mapPayoutRecordRow(saved);
    }
    const saved = await upsertLedgerRow('payout', cleanId, data);
    return mapPayoutRecordRow(saved);
}

function normalizeUniverseReferralCode(value = '') {
    return cleanText(value)
        .toUpperCase()
        .replace(/[^A-Z0-9_-]+/g, '')
        .slice(0, 48);
}

function isInactiveUniverseReferralAccount(userData = {}) {
    const accountStatus = cleanLower(
        userData.accountStatus ||
        userData.userStatus ||
        userData.status ||
        ''
    );

    const referralStatus = cleanLower(
        userData.universeReferral?.status ||
        userData.referralStatus ||
        'active'
    );

    const blockedStatuses = new Set([
        'deleted',
        'deactivated',
        'disabled',
        'suspended',
        'banned',
        'blocked',
        'inactive'
    ]);

    return blockedStatuses.has(accountStatus) || blockedStatuses.has(referralStatus);
}

function buildUniverseReferralCommissionId(paymentId = '') {
    const cleanPaymentId = normalizeLedgerIdPart(paymentId);
    return ('universe_ref_comm_' + cleanPaymentId).slice(0, 240);
}

const { UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT, UNIVERSE_REFERRAL_COMMISSION_RATE } = require('../services/yhuReferralPolicy');

async function resolveUniverseReferralAttributionForPayer(payment = {}) {
    const payerUid = cleanText(payment.payerUid);
    const payerEmail = cleanText(payment.payerEmail).toLowerCase();

    if (!payerUid) return null;

    const canonicalUser = async (uid) => {
        const row = await yhuUsers.getByUid(uid);
        if (row) return { ...row.raw_data, ...row.data, email: row.email || row.data?.email || row.raw_data?.email,
            accountStatus: row.is_deleted ? 'deleted' : row.account_status || row.data?.accountStatus || row.raw_data?.accountStatus };
        const snap = await usersCol.doc(uid).get();
        return snap.exists ? snap.data() : null;
    };
    const payerData = await canonicalUser(payerUid) || {};
    if (isInactiveUniverseReferralAccount({ accountStatus: payerData.accountStatus })) return null;
    const referredBy = payerData.referredBy && typeof payerData.referredBy === 'object'
        ? payerData.referredBy
        : {};

    let referrerUid = cleanText(referredBy.referrerUid || referredBy.uid || referredBy.id);
    let referralCode = normalizeUniverseReferralCode(referredBy.code || referredBy.referralCode);
    let referralLedgerId = '';

    if (!referrerUid) {
        const fallbackSnap = await universeReferralLedgerCol
            .where('referredUid', '==', payerUid)
            .limit(2)
            .get();

        const fallbackDoc = fallbackSnap?.size === 1 ? fallbackSnap.docs[0] : null;
        const fallbackData = fallbackDoc?.data?.() || {};

        referrerUid = cleanText(fallbackData.referrerUid);
        referralCode = normalizeUniverseReferralCode(fallbackData.referralCode || referralCode);
        referralLedgerId = cleanText(fallbackDoc?.id || '');
    }

    if (!referrerUid || referrerUid === payerUid) return null;

    const referrerData = await canonicalUser(referrerUid);
    if (!referrerData) return null;
    const referrerEmail = cleanText(referrerData.email).toLowerCase();

    if (referrerEmail && payerEmail && referrerEmail === payerEmail) return null;
    if (isInactiveUniverseReferralAccount(referrerData)) return null;

    if (!referralLedgerId) {
        referralLedgerId = 'universe_ref_' + referrerUid + '_' + payerUid;
    }

    return {
        referrerUid,
        referrerEmail,
        referrerName: cleanText(
            referrerData.fullName ||
            referrerData.displayName ||
            referrerData.name ||
            referrerData.username ||
            referredBy.referrerName ||
            'YH Member'
        ),
        referrerUsername: cleanText(referrerData.username || referredBy.referrerUsername),
        referredUid: payerUid,
        referredEmail: payerEmail,
        referredName: cleanText(payment.payerName || payerData.fullName || payerData.displayName || payerData.name || payerData.username),
        referredUsername: cleanText(payerData.username),
        referralCode,
        referralLedgerId
    };
}

async function maybeCreateUniverseReferralCommissionForPayment(payment = {}, { strict = false } = {}) {
    try {
        const paymentId = cleanText(payment.id);
        const paymentStatus = normalizePaymentStatus(payment.status);
        const paymentAmount = Math.max(0, toNumber(payment.amount, 0));
        const sourceDivision = cleanLower(payment.sourceDivision || 'unknown');
        const sourceFeature = cleanLower(payment.sourceFeature || 'general');

        if (!paymentId || paymentStatus !== 'paid' || paymentAmount <= 0) return null;
        if (sourceDivision === 'wallet' || sourceFeature.includes('withdrawal')) return null;
        if (sourceDivision === 'universe' && sourceFeature === 'referral_commission') return null;

        // Keep the legacy id for prior rows; new rows use the exact, case-sensitive payment id.
        const legacyId = buildUniverseReferralCommissionId(paymentId);
        const legacy = await getRow('universe_referral_commission', legacyId);
        if (legacy && cleanText(legacy.source_payment_id || rowData(legacy).sourcePaymentId) === paymentId) {
            return mapCommissionRecordFromData(rowData(legacy), legacy.source_document_id);
        }
        const commissionId = 'universe_ref_comm_v2_' + createHash('sha256').update(paymentId).digest('hex');

        const attribution = await resolveUniverseReferralAttributionForPayer(payment);
        if (!attribution?.referrerUid) return null;

        const commissionAmount = roundMoney(paymentAmount * UNIVERSE_REFERRAL_COMMISSION_RATE);
        if (!(UNIVERSE_REFERRAL_COMMISSION_RATE > 0)) return null;

        const now = nowIso();
        const currency = normalizeCurrency(payment.currency || 'USD');

        const commissionPayload = {
            id: commissionId,
            type: 'universe_referral_commission',

            referrerUid: attribution.referrerUid,
            referrerEmail: attribution.referrerEmail,
            referrerName: attribution.referrerName,
            referrerUsername: attribution.referrerUsername,

            referredUid: attribution.referredUid,
            referredEmail: attribution.referredEmail,
            referredName: attribution.referredName,
            referredUsername: attribution.referredUsername,

            referralCode: attribution.referralCode,
            referralLedgerId: attribution.referralLedgerId,

            sourceDivision,
            sourceFeature,
            sourceRecordId: cleanText(payment.sourceRecordId),
            sourcePaymentId: paymentId,

            provider: normalizePaymentProvider(payment.provider),
            providerPaymentId: cleanText(payment.providerPaymentId),

            paymentAmount: roundMoney(paymentAmount),
            grossAmount: roundMoney(paymentAmount),
            commissionRatePercent: roundMoney(UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT),
            commissionRate: UNIVERSE_REFERRAL_COMMISSION_RATE,
            commissionAmount,
            amount: commissionAmount,
            currency,

            status: 'available',
            metadata: {
                paymentLedgerId: paymentId,
                sourceDivision,
                sourceFeature
            },

            earnedAt: toIso(payment.paidAt) || now,
            createdAt: toIso(payment.paidAt) || now,
            updatedAt: now
        };

        const saved = await upsertLedgerRow(
            'universe_referral_commission',
            commissionId,
            commissionPayload,
            { insertOnce: true }
        );

        return mapCommissionRecordFromData(rowData(saved), saved.source_document_id);
    } catch (error) {
        if (strict) throw error;
        console.error('maybe create universe referral commission error:', error);
        return null;
    }
}

const REFERRAL_EXPOSURE_TABLE = 'yhu_stripe_referral_exposure';

async function findStripeReferralSource(intentId) {
    if (typeof intentId !== 'string' || !/^pi_[A-Za-z0-9_]+$/.test(intentId)) throw new Error('Invalid Stripe reference.');
    const { data, error } = await yhuSupabaseAdmin.from(TABLE)
        .select('id,source_document_id,amount,provider_payment_id,data')
        .eq('record_type','payment').eq('provider','stripe').eq('status','paid').eq('currency','USD')
        .or('provider_payment_id.eq.'+intentId+',data->metadata->>stripePaymentIntentId.eq.'+intentId)
        .limit(2);
    if (error || !Array.isArray(data)) throw new Error('Unable to resolve Stripe referral source.');
    if (data.length > 1) throw new Error('Stripe referral source is ambiguous.');
    const row = data[0];
    if (!row) return null;
    if (row.data?.metadata?.stripePaymentIntentId && row.data.metadata.stripePaymentIntentId !== intentId) {
        throw new Error('Conflicting Stripe payment intent.');
    }
    const capturedMinor = Math.round(Number(row.amount)*100);
    if (!Number.isSafeInteger(capturedMinor) || capturedMinor <= 0) throw new Error('Invalid Stripe source amount.');
    return {rowId:row.id,sourcePaymentId:row.source_document_id,capturedMinor};
}

async function reserveStripeReferralRevision() {
    const {data,error} = await yhuSupabaseAdmin.rpc('yhu_reserve_stripe_referral_revision');
    if (error || !Number.isSafeInteger(Number(data)) || Number(data) <= 0) throw new Error('Unable to reserve Stripe snapshot revision.');
    return Number(data);
}

async function writeStripeReferralExposure({paymentRowId,intentId,chargeId,revision,capturedMinor,earnedBasisMinor,availableBasisMinor}) {
    const {data,error} = await yhuSupabaseAdmin.rpc('yhu_write_stripe_referral_exposure',{
        p_payment:paymentRowId,p_intent:intentId,p_charge:chargeId,p_revision:revision,p_captured:capturedMinor,
        p_earned_basis:earnedBasisMinor,p_available_basis:availableBasisMinor
    });
    if (error || typeof data !== 'boolean') throw new Error('Unable to write Stripe referral snapshot.');
    return data;
}

function prorateReferralMinor(gross, basis, net) {
    if (![gross,basis,net].every(Number.isSafeInteger) || gross < 0 || basis <= 0 || net < 0 || net > basis) {
        throw new Error('Invalid Stripe referral snapshot.');
    }
    return Number((2n*BigInt(gross)*BigInt(net)+BigInt(basis))/(2n*BigInt(basis)));
}

async function listEarnedUniverseReferralCommissions(referrerUid) {
    const member = cleanText(referrerUid);
    if (!member) return [];
    const commissionRows = [];
    let after;
    for (;;) {
        let q = yhuSupabaseAdmin.from(TABLE).select('*')
            .eq('record_type','universe_referral_commission').eq('referrer_uid',member)
            .order('id',{ ascending: true }).limit(250);
        if (after !== undefined) q = q.gt('id',after);
        const { data, error } = await q;
        if (error || !Array.isArray(data)) throw new Error('Referral commission ledger unavailable.');
        commissionRows.push(...data);
        if (data.length < 250) break;
        after = data.at(-1).id;
    }
    const eligible = commissionRows.filter(row => ['available','approved','earned','paid','settled'].includes(cleanLower(row.status)) &&
        row.source_payment_id && row.referred_uid && row.referred_uid !== member);
    const ids = [...new Set(eligible.map(row => row.source_payment_id))];
    const payments = new Map();
    for (let i=0;i<ids.length;i+=80) {
        const {data,error} = await yhuSupabaseAdmin.from(TABLE)
            .select('id,source_document_id,payer_uid,status,paid_at_source,currency')
            .eq('record_type','payment').in('source_document_id',ids.slice(i,i+80));
        if (error || !Array.isArray(data)) throw new Error('Referral source payments unavailable.');
        for (const pay of data) payments.set(pay.source_document_id,pay);
    }
    const adjustments = new Map();
    const paymentIds = [...payments.values()].map(p=>p.id).filter(Boolean);
    for (let i=0;i<paymentIds.length;i+=80) {
        const {data,error} = await yhuSupabaseAdmin.from(REFERRAL_EXPOSURE_TABLE)
            .select('payment_row_id,captured_minor,earned_basis_minor,available_basis_minor')
            .in('payment_row_id',paymentIds.slice(i,i+80));
        if (error || !Array.isArray(data)) throw new Error('Referral adjustments unavailable.');
        for (const row of data) adjustments.set(row.payment_row_id,row);
    }
    return eligible.flatMap(row => {
        const pay = payments.get(row.source_payment_id);
        if (!pay || pay.status !== 'paid' || !pay.paid_at_source || pay.payer_uid !== row.referred_uid ||
            normalizeCurrency(pay.currency) !== normalizeCurrency(row.currency)) return [];
        const state = adjustments.get(pay.id);
        if (state && Number(state.earned_basis_minor) === 0) return [];
        const gross = Math.round(toNumber(row.commission_amount,0)*100);
        const earned = state ? prorateReferralMinor(gross,Number(state.captured_minor),Number(state.earned_basis_minor)) : gross;
        const available = state ? prorateReferralMinor(gross,Number(state.captured_minor),Number(state.available_basis_minor)) : gross;
        return [{
            ...mapCommissionRecordFromData(rowData(row),row.source_document_id),
            id: row.source_document_id, referredUid: row.referred_uid, sourcePaymentId: row.source_payment_id,
            commissionAmount: earned/100, amount: earned/100, heldAmount: (earned-available)/100, currency: normalizeCurrency(row.currency),
            earnedAt: pay.paid_at_source, status: row.status
        }];
    });
}

async function recordVerifiedStripeBadgeRenewal({ payment, proof }) {
    const invoiceId = cleanText(proof.invoiceId);
    if (!/^in_[A-Za-z0-9_]+$/.test(invoiceId) ||
        !/^pi_[A-Za-z0-9_]+$/.test(cleanText(proof.paymentIntentId)) ||
        !/^ch_[A-Za-z0-9_]+$/.test(cleanText(proof.chargeId)) ||
        !/^sub_[A-Za-z0-9_]+$/.test(cleanText(proof.subscriptionId)) ||
        !Number.isSafeInteger(proof.amountMinor) || proof.amountMinor <= 0 || proof.currency !== 'USD' ||
        !toIso(proof.paidAt)) throw new Error('Invalid Stripe renewal proof.');
    const parentRow = await getRow('payment',payment.id);
    const parent = parentRow && mapPaymentRecordRow(parentRow);
    if (!parent || parent.payerUid !== payment.payerUid || parent.sourceDivision !== payment.sourceDivision ||
        !['academy','federation'].includes(parent.sourceDivision) || parent.provider !== 'stripe' ||
        parent.sourceFeature !== 'verified_badge' || parent.status !== 'paid' || parent.metadata?.billingPlan !== 'monthly' ||
        parent.currency !== 'USD' || Math.round(parent.amount*100)!==proof.amountMinor) {
        throw new Error('Stripe renewal base payment is no longer matched.');
    }
    const {matchStripeBadgeRenewalSubscription} = require('../services/yhuStripeBadgeRenewal');
    let badge = null;
    if (!parent.metadata?.stripeSubscriptionId && !cleanText(parent.providerPaymentId).startsWith('sub_')) {
        const badges = require('./verifiedBadgeSupabaseRepo');
        const row = await badges.getVerifiedBadgeRecord(parent.payerUid,parent.sourceDivision);
        badge = row ? badges.mapVerifiedBadgeRecord(row) : null;
    }
    if (!matchStripeBadgeRenewalSubscription(parent,proof.subscriptionId,badge)) {
        throw new Error('Stripe renewal subscription binding is no longer matched.');
    }
    const id = 'stripe_badge_renewal_' + invoiceId;
    const previousSource = await findStripeReferralSource(proof.paymentIntentId);
    if (previousSource && previousSource.sourcePaymentId !== id) {
        throw new Error('This Stripe payment intent already belongs to a different sale.');
    }
    const details = mapPaymentDataFromInput({
        id,sourceDivision:parent.sourceDivision,sourceFeature:'verified_badge_renewal',sourceRecordId:invoiceId,
        payerUid:parent.payerUid,payerEmail:parent.payerEmail,payerName:parent.payerName,
        provider:'stripe',providerPaymentId:proof.paymentIntentId,status:'paid',
        providerStatus:'invoice_payment_verified',paymentMethod:'card_bank_wallet',
        amount:proof.amountMinor/100,currency:'USD',paidAt:proof.paidAt,createdAt:proof.paidAt,
        metadata:{stripeInvoiceId:invoiceId,stripeSubscriptionId:proof.subscriptionId,stripeChargeId:proof.chargeId,
            stripePaymentIntentId:proof.paymentIntentId,initialPaymentId:parent.id,billingPlan:'monthly'}
    });
    const row = await upsertLedgerRow('payment',id,details,{insertOnce:true});
    const settled = mapPaymentRecordRow(row);
    const meta = settled.metadata || {};
    if (settled.id!==id || settled.payerUid!==parent.payerUid || settled.sourceDivision!==parent.sourceDivision ||
        settled.sourceFeature!=='verified_badge_renewal' || settled.provider!=='stripe' ||
        settled.providerPaymentId!==proof.paymentIntentId || settled.currency!=='USD' ||
        Math.round(settled.amount*100)!==proof.amountMinor || meta.stripeChargeId!==proof.chargeId ||
        meta.stripeSubscriptionId!==proof.subscriptionId || meta.stripeInvoiceId!==invoiceId || meta.initialPaymentId!==parent.id) {
        throw new Error('Existing Stripe renewal has a different payment binding.');
    }
    if (settled.status==='paid') await maybeCreateUniverseReferralCommissionForPayment(settled,{strict:true});
    return settled;
}

async function recordVerifiedStripeBadgeCheckoutPayment({ payment, proof }) {
    const row = await getRow('payment',payment.id);
    const current = row && mapPaymentRecordRow(row);
    const refs = [proof.sessionId, proof.paymentIntentId, proof.subscriptionId].filter(Boolean);
    const same = current && current.payerUid === payment.payerUid && current.sourceDivision === payment.sourceDivision &&
        current.sourceFeature === 'verified_badge' && current.provider === 'stripe' &&
        refs.includes(current.providerPaymentId) &&
        Math.round(current.amount * 100) === Math.round(payment.amount * 100) && current.currency === payment.currency &&
        (current.metadata?.billingPlan || 'monthly') === (payment.metadata?.billingPlan || 'monthly');
    if (!same || !['checkout_started','pending','pending_payment','paid'].includes(current.status)) {
        throw Object.assign(new Error('The paid checkout is no longer the current payment.'), { statusCode: 409 });
    }

    let settled = current;
    const existingIntent = current.metadata?.stripePaymentIntentId;
    if (existingIntent && proof.paymentIntentId && existingIntent !== proof.paymentIntentId) {
        throw Object.assign(new Error('The Stripe charge is no longer the current payment.'), { statusCode:409 });
    }
    if (current.status !== 'paid' || (proof.paymentIntentId && !existingIntent)) {
        const paidAt = current.status === 'paid' ? toIso(current.paidAt) : toIso(proof.paidAt);
        if (!paidAt) throw new Error('Verified Stripe charge date missing.');
        const next = mapPaymentDataFromInput({
            id: current.id, status:'paid', paidAt, providerStatus:'checkout_verified',
            metadata: { stripeCheckoutSessionId: proof.sessionId, ...(proof.paymentIntentId ? {stripePaymentIntentId:proof.paymentIntentId} : {}),
                ...(proof.subscriptionId ? {stripeSubscriptionId:proof.subscriptionId} : {}) }
        },rowData(row));
        const {data,error} = await yhuSupabaseAdmin.from(TABLE).update({
            status: 'paid', provider_status: next.providerStatus, paid_at_source: paidAt,
            updated_at_source: next.updatedAt, updated_at: next.updatedAt, data: next
        }).eq('id',row.id).eq('status',row.status).eq('updated_at',row.updated_at).select('*').maybeSingle();
        if (error) throw new Error('Failed to post verified Stripe badge payment.');
        if (!data) throw Object.assign(new Error('The payment changed while confirming. Please retry.'),{statusCode:409});
        settled = mapPaymentRecordRow(data);
    }
    await maybeCreateUniverseReferralCommissionForPayment(settled, { strict:true });
    return settled;
}

module.exports = {
    listEarnedUniverseReferralCommissions,
    findStripeReferralSource,
    reserveStripeReferralRevision,
    writeStripeReferralExposure,
    recordVerifiedStripeBadgeCheckoutPayment,
    recordVerifiedStripeBadgeRenewal,
    upsertPaymentRecord,
    getPaymentRecordById,
    updatePaymentRecordStatus,
    listPaymentsForUser,
    listAdminPaymentRecords,
    createPayoutRequest,
    listPayoutsForUser,
    findPayoutSummaryForUser,
    listWalletReservationRows,
    listAdminPayoutRecords,
    getPayoutRecordById,
    updatePayoutRecordStatus,
    maybeCreateUniverseReferralCommissionForPayment,
    mapPaymentRecordDoc,
    mapPayoutRecordDoc
};

const jwt = require('jsonwebtoken');
const {qaPreviewTesterAllowed}=require('../backend/services/yhuBillingQaPreviewPreflight.cjs');
const {
    getByUid: getYhuUserByUid
} = require('../backend/repositories/yhuUsersSupabaseRepo');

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

function cleanText(value = '') {
    if (value === null || value === undefined) return '';
    return String(value).trim();
}

function normalizeStatus(value = '') {
    return cleanText(value).toLowerCase().replace(/\s+/g, '_');
}

function objectValue(value) {
    return (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value)
    )
        ? value
        : {};
}

function getSupabaseAuthUser(row = {}) {
    if (!row || typeof row !== 'object') {
        return {};
    }

    const rawData =
        objectValue(row.raw_data);

    const data =
        objectValue(row.data);

    const publicMeta =
        objectValue(row.public_meta);

    const merged = {
        ...rawData,
        ...data,
        ...publicMeta
    };

    return {
        ...merged,

        accountStatus:
            cleanText(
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
                : 0
    };
}

function isDeletedAccountRecord(user = {}) {
    if (!user || typeof user !== 'object') return false;

    const status = normalizeStatus(user.accountStatus || user.userStatus || user.status || '');
    const deletionStatus = normalizeStatus(user.deletionStatus || user.deleteStatus || '');

    return (
        user.deleted === true ||
        user.isDeleted === true ||
        user.accountDeleted === true ||
        user.isAccountDeleted === true ||
        user.disabled === true ||
        user.isDisabled === true ||
        Boolean(user.deletedAt || user.accountDeletedAt || user.disabledAt) ||
        ['deleted', 'disabled', 'deactivated', 'removed', 'archived'].includes(status) ||
        ['deleted', 'soft_deleted', 'hard_deleted', 'disabled', 'deactivated'].includes(deletionStatus)
    );
}

function buildExpiredAuthCookie() {
    const cookieParts = [
        'yh_auth_token=',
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

function sendDeletedAccountResponse(res) {
    res.setHeader(
        'Set-Cookie',
        buildExpiredAuthCookie()
    );

    return res.status(401).json({
        success: false,
        accountDeleted: true,
        registrationRequired: true,
        message:
            'This account has been deleted. Please register again.'
    });
}

function normalizeAuthSessionVersion(
    value
) {
    const parsed = Number(value);

    return Number.isFinite(parsed)
        ? Math.max(
            0,
            Math.trunc(parsed)
        )
        : 0;
}

function sendInvalidatedSessionResponse(
    res
) {
    res.setHeader(
        'Set-Cookie',
        buildExpiredAuthCookie()
    );

    return res.status(401).json({
        success: false,
        sessionInvalidated: true,
        passwordChanged: true,
        message:
            'Your session ended because the account password was changed. Please log in again.'
    });
}

module.exports = async (req, res, next) => {
    const headerToken = req.header('Authorization');
    const cookies = parseCookies(req);
    const cookieToken = cookies.yh_auth_token || '';

    const rawToken = headerToken
        ? headerToken.replace('Bearer ', '').trim()
        : String(cookieToken || '').trim();

    if (!rawToken) {
        return res.status(401).json({
            success: false,
            message: "Access Denied. No Gate Pass provided."
        });
    }

    try {
        const verified = jwt.verify(rawToken, process.env.JWT_SECRET);
        const uid = cleanText(verified?.id || verified?.uid || verified?.firebaseUid);

        if (!qaPreviewTesterAllowed(uid)) {
            return res.status(401).json({success:false,message:'Dedicated QA session required'});
        }
        if (uid.startsWith('yhus-')) {
            let state;
            try {
                const check = req.app?.locals?.yhuCheckSealedAccountSession;
                if (typeof check !== 'function') throw new Error('Sealed session authority is unavailable');
                state = await check(uid, normalizeAuthSessionVersion(verified?.authSessionVersion));
                if (!['active','deleted','invalid'].includes(state)) throw new Error('Sealed session check failed');
            } catch {
                return res.status(503).json({success:false,retryable:true,code:'yhu_auth_lookup_unavailable'});
            }
            if (state === 'deleted') return sendDeletedAccountResponse(res);
            if (state !== 'active') return sendInvalidatedSessionResponse(res);
        }

        if (uid !== 'local-superdev') {
            let userRow;

            try {
                userRow = await getYhuUserByUid(uid);
            } catch (lookupError) {
                console.error(
                    'YHU authenticated user lookup failed:',
                    lookupError?.message || lookupError
                );

                return res.status(503).json({
                    success: false,
                    retryable: true,
                    code: 'yhu_auth_lookup_unavailable',
                    message: 'Account verification is temporarily unavailable. Please try again.'
                });
            }

            if (!userRow) {
                return res.status(409).json({
                    success: false,
                    code: 'yhu_identity_sync_required',
                    message: 'Your account identity needs synchronization. Please contact support.'
                });
            }

            const user =
                getSupabaseAuthUser(
                    userRow
                );

            if (
                isDeletedAccountRecord(
                    user
                )
            ) {
                return sendDeletedAccountResponse(
                    res
                );
            }

            const tokenAuthSessionVersion =
                normalizeAuthSessionVersion(
                    verified?.authSessionVersion
                );

            const userAuthSessionVersion =
                normalizeAuthSessionVersion(
                    user.authSessionVersion
                );

            if (
                tokenAuthSessionVersion !==
                userAuthSessionVersion
            ) {
                return sendInvalidatedSessionResponse(
                    res
                );
            }
        }

        req.user = {
            ...verified,
            id: uid,
            uid,
            firebaseUid: uid
        };

        return next();
    } catch (error) {
        res.setHeader(
            'Set-Cookie',
            buildExpiredAuthCookie()
        );

        return res.status(401).json({
            success: false,
            message: "Invalid or Expired Gate Pass."
        });
    }
};
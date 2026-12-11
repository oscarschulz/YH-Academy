'use strict';

const canonicalOrigin = 'https://www.younghustlersuniverse.com';
const liveHostname = /^(?:www\.)?younghustlersuniverse\.com$/i;
const knownOriginListEntry = /^https:?\/\/(?:www\.)?younghustlersuniverse\.com\/?$/i;
const loopback = /^(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/i;

function invalidOrigin() {
    return Object.assign(new Error('The public Stripe checkout return URL is not configured correctly.'), { statusCode: 503 });
}

function parseOrigin(value, production) {
    if (!/^https?:\/\/[a-z0-9.-]+(?::[0-9]{1,5})?\/?$/i.test(value)) return null;
    let parsed;
    try { parsed = new URL(value); } catch { return null; }
    if (parsed.protocol !== 'https:' && (production || !loopback.test(parsed.host))) return null;
    if (production && loopback.test(parsed.host)) return null;
    return parsed;
}

function resolveStripeCheckoutOrigin(env, req) {
    const production = env.NODE_ENV === 'production';
    const configured = [env.PUBLIC_BASE_URL, env.APP_BASE_URL, env.BASE_URL]
        .map(value => String(value || '').trim()).find(Boolean);
    if (configured) {
        const values = configured.split(',').map(value => value.trim()).filter(Boolean);
        if (values.length > 1) {
            const containsValidLiveOrigin = values.some(value => {
                const origin = parseOrigin(value, production);
                return origin && liveHostname.test(origin.hostname) && !origin.port;
            });
            if (containsValidLiveOrigin && values.every(value => knownOriginListEntry.test(value))) return canonicalOrigin;
            throw invalidOrigin();
        }
        const origin = parseOrigin(values[0] || '', production);
        if (!origin) throw invalidOrigin();
        return liveHostname.test(origin.hostname) && !origin.port ? canonicalOrigin : origin.origin;
    }

    // Request hostnames must not choose a checkout redirect in production.
    const host = String(req?.headers?.host || '').trim();
    if (!production && loopback.test(host)) {
        const origin = parseOrigin('http://' + host, false);
        if (origin) return origin.origin;
    }
    throw invalidOrigin();
}

function buildStripeCheckoutReturnUrl(origin, requestedPath, params) {
    const path = typeof requestedPath === 'string' ? requestedPath.trim() : '';
    let target = new URL('/dashboard', origin);
    if (path.startsWith('/') && !path.startsWith('//') && !/[\u0000-\u0020\u007f\\]/.test(path)) {
        try {
            const proposed = new URL(path, origin);
            if (proposed.origin === origin) target = proposed;
        } catch { /* Use the dashboard instead of an invalid path. */ }
    }
    for (const [key, value] of Object.entries(params)) target.searchParams.set(key, String(value));
    const url = target.toString();
    // Stripe substitutes this exact literal after checkout.
    return params.session_id === '{CHECKOUT_SESSION_ID}'
        ? url.replace(/([?&]session_id=)%7BCHECKOUT_SESSION_ID%7D(?=&|#|$)/, '$1{CHECKOUT_SESSION_ID}')
        : url;
}

module.exports = { buildStripeCheckoutReturnUrl, resolveStripeCheckoutOrigin };

// mobile-src/js/yh-native-runtime.js
(function () {
    'use strict';

    const YH_PRODUCTION_ORIGIN =
        'https://www.younghustlersuniverse.com';

    const originalFetch =
        typeof window.fetch === 'function'
            ? window.fetch.bind(window)
            : null;

    function getCapacitorPlatform() {
        try {
            const capacitor =
                window.Capacitor;

            if (
                capacitor &&
                typeof capacitor.getPlatform ===
                    'function'
            ) {
                return String(
                    capacitor.getPlatform() ||
                    'web'
                )
                    .trim()
                    .toLowerCase();
            }
        } catch (_) {}

        if (
            String(
                window.location?.protocol ||
                ''
            ).toLowerCase() ===
            'capacitor:'
        ) {
            return 'ios';
        }

        return 'web';
    }

    function isNativeApp() {
        try {
            const capacitor =
                window.Capacitor;

            if (
                capacitor &&
                typeof capacitor.isNativePlatform ===
                    'function'
            ) {
                return (
                    capacitor.isNativePlatform() ===
                    true
                );
            }
        } catch (_) {}

        return (
            getCapacitorPlatform() !==
            'web'
        );
    }

    function isRemoteServerPath(
        pathname = ''
    ) {
        const cleanPath =
            String(
                pathname || ''
            );

        return (
            cleanPath === '/api' ||
            cleanPath.startsWith('/api/') ||
            cleanPath === '/uploads' ||
            cleanPath.startsWith('/uploads/')
        );
    }

    function resolveRemoteUrl(
        value = ''
    ) {
        const raw =
            String(
                value || ''
            ).trim();

        if (
            !raw ||
            !isNativeApp()
        ) {
            return raw;
        }

        /*
         * Already absolute remote URLs,
         * data URLs, blobs, mail links, etc.
         * remain untouched.
         */
        if (
            /^https?:\/\//i.test(raw)
        ) {
            return raw;
        }

        if (
            /^(data|blob|mailto|tel):/i.test(
                raw
            )
        ) {
            return raw;
        }

        /*
         * Root-relative server resources.
         */
        if (
            raw.startsWith('/') &&
            isRemoteServerPath(raw)
        ) {
            return (
                YH_PRODUCTION_ORIGIN +
                raw
            );
        }

        /*
         * Handle URLs that were already resolved by
         * browser code against capacitor://localhost.
         */
        try {
            const parsed =
                new URL(
                    raw,
                    window.location.href
                );

            const protocol =
                String(
                    parsed.protocol || ''
                ).toLowerCase();

            const localNativeProtocol =
                protocol === 'capacitor:' ||
                protocol === 'ionic:';

            if (
                localNativeProtocol &&
                isRemoteServerPath(
                    parsed.pathname
                )
            ) {
                return (
                    YH_PRODUCTION_ORIGIN +
                    parsed.pathname +
                    parsed.search +
                    parsed.hash
                );
            }
        } catch (_) {}

        /*
         * Local app pages/assets remain inside
         * mobile-public:
         *
         * /dashboard
         * /academy
         * /css/*
         * /js/*
         * /images/*
         * /assets/*
         */
        return raw;
    }

    function resolveApiUrl(
        value = ''
    ) {
        const raw =
            String(
                value || ''
            ).trim();

        if (!raw) {
            return YH_PRODUCTION_ORIGIN;
        }

        if (
            /^https?:\/\//i.test(raw)
        ) {
            return raw;
        }

        const path =
            raw.startsWith('/')
                ? raw
                : `/${raw}`;

        return isNativeApp()
            ? (
                YH_PRODUCTION_ORIGIN +
                path
            )
            : path;
    }

    function resolveAssetUrl(
        value = ''
    ) {
        const raw =
            String(
                value || ''
            ).trim();

        if (
            !raw ||
            !isNativeApp()
        ) {
            return raw;
        }

        if (
            /^https?:\/\//i.test(raw) ||
            /^(data|blob):/i.test(raw)
        ) {
            return raw;
        }

        if (
            raw.startsWith(
                '/uploads/'
            )
        ) {
            return (
                YH_PRODUCTION_ORIGIN +
                raw
            );
        }

        return raw;
    }

    function rewriteFetchInput(
        input
    ) {
        if (!isNativeApp()) {
            return input;
        }

        if (
            typeof input === 'string'
        ) {
            return resolveRemoteUrl(
                input
            );
        }

        if (
            typeof URL !==
                'undefined' &&
            input instanceof URL
        ) {
            const rewritten =
                resolveRemoteUrl(
                    input.toString()
                );

            return rewritten ||
                input;
        }

        if (
            typeof Request !==
                'undefined' &&
            input instanceof Request
        ) {
            const rewritten =
                resolveRemoteUrl(
                    input.url
                );

            if (
                !rewritten ||
                rewritten === input.url
            ) {
                return input;
            }

            try {
                return new Request(
                    rewritten,
                    input
                );
            } catch (_) {
                return rewritten;
            }
        }

        return input;
    }

    function getNativeStoredAuthToken() {
        try {
            return String(
                sessionStorage.getItem('yh_token') ||
                localStorage.getItem('yh_token') ||
                sessionStorage.getItem('token') ||
                localStorage.getItem('token') ||
                ''
            ).trim();
        } catch (_) {
            return '';
        }
    }

    function resolveNativeSocketTarget(
        value = ''
    ) {
        const raw =
            String(
                value || ''
            ).trim();

        if (!raw) {
            return YH_PRODUCTION_ORIGIN;
        }

        if (
            /^https?:\/\//i.test(raw) ||
            /^wss?:\/\//i.test(raw)
        ) {
            return raw;
        }

        /*
         * Socket.IO namespace:
         *
         * io('/academy')
         *
         * must connect to the production server,
         * not capacitor://localhost.
         */
        if (raw.startsWith('/')) {
            return (
                YH_PRODUCTION_ORIGIN +
                raw
            );
        }

        return raw;
    }

    function buildNativeSocketOptions(
        options = {}
    ) {
        const source =
            options &&
            typeof options === 'object'
                ? options
                : {};

        const token =
            getNativeStoredAuthToken();

        return {
            ...source,

            withCredentials: true,

            auth: {
                ...(
                    source.auth &&
                    typeof source.auth ===
                        'object'
                        ? source.auth
                        : {}
                ),

                ...(
                    token &&
                    !source.auth?.token
                        ? {
                            token
                        }
                        : {}
                )
            }
        };
    }

    function wrapSocketIoFactory(
        rawIo
    ) {
        if (
            typeof rawIo !==
            'function'
        ) {
            return rawIo;
        }

        function yhNativeIo(
            uriOrOptions,
            maybeOptions
        ) {
            let target =
                uriOrOptions;

            let options =
                maybeOptions;

            /*
             * io({ ...options })
             */
            if (
                uriOrOptions &&
                typeof uriOrOptions ===
                    'object' &&
                typeof uriOrOptions !==
                    'string'
            ) {
                target = '';
                options =
                    uriOrOptions;
            }

            const resolvedTarget =
                resolveNativeSocketTarget(
                    target || ''
                );

            const resolvedOptions =
                buildNativeSocketOptions(
                    options || {}
                );

            return rawIo(
                resolvedTarget,
                resolvedOptions
            );
        }

        /*
         * Preserve Socket.IO exported helpers.
         */
        try {
            Object.keys(rawIo)
                .forEach((key) => {
                    if (
                        key === 'io' ||
                        key === 'connect'
                    ) {
                        return;
                    }

                    try {
                        yhNativeIo[key] =
                            rawIo[key];
                    } catch (_) {}
                });
        } catch (_) {}

        yhNativeIo.io =
            yhNativeIo;

        yhNativeIo.connect =
            yhNativeIo;

        return yhNativeIo;
    }

    function installNativeSocketIoBridge() {
        if (!isNativeApp()) {
            return false;
        }

        /*
         * Native runtime loads before socket.io.js.
         * Capture Socket.IO when its browser bundle
         * assigns window.io, then wrap it.
         */
        try {
            if (
                typeof window.io ===
                'function'
            ) {
                window.io =
                    wrapSocketIoFactory(
                        window.io
                    );

                return true;
            }
        } catch (_) {}

        let capturedIo =
            null;

        let wrappedIo =
            null;

        try {
            Object.defineProperty(
                window,
                'io',
                {
                    configurable: true,
                    enumerable: true,

                    get() {
                        return (
                            wrappedIo ||
                            capturedIo
                        );
                    },

                    set(value) {
                        capturedIo =
                            value;

                        wrappedIo =
                            typeof value ===
                                'function'
                                ? wrapSocketIoFactory(
                                    value
                                )
                                : value;
                    }
                }
            );

            return true;
        } catch (_) {
            return false;
        }
    }

    installNativeSocketIoBridge();

    if (originalFetch) {
        window.fetch =
            function yhNativeFetch(
                input,
                options
            ) {
                return originalFetch(
                    rewriteFetchInput(
                        input
                    ),
                    options
                );
            };
    }

        /* ===================================================== */
    /* NATIVE LIVE MEDIA BRIDGE                              */
    /* ===================================================== */

    function rewriteNativeMediaUrl(
        value = ''
    ) {
        const raw =
            String(
                value || ''
            ).trim();

        if (
            !raw ||
            !isNativeApp()
        ) {
            return raw;
        }

        if (
            /^https?:\/\//i.test(raw) ||
            /^(data|blob):/i.test(raw)
        ) {
            return raw;
        }

        if (
            raw.startsWith(
                '/uploads/'
            )
        ) {
            return (
                YH_PRODUCTION_ORIGIN +
                raw
            );
        }

        return raw;
    }

    function rewriteNativeSrcset(
        value = ''
    ) {
        const raw =
            String(
                value || ''
            ).trim();

        if (
            !raw ||
            !isNativeApp()
        ) {
            return raw;
        }

        return raw
            .split(',')
            .map((candidate) => {
                const clean =
                    String(
                        candidate || ''
                    ).trim();

                if (!clean) {
                    return '';
                }

                const parts =
                    clean.split(/\s+/);

                const url =
                    parts.shift() || '';

                const descriptor =
                    parts.join(' ');

                const rewritten =
                    rewriteNativeMediaUrl(
                        url
                    );

                return [
                    rewritten,
                    descriptor
                ]
                    .filter(Boolean)
                    .join(' ');
            })
            .filter(Boolean)
            .join(', ');
    }

    function rewriteNativeBackgroundStyle(
        element
    ) {
        if (
            !element ||
            !isNativeApp()
        ) {
            return;
        }

        try {
            const backgroundImage =
                String(
                    element.style
                        ?.backgroundImage ||
                    ''
                );

            if (
                !backgroundImage ||
                !backgroundImage.includes(
                    '/uploads/'
                )
            ) {
                return;
            }

            const rewritten =
                backgroundImage.replace(
                    /url\((['"]?)(\/uploads\/[^)'"]+)\1\)/gi,
                    (
                        _match,
                        _quote,
                        assetPath
                    ) => {
                        const resolved =
                            rewriteNativeMediaUrl(
                                assetPath
                            );

                        return `url("${resolved}")`;
                    }
                );

            if (
                rewritten !==
                backgroundImage
            ) {
                element.style
                    .backgroundImage =
                    rewritten;
            }
        } catch (_) {}
    }

    function rewriteNativeMediaElement(
        element
    ) {
        if (
            !element ||
            element.nodeType !== 1 ||
            !isNativeApp()
        ) {
            return;
        }

        const attributes = [
            'src',
            'poster',
            'href'
        ];

        attributes.forEach(
            (attributeName) => {
                try {
                    if (
                        !element.hasAttribute(
                            attributeName
                        )
                    ) {
                        return;
                    }

                    const currentValue =
                        element.getAttribute(
                            attributeName
                        );

                    const rewrittenValue =
                        rewriteNativeMediaUrl(
                            currentValue
                        );

                    if (
                        rewrittenValue &&
                        rewrittenValue !==
                            currentValue
                    ) {
                        element.setAttribute(
                            attributeName,
                            rewrittenValue
                        );
                    }
                } catch (_) {}
            }
        );

        try {
            if (
                element.hasAttribute(
                    'srcset'
                )
            ) {
                const currentSrcset =
                    element.getAttribute(
                        'srcset'
                    );

                const rewrittenSrcset =
                    rewriteNativeSrcset(
                        currentSrcset
                    );

                if (
                    rewrittenSrcset &&
                    rewrittenSrcset !==
                        currentSrcset
                ) {
                    element.setAttribute(
                        'srcset',
                        rewrittenSrcset
                    );
                }
            }
        } catch (_) {}

        rewriteNativeBackgroundStyle(
            element
        );
    }

    function rewriteNativeMediaTree(
        root
    ) {
        if (
            !root ||
            !isNativeApp()
        ) {
            return;
        }

        if (
            root.nodeType === 1
        ) {
            rewriteNativeMediaElement(
                root
            );
        }

        try {
            root
                .querySelectorAll?.(
                    '[src], [srcset], [poster], [href], [style]'
                )
                .forEach(
                    rewriteNativeMediaElement
                );
        } catch (_) {}
    }

    function installNativeMediaBridge() {
        if (
            !isNativeApp()
        ) {
            return false;
        }

        const startObserver =
            () => {
                rewriteNativeMediaTree(
                    document.documentElement
                );

                if (
                    typeof MutationObserver !==
                        'function'
                ) {
                    return;
                }

                const observer =
                    new MutationObserver(
                        (mutations) => {
                            mutations.forEach(
                                (mutation) => {
                                    if (
                                        mutation.type ===
                                            'attributes'
                                    ) {
                                        rewriteNativeMediaElement(
                                            mutation.target
                                        );

                                        return;
                                    }

                                    mutation.addedNodes
                                        ?.forEach(
                                            (
                                                node
                                            ) => {
                                                rewriteNativeMediaTree(
                                                    node
                                                );
                                            }
                                        );
                                }
                            );
                        }
                    );

                observer.observe(
                    document.documentElement,
                    {
                        subtree: true,

                        childList: true,

                        attributes: true,

                        attributeFilter: [
                            'src',
                            'srcset',
                            'poster',
                            'href',
                            'style'
                        ]
                    }
                );

                window.__yhNativeMediaObserver =
                    observer;
            };

        if (
            document.readyState ===
            'loading'
        ) {
            document.addEventListener(
                'DOMContentLoaded',
                startObserver,
                {
                    once: true
                }
            );
        } else {
            startObserver();
        }

        return true;
    }

    installNativeMediaBridge();

    /* ===================================================== */
    /* NATIVE LANDING SCROLL BRIDGE                         */
    /* ===================================================== */

    function installNativeLandingScrollBridge() {
        if (!isNativeApp()) {
            return false;
        }

        const styleId =
            'yh-native-landing-scroll-bridge-v2';

        if (
            !document.getElementById(
                styleId
            )
        ) {
            const style =
                document.createElement(
                    'style'
                );

            style.id = styleId;

            style.textContent = `
body[data-yh-page="apply"] #step-1.yh-landing-step {
    position: fixed !important;
    inset: 0 !important;
    width: 100% !important;
    height: 100dvh !important;
    min-height: 100dvh !important;
    max-height: 100dvh !important;
    overflow-x: hidden !important;
    overflow-y: scroll !important;
    overscroll-behavior-x: none !important;
    overscroll-behavior-y: contain !important;
    touch-action: pan-y !important;
    -webkit-overflow-scrolling: touch;
}

body[data-yh-page="apply"] #step-1.yh-landing-step > .yh-landing-shell {
    width: 100% !important;
    height: auto !important;
    min-height: 100dvh !important;
    max-height: none !important;
    overflow: visible !important;
    touch-action: pan-y !important;
}

body[data-yh-page="apply"] #yh-world-map,
body[data-yh-page="apply"] #yh-world-map canvas {
    touch-action: pan-y !important;
}

body[data-yh-page="apply"] #yh-world-map canvas {
    pointer-events: none !important;
}
`;

            document.head
                ?.appendChild(
                    style
                );
        }

        const lockRootToLandingScroller = () => {
            if (
                document.body?.getAttribute(
                    'data-yh-page'
                ) !== 'apply'
            ) {
                return;
            }

            const landingStep =
                document.getElementById(
                    'step-1'
                );

            if (!landingStep) {
                return;
            }

            try {
                document.documentElement
                    .style
                    .setProperty(
                        'height',
                        '100%',
                        'important'
                    );

                document.documentElement
                    .style
                    .setProperty(
                        'overflow',
                        'hidden',
                        'important'
                    );

                document.body
                    .style
                    .setProperty(
                        'height',
                        '100%',
                        'important'
                    );

                document.body
                    .style
                    .setProperty(
                        'overflow',
                        'hidden',
                        'important'
                    );

                landingStep
                    .style
                    .setProperty(
                        '-webkit-overflow-scrolling',
                        'touch'
                    );

                document.documentElement
                    .setAttribute(
                        'data-yh-native-landing-scroll',
                        'step-1'
                    );
            } catch (_) {}
        };

        if (
            document.readyState ===
            'loading'
        ) {
            document.addEventListener(
                'DOMContentLoaded',
                lockRootToLandingScroller,
                {
                    once: true
                }
            );
        } else {
            lockRootToLandingScroller();
        }

        return true;
    }

    installNativeLandingScrollBridge();

    /* ===================================================== */
    /* NATIVE SPLASH LIFECYCLE BRIDGE                       */
    /* ===================================================== */

    let yhNativeSplashPlugin =
        null;

    let yhNativeSplashHidePromise =
        null;

    function getNativeSplashPlugin() {
        if (!isNativeApp()) {
            return null;
        }

        if (yhNativeSplashPlugin) {
            return yhNativeSplashPlugin;
        }

        try {
            const capacitor =
                window.Capacitor;

            if (!capacitor) {
                return null;
            }

            const existingPlugin =
                capacitor.Plugins
                    ?.SplashScreen;

            if (
                existingPlugin &&
                typeof existingPlugin.hide ===
                    'function'
            ) {
                yhNativeSplashPlugin =
                    existingPlugin;

                return yhNativeSplashPlugin;
            }

            if (
                typeof capacitor.isPluginAvailable ===
                    'function' &&
                capacitor.isPluginAvailable(
                    'SplashScreen'
                ) !== true
            ) {
                return null;
            }

            if (
                typeof capacitor.registerPlugin ===
                    'function'
            ) {
                yhNativeSplashPlugin =
                    capacitor.registerPlugin(
                        'SplashScreen'
                    );

                return yhNativeSplashPlugin;
            }
        } catch (_) {}

        return null;
    }

    async function hideNativeSplashScreen(
        reason = 'ready'
    ) {
        if (!isNativeApp()) {
            return false;
        }

        if (yhNativeSplashHidePromise) {
            return yhNativeSplashHidePromise;
        }

        const splash =
            getNativeSplashPlugin();

        if (
            !splash ||
            typeof splash.hide !==
                'function'
        ) {
            return false;
        }

        try {
            document.documentElement
                .setAttribute(
                    'data-yh-native-splash',
                    'hiding'
                );

            document.documentElement
                .setAttribute(
                    'data-yh-native-splash-reason',
                    String(
                        reason || 'ready'
                    )
                );
        } catch (_) {}

        yhNativeSplashHidePromise =
            Promise.resolve(
                splash.hide()
            )
                .then(() => {
                    try {
                        document.documentElement
                            .setAttribute(
                                'data-yh-native-splash',
                                'hidden'
                            );
                    } catch (_) {}

                    return true;
                })
                .catch(() => {
                    yhNativeSplashHidePromise =
                        null;

                    return false;
                });

        return yhNativeSplashHidePromise;
    }


    /* ===================================================== */
    /* REVENUECAT / APPLE IAP BRIDGE                        */
    /* ===================================================== */

    const YH_REVENUECAT_IOS_API_KEY =
        'appl_VJasMTbfQHoEvoPdOEmHVydkvmT';

    let yhRevenueCatPurchasesPlugin =
        null;

    let yhRevenueCatConfigurePromise =
        null;

    function isRevenueCatIosAvailable() {
        return (
            isNativeApp() &&
            getCapacitorPlatform() === 'ios'
        );
    }

    // Purchase identity comes from the authenticated Universe profile, not a stale or absent storage ID.
    let yhRevenueCatIdentity = null;
    let yhRevenueCatOperation = false;
    let yhRevenueCatOfferingOwner = null;

    function getRevenueCatAuthToken() {
        try {
            return String(sessionStorage.getItem('yh_token') || localStorage.getItem('yh_token') ||
                sessionStorage.getItem('token') || localStorage.getItem('token') || '').trim();
        } catch (_) { return ''; }
    }

    function requireRevenueCatSession(token) {
        if (!token || getRevenueCatAuthToken() !== token) {
            throw new Error('Your YHU session changed. Sign in again and retry');
        }
    }

    function getRevenueCatAppUserId() {
        return yhRevenueCatIdentity?.token === getRevenueCatAuthToken()
            ? yhRevenueCatIdentity.id : '';
    }

    async function resolveRevenueCatIdentity() {
        const token = getRevenueCatAuthToken();
        requireRevenueCatSession(token);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
            const response = await fetch(resolveApiUrl('/api/universe/profile'), {
                method: 'GET', credentials: 'include', cache: 'no-store',
                headers: { Accept: 'application/json', Authorization: 'Bearer ' + token },
                signal: controller.signal
            });
            if (!response.ok) throw new Error('Could not verify your YHU account. Please retry');
            const payload = await response.json();
            const profile = payload?.profile;
            const id = String(profile?.id || profile?.uid || '').trim();
            if (payload?.success !== true || !id || (profile.id && profile.uid && profile.id !== profile.uid)) {
                throw new Error('Could not verify your YHU account. Please retry');
            }
            requireRevenueCatSession(token);
            return { id, token };
        } finally { clearTimeout(timer); }
    }

    function getRevenueCatPurchasesPlugin() {
        if (!isRevenueCatIosAvailable()) {
            return null;
        }

        if (yhRevenueCatPurchasesPlugin) {
            return yhRevenueCatPurchasesPlugin;
        }

        try {
            const capacitor =
                window.Capacitor;

            if (!capacitor) {
                return null;
            }

            const existingPlugin =
                capacitor.Plugins
                    ?.Purchases;

            if (
                existingPlugin &&
                typeof existingPlugin.configure ===
                    'function'
            ) {
                yhRevenueCatPurchasesPlugin =
                    existingPlugin;

                return yhRevenueCatPurchasesPlugin;
            }

            if (
                typeof capacitor.registerPlugin ===
                    'function'
            ) {
                yhRevenueCatPurchasesPlugin =
                    capacitor.registerPlugin(
                        'Purchases'
                    );

                return yhRevenueCatPurchasesPlugin;
            }
        } catch (_) {}

        return null;
    }

    async function ensureRevenueCatConfigured(identity) {
        if (!isRevenueCatIosAvailable()) throw new Error('Apple purchases require the YHU iOS app');
        const purchases = getRevenueCatPurchasesPlugin();
        if (!purchases || typeof purchases.configure !== 'function' ||
            typeof purchases.getAppUserID !== 'function' || typeof purchases.logIn !== 'function') {
            throw new Error('App Store purchase service is unavailable');
        }
        requireRevenueCatSession(identity.token);
        if (!yhRevenueCatConfigurePromise) {
            yhRevenueCatConfigurePromise = (async () => {
                const configured = typeof purchases.isConfigured === 'function'
                    ? (await purchases.isConfigured())?.isConfigured === true : false;
                requireRevenueCatSession(identity.token);
                if (!configured) await purchases.configure({
                    apiKey: YH_REVENUECAT_IOS_API_KEY, appUserID: identity.id
                });
            })().catch(error => { yhRevenueCatConfigurePromise = null; throw error; });
        }
        await yhRevenueCatConfigurePromise;
        requireRevenueCatSession(identity.token);
        let current = await purchases.getAppUserID();
        if (current?.appUserID !== identity.id) {
            requireRevenueCatSession(identity.token);
            await purchases.logIn({ appUserID: identity.id });
            current = await purchases.getAppUserID();
        }
        if (current?.appUserID !== identity.id) throw new Error('Could not link your App Store purchase account');
        requireRevenueCatSession(identity.token);
        yhRevenueCatIdentity = identity;
        return purchases;
    }

    async function withRevenueCatAccount(operation, requestedId = '') {
        if (yhRevenueCatOperation) throw new Error('Another App Store action is in progress');
        yhRevenueCatOperation = true;
        try {
            if (!isRevenueCatIosAvailable()) throw new Error('Apple purchases require the YHU iOS app');
            const identity = await resolveRevenueCatIdentity();
            if (requestedId && requestedId !== identity.id) throw new Error('Your YHU account changed. Please retry');
            const purchases = await ensureRevenueCatConfigured(identity);
            requireRevenueCatSession(identity.token);
            const result = await operation(purchases, identity);
            if (getRevenueCatAuthToken() !== identity.token) {
                throw new Error('Your YHU account changed. Sign in to the original account and restore purchases');
            }
            return result;
        } finally { yhRevenueCatOperation = false; }
    }

    async function getRevenueCatOfferings() {
        return withRevenueCatAccount(async (purchases, identity) => {
            const result = await purchases.getOfferings();
            requireRevenueCatSession(identity.token);
            yhRevenueCatOfferingOwner = identity;
            return result;
        });
    }

    async function purchaseRevenueCatPackage(aPackage) {
        if (!aPackage) throw new Error('App Store purchase package is missing');
        return withRevenueCatAccount((purchases, identity) => {
            if (yhRevenueCatOfferingOwner?.token !== identity.token || yhRevenueCatOfferingOwner?.id !== identity.id) {
                throw new Error('Your YHU account changed. Reopen checkout and retry');
            }
            return purchases.purchasePackage({ aPackage });
        });
    }

    async function restoreRevenueCatPurchases() {
        return withRevenueCatAccount(purchases => purchases.restorePurchases());
    }

    async function getRevenueCatCustomerInfo() {
        return withRevenueCatAccount(purchases => purchases.getCustomerInfo());
    }

    const api = {
        productionOrigin:
            YH_PRODUCTION_ORIGIN,

        getPlatform:
            getCapacitorPlatform,

        isNativeApp,

        resolveRemoteUrl,

        resolveApiUrl,

        resolveAssetUrl,

        rewriteNativeMediaUrl,

        rewriteNativeSrcset,

        rewriteNativeMediaTree,

        revenueCat: {
            isAvailable:
                isRevenueCatIosAvailable,

            getAppUserId:
                getRevenueCatAppUserId,

            configure:
                appUserId => withRevenueCatAccount(purchases => purchases, appUserId),

            getOfferings:
                getRevenueCatOfferings,

            purchasePackage:
                purchaseRevenueCatPackage,

            restorePurchases:
                restoreRevenueCatPurchases,

            getCustomerInfo:
                getRevenueCatCustomerInfo
        },

        hideNativeSplashScreen
    };

    window.YHNativeRuntime =
        api;

    try {
        document
            .documentElement
            .setAttribute(
                'data-yh-native-runtime',
                isNativeApp()
                    ? 'native'
                    : 'web'
            );

        document
            .documentElement
            .setAttribute(
                'data-yh-native-platform',
                getCapacitorPlatform()
            );
    } catch (_) {}
})();
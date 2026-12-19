(function installYHDivisionTutorialsV1() {
    'use strict';

    if (window.__yhDivisionTutorialsV1Installed) return;
    window.__yhDivisionTutorialsV1Installed = true;

    const API_URL = '/api/universe/tutorials';
    /* YHU_FEDERATION_TUTORIAL_LOCAL_GUARD_V1 */
    function isLocalFederationTutorialPreview() {
        const host = window.location.hostname;
        const path = window.location.pathname;
        return (
            ['localhost', '127.0.0.1', '[::1]'].includes(host) &&
            (
                path === '/federation' ||
                path.startsWith('/federation/')
            )
        );
    }
    const LOCAL_KEY_PREFIX = 'yh_division_tutorials_v1';
    const PARENT_MESSAGE_TYPE = 'yh:division-tutorial-entry-v1';
    const LIFETIME_TUTORIALS = new Set(['plazas', 'federation']);

    const DIVISION_CONFIG = Object.freeze({
        academy: {
            version: 1,
            label: 'The Academy',
            shortLabel: 'Academy',
            defaultWorkspace: 'academy-roadmap',
            slides: [
                {
                    eyebrow: 'Build Your Direction',
                    title: 'Start with your Roadmap',
                    copy: 'Your Roadmap turns goals into a clear execution path. Use it to define your focus, understand your next move, and keep your Academy activity aligned.',
                    image: '/assets/academy/icons/academy-icon-roadmap.png',
                    features: ['Roadmap', 'AI guidance', 'Check-ins'],
                    steps: ["Open Roadmap and review your current access status.","If prompted, choose Apply for Roadmap Access and complete the intake.","Once your roadmap is available, follow its plan and review your check-ins."]
                },
                {
                    eyebrow: 'Execute and Progress',
                    title: 'Complete Missions that move you forward',
                    copy: 'Missions convert your plan into action. Complete assigned work, track progress, build proof, and improve the signals that unlock wider opportunities.',
                    image: '/assets/academy/icons/academy-icon-missions.png',
                    features: ['Missions', 'Progress', 'Rewards'],
                    steps: ["Open Missions and compare the three available mission playbooks.","Select Open Mission to read the specific requirements and tracking instructions.","Follow the mission-specific guide before starting or tracking any work."]
                },
                {
                    eyebrow: 'Find Your Community',
                    title: 'Join the right conversations',
                    copy: 'Use the Community Feed and Niches to find relevant people, share useful updates, and build a circle around the work and interests that matter to you.',
                    image: '/assets/academy/icons/academy-icon-community-feed-news.png',
                    features: ['Community Feed', 'Niches', 'Member profiles'],
                    steps: ["Open Community Feed and choose Circle, Global, or Niches.","Browse updates or search for an Academy member or post.","Use the available community actions to connect, share, or participate."]
                },
                {
                    eyebrow: 'Connect and Participate',
                    title: 'Message members and enter live rooms',
                    copy: 'Continue relationships through direct messages and groups, then join Live Voice sessions when you want real-time collaboration, learning, or execution.',
                    image: '/assets/academy/icons/academy-icon-messages.png',
                    features: ['Messages', 'Groups', 'Live Voice'],
                    steps: ["Open Messages to find an existing conversation or connection.","Choose the relevant chat, write your message, and send it.","For real-time discussion, open Live Voice Lounge from Academy navigation."]
                },
                /* YHU_ACADEMY_TUTORIAL_PHASE2_ENGLISH */
                {
                    eyebrow: "Real-Time Audio",
                    title: "What is Live Voice Lounge?",
                    copy: "Live Voice Lounge lets Academy members join audio conversations or host their own room when live collaboration is useful.",
                    image: "/assets/academy/icons/academy-icon-live-voice-lounge.png",
                    features: ["Voice Lounge","Join a room","Start Lounge"],
                    steps: ["Open Live Voice Lounge.","Choose an available room to join, or use Start Lounge to create one.","Participate in the discussion and leave the room when finished."]
                },
                {
                    eyebrow: "Face-to-Face Collaboration",
                    title: "What is Live Video?",
                    copy: "Live Video lets Academy members participate in video rooms and start a video call when that feature is available to them.",
                    image: "/assets/academy/icons/academy-icon-live-voice-lounge.png",
                    features: ["Video rooms","Join Room","Start Video Call"],
                    steps: ["Open Live Video when it is available in your Academy workspace.","Choose Join Room for an active session or Start Video Call to create one.","Follow the room controls and leave or end your session when finished."]
                },
                {
                    eyebrow: "Updates from HQ",
                    title: "What are Announcements?",
                    copy: "Announcements is the place to read Academy notices and updates from HQ. An empty state means no new announcements are currently shown.",
                    image: "/assets/academy/icons/academy-icon-community-feed-news.png",
                    features: ["HQ updates","Read notices","Check again"],
                    steps: ["Open Announcements when available.","Read the messages or notices displayed in the list.","Return later for new updates; no response is required unless a notice says so."]
                },
                {
                    eyebrow: "Help with Execution",
                    title: "What is AI Coach?",
                    copy: "AI Coach is an optional Academy assistant for asking questions about execution. Access may depend on an active Academy or YHA subscription.",
                    image: "/assets/academy/icons/academy-icon-roadmap.png",
                    features: ["Ask AI Coach","Execution questions","Subscription access"],
                    steps: ["Where available, select Ask AI Coach.","Ask a clear question about your roadmap, mission, or next step.","Use the official mission instructions for required tracking and proof."]
                }
            ]
        },
        plazas: {
            version: 1,
            label: 'The Plazas',
            shortLabel: 'Plazas',
            defaultWorkspace: 'plazas-explorer',
            slides: [
                {
                    eyebrow: 'Explore the Movement Layer',
                    title: 'See what is happening across Plazas',
                    copy: 'Explorer and Feed surface active regions, member signals, projects, wins, and marketplace movement so you can quickly find where you fit.',
                    image: '/assets/academy/plaza%20icons/plaza%20atlas.png',
                    features: ['Explorer', 'Feed', 'World signals']
                },
                {
                    eyebrow: 'Discover Opportunities',
                    title: 'Turn demand into a clear next move',
                    copy: 'Use Opportunity Quests and the Directory to find work, services, collaborators, trusted operators, and structured paths for hiring or getting hired.',
                    image: '/assets/academy/plaza%20icons/opportunities.png',
                    features: ['Opportunities', 'Directory', 'Marketplace']
                },
                {
                    eyebrow: 'Build Real Connections',
                    title: 'Keep every conversation tied to context',
                    copy: 'Inbox, Conversations, Meetups, and Requests keep introductions and collaboration organized around the opportunity, region, or objective that started them.',
                    image: '/assets/academy/plaza%20icons/conversations.png',
                    features: ['Inbox', 'Conversations', 'Meetups']
                },
                {
                    eyebrow: 'Expand Your Reach',
                    title: 'Use Regions, Atlas, Patron, and Bridge',
                    copy: 'Move beyond one transaction by building regional visibility, supporting local coordination, applying for Patron leadership, and creating cross-division bridge paths.',
                    image: '/assets/academy/plaza%20icons/bridge.png',
                    features: ['Regions', 'Patron', 'Bridge']
                }
            ]
        },
        wallet: {
            version: 2,
            label: 'Universal Wallet',
            shortLabel: 'Wallet',
            defaultWorkspace: 'wallet',
            slides: [
                {
                    eyebrow: 'Wallet Flow 01',
                    title: 'Payments come in',
                    copy: 'Stripe, PayPal, OxaPay, or manual admin confirmation can create payment records.',
                    image: '/assets/dashboard/wallet.png',
                    features: [
                        'Stripe / PayPal',
                        'OxaPay',
                        'Manual confirmation'
                    ]
                },
                {
                    eyebrow: 'Wallet Flow 02',
                    title: 'Earnings become approved',
                    copy: 'Approved wallet earnings, including mission payouts and deal earnings, appear in your regular Wallet balance.',
                    image: '/assets/dashboard/wallet.png',
                    features: [
                        'Regular wallet balance',
                        'Mission payouts',
                        'Deal earnings'
                    ]
                },
                {
                    eyebrow: 'Wallet Flow 03',
                    title: 'Request a withdrawal',
                    copy: 'Submit payout details. Admin reviews, processes, and updates the payout status.',
                    image: '/assets/dashboard/wallet.png',
                    features: [
                        'Payout details',
                        'Admin review',
                        'Status tracking'
                    ]
                },
                {
                    eyebrow: 'Wallet Flow 04',
                    title: 'Track your Referral Money',
                    copy: 'Earn 28.12% on eligible referral purchases. Referral earnings are separate from your regular Wallet balance.',
                    image: '/assets/dashboard/wallet.png',
                    features: ['Paying Referrals', 'Total Earned', 'Available to Withdraw'],
                    steps: [
                        'Open the Referral Money tab in Universal Wallet.',
                        'Check paying referrals, total earnings, and the amount available to withdraw.',
                        'Request a referral withdrawal from this tab and check its history. Requests are reviewed before funds are sent.'
                    ]
                }
            ]
        },

        federation: {
            version: 1,
            label: 'The Federation',
            shortLabel: 'Federation',
            defaultWorkspace: 'federation-command',
            slides: [
                {
                    eyebrow: 'Strategic Position',
                    title: 'Read your Federation command layer',
                    copy: 'Command shows your access, readiness, influence, and current strategic position so you can choose the right lane before making a request.',
                    image: '/images/federation%20icon.png?v=20260626-footer-icons-clean-v3',
                    features: ['Command', 'Readiness', 'Influence']
                },
                {
                    eyebrow: 'Trusted Introductions',
                    title: 'Use Connect with a specific objective',
                    copy: 'Connect is for controlled, high-value introductions. State what you need, why the connection matters, and what responsible next step should follow.',
                    image: '/images/federation%20icon.png?v=20260626-footer-icons-clean-v3',
                    features: ['Connect', 'Verified introductions', 'Requests']
                },
                {
                    eyebrow: 'Protected Collaboration',
                    title: 'Enter Deal Rooms with clear intent',
                    copy: 'Deal Rooms organize serious collaborations, partnerships, and commercial discussions while preserving context, trust, and admin supervision where required.',
                    image: '/images/federation%20icon.png?v=20260626-footer-icons-clean-v3',
                    features: ['Deal Rooms', 'Partnerships', 'Confidentiality']
                },
                {
                    eyebrow: 'Operate Strategically',
                    title: 'Build long-term relationship capital',
                    copy: 'Use the Directory, Referrals, My Requests, and My Access to maintain trusted relationships, track outcomes, and contribute value to the network over time.',
                    image: '/images/federation%20icon.png?v=20260626-footer-icons-clean-v3',
                    features: ['Directory', 'Referrals', 'My Access']
                }
            ]
        }
    });

    let tutorialStatePromise = null;
    let tutorialStateCache = null;
    let tutorialCloseEpoch = 0; // YHU_TUTORIAL_PREVIEW_COMPLETION_V2
    let activeDivision = '';
    let activeSlideIndex = 0;
    let tutorialCloseGeneration = 0;
    let tutorialReturnFocus = null;
    let entryTimer = null;
    let academyOpenEpoch = 0;
    const academyDismissedScopes = new Set();
    let standaloneRetryCount = 0;
    let touchStartX = 0;
    let touchStartY = 0;

    function normalizeDivision(value = '') {
        const clean = String(value || '').trim().toLowerCase();
        if (clean === 'plaza' || clean === 'plazas') return 'plazas';

        if (
            clean === 'academy' ||
            clean === 'federation' ||
            clean === 'wallet'
        ) {
            return clean;
        }

        return '';
    }

    function getStoredToken() {
        try {
            return String(
                sessionStorage.getItem('yh_token') ||
                localStorage.getItem('yh_token') ||
                sessionStorage.getItem('token') ||
                localStorage.getItem('token') ||
                ''
            ).trim();
        } catch {
            return '';
        }
    }

    function decodeJwtPayload(token = '') {
        const parts = String(token || '').split('.');
        if (parts.length < 2) return {};

        try {
            const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
            const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
            return JSON.parse(decodeURIComponent(
                Array.from(atob(padded))
                    .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
                    .join('')
            ));
        } catch {
            return {};
        }
    }

    function getAccountScope() {
        const payload = decodeJwtPayload(getStoredToken());
        const candidates = [
            payload.uid,
            payload.firebaseUid,
            payload.user_id,
            payload.id,
            payload.sub,
            payload.email,
            localStorage.getItem('yh_user_email'),
            sessionStorage.getItem('yh_user_email'),
            localStorage.getItem('yh_user_username'),
            sessionStorage.getItem('yh_user_username')
        ];

        const resolved = candidates
            .map((value) => String(value || '').trim().toLowerCase())
            .find(Boolean) || 'current-user';

        return resolved.replace(/[^a-z0-9@._-]+/g, '_').slice(0, 160);
    }

    function getLocalKey() {
        return `${LOCAL_KEY_PREFIX}:${getAccountScope()}`;
    }

    function buildEmptyState() {
        return {
            academy: {
                completedVersion: 0,
                completedAt: '',
                completionMethod: '',
                approvalToken: ''
            },

            plazas: {
                completedVersion: 0,
                completedAt: '',
                completionMethod: '',
                approvalToken: ''
            },

            federation: {
                completedVersion: 0,
                completedAt: '',
                completionMethod: '',
                approvalToken: ''
            },

            wallet: {
                completedVersion: 0,
                completedAt: '',
                completionMethod: '',
                approvalToken: ''
            }
        };
    }

    function normalizeStateEntry(
        value = {}
    ) {
        const source =
            value &&
            typeof value === 'object'
                ? value
                : {};

        return {
            completedVersion:
                Math.max(
                    0,
                    Number.parseInt(
                        source
                            .completedVersion ||
                        source.version ||
                        0,
                        10
                    ) || 0
                ),

            completedAt:
                String(
                    source.completedAt || ''
                ).trim(),

            completionMethod:
                String(
                    source
                        .completionMethod ||
                    source.method ||
                    ''
                )
                    .trim()
                    .toLowerCase(),

            approvalToken:
                String(
                    source.approvalToken ||
                    source.approvalCycle ||
                    ''
                ).trim()
        };
    }

    function normalizeState(value = {}) {
        const source = value && typeof value === 'object' ? value : {};
        const empty = buildEmptyState();

        Object.keys(DIVISION_CONFIG).forEach((division) => {
            empty[division] = normalizeStateEntry(source[division]);
        });

        return empty;
    }

    function readLocalRecord() {
        try {
            const parsed = JSON.parse(localStorage.getItem(getLocalKey()) || '{}');
            return {
                state: normalizeState(parsed?.state || parsed?.tutorials || parsed || {}),
                pending: parsed?.pending && typeof parsed.pending === 'object' ? parsed.pending : {}
            };
        } catch {
            return { state: buildEmptyState(), pending: {} };
        }
    }

    function writeLocalRecord(state, pending = null) {
        const current = readLocalRecord();
        const nextPending = pending && typeof pending === 'object' ? pending : current.pending;

        try {
            localStorage.setItem(getLocalKey(), JSON.stringify({
                state: normalizeState(state),
                pending: nextPending,
                updatedAt: new Date().toISOString()
            }));
        } catch { /* Optional browser storage unavailable; continue without persistence. */ }
    }

    async function tutorialFetch(url, options = {}) {
        /* YHU_DEV_TUTORIAL_LOCAL_COMPLETION_V1 */
        if (isLocalFederationTutorialPreview()) {
            const target = String(url || '');
            const method = String(
                options.method || 'GET'
            ).toUpperCase();

            if (target === API_URL && method === 'GET') {
                return {
                    success: true,
                    tutorials: readLocalRecord().state
                };
            }

            if (
                method === 'PATCH' &&
                target.startsWith(API_URL + '/')
            ) {
                const division = normalizeDivision(
                    target.slice(API_URL.length + 1)
                );

                if (DIVISION_CONFIG[division]) {
                    return {
                        success: true,
                        tutorials: readLocalRecord().state
                    };
                }
            }
        }

        const token = getStoredToken();
        const headers = {
            Accept: 'application/json',
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(options.headers || {})
        };

        const response = await fetch(url, {
            credentials: 'include',
            ...options,
            headers
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok || data?.success === false) {
            const error = new Error(data?.message || `Tutorial request failed (${response.status}).`);
            error.status = response.status;
            throw error;
        }

        return data;
    }

    async function loadTutorialState(force = false) {
        if (isLocalFederationTutorialPreview()) {
            tutorialStateCache = normalizeState(
                readLocalRecord().state
            );
            return tutorialStateCache;
        }
        if (tutorialStatePromise) return tutorialStatePromise;
        if (tutorialStateCache && !force) return tutorialStateCache;

        tutorialStatePromise =
            tutorialFetch(
                API_URL,
                {
                    method: 'GET'
                }
            )
                .then((result) => {
                    /*
                     * The authenticated server state is
                     * canonical. This intentionally replaces
                     * stale local completions created before
                     * approval validation existed.
                     */
                    const latestRecord = readLocalRecord();
                    const serverState = normalizeState(
                        result?.tutorials ||
                        result?.state ||
                        {}
                    );

                    /*
                     * Server completion remains canonical.
                     * Preserve only a still-pending local
                     * Skip/Finish while its PATCH retries.
                     */
                    Object.entries(
                        latestRecord.pending || {}
                    ).forEach(([division, pending]) => {
                        const config = DIVISION_CONFIG[division];

                        if (!config) return;

                        const method = String(
                            pending?.completionMethod || ''
                        ).trim().toLowerCase();

                        const version = Number(
                            pending?.completedVersion || 0
                        );

                        const localEntry = normalizeStateEntry(
                            latestRecord.state?.[division]
                        );

                        if (
                            ['skip', 'finish'].includes(method) &&
                            version >= config.version &&
                            localEntry.completedVersion >= config.version
                        ) {
                            serverState[division] =
                                localEntry;
                        }
                    });

                    tutorialStateCache = serverState;

                    writeLocalRecord(
                        tutorialStateCache,
                        latestRecord.pending
                    );

                    return tutorialStateCache;
                })
            .finally(() => {
                tutorialStatePromise = null;
            });

        return tutorialStatePromise;
    }

    function isDivisionCompleted(division = '', state = tutorialStateCache) {
        const cleanDivision = normalizeDivision(division);
        const config = DIVISION_CONFIG[cleanDivision];
        if (!config) return true;

        const normalized = normalizeState(state || {});
        return normalized[cleanDivision].completedVersion >= (LIFETIME_TUTORIALS.has(cleanDivision) ? 1 : config.version);
    }

    function markDivisionCompletedLocally(division = '', method = 'finish') {
        const cleanDivision = normalizeDivision(division);
        const config = DIVISION_CONFIG[cleanDivision];
        if (!config) return;

        const record = readLocalRecord();
        const nextState = normalizeState(tutorialStateCache || record.state);
        const completedAt = new Date().toISOString();

        nextState[cleanDivision] = {
            completedVersion: config.version,
            completedAt,
            completionMethod: method
        };

        const nextPending = {
            ...record.pending,
            [cleanDivision]: {
                completedVersion: config.version,
                completionMethod: method,
                completedAt
            }
        };

        tutorialStateCache = nextState;
        writeLocalRecord(nextState, nextPending);
    }

    async function persistDivisionCompletion(
        division = '',
        method = 'finish'
    ) {
        if (isLocalFederationTutorialPreview()) {
            const current = readLocalRecord();
            const next = normalizeState(current.state);
            const pending = { ...current.pending };

            delete pending[normalizeDivision(division)];

            tutorialStateCache = next;
            writeLocalRecord(next, pending);

            return {
                success: true,
                tutorials: next
            };
        }
        const cleanDivision =
            normalizeDivision(
                division
            );

        const config =
            DIVISION_CONFIG[
                cleanDivision
            ];

        if (!config) {
            return null;
        }

        try {
            const result =
                await tutorialFetch(
                    `${API_URL}/${encodeURIComponent(cleanDivision)}`,
                    {
                        method: 'PATCH',

                        body:
                            JSON.stringify({
                                completedVersion:
                                    config.version,

                                completionMethod:
                                    method
                            })
                    }
                );

            const record =
                readLocalRecord();

            const nextPending = {
                ...record.pending
            };

            delete nextPending[
                cleanDivision
            ];

            const returned = normalizeState(result?.tutorials || result?.state || {});
            tutorialStateCache = LIFETIME_TUTORIALS.has(cleanDivision)
                ? { ...normalizeState(tutorialStateCache || record.state), [cleanDivision]: returned[cleanDivision] }
                : returned;

            writeLocalRecord(
                tutorialStateCache,
                nextPending
            );

            return result;
        } catch (error) {
            /*
             * When approval is missing or revoked,
             * remove the optimistic local completion.
             */
            if (
                Number(
                    error?.status || 0
                ) === 403
            ) {
                const record =
                    readLocalRecord();

                const nextState =
                    normalizeState(
                        record.state
                    );

                const nextPending = {
                    ...record.pending
                };

                nextState[
                    cleanDivision
                ] =
                    normalizeStateEntry(
                        {}
                    );

                delete nextPending[
                    cleanDivision
                ];

                tutorialStateCache =
                    nextState;

                writeLocalRecord(
                    nextState,
                    nextPending
                );
            }

            throw error;
        }
    }

function retryPendingCompletions() {
    if (isLocalFederationTutorialPreview()) {
        return true;
    }
    const record =
        readLocalRecord();

    Object.entries(
        record.pending || {}
    ).forEach(
        ([division, pending]) => {
            const cleanDivision =
                normalizeDivision(
                    division
                );

            if (
                !cleanDivision ||
                !pending
            ) {
                return;
            }

            persistDivisionCompletion(
                cleanDivision,
                String(
                    pending
                        .completionMethod ||
                    'finish'
                )
            ).catch(() => {});
        }
    );

    return true;
}

    function ensureOverlay() {
        let overlay = document.getElementById('yh-division-tutorial-overlay');
        if (overlay) return overlay;

        overlay = document.createElement('div');
        overlay.id = 'yh-division-tutorial-overlay';
        overlay.className = 'yh-division-tutorial-overlay';
        overlay.hidden = true;
        overlay.setAttribute('aria-hidden', 'true');
        overlay.setAttribute('inert', '');

        overlay.innerHTML = `
            <div class="yh-division-tutorial-backdrop" aria-hidden="true"></div>
            <section class="yh-division-tutorial-card" role="dialog" aria-modal="true" aria-labelledby="yh-division-tutorial-title">
                <button type="button" class="yh-division-tutorial-skip" id="yh-division-tutorial-skip">Skip tutorial</button>

                <div class="yh-division-tutorial-layout">
                    <div class="yh-division-tutorial-visual" id="yh-division-tutorial-visual">
                        <div class="yh-division-tutorial-orbit" aria-hidden="true"></div>
                        <div class="yh-division-tutorial-image-shell">
                            <img id="yh-division-tutorial-image" src="" alt="" decoding="async">
                        </div>
                        <div class="yh-division-tutorial-feature-preview" id="yh-division-tutorial-feature-preview"></div>
                    </div>

                    <div class="yh-division-tutorial-content">
                        <div class="yh-division-tutorial-meta">
                            <span id="yh-division-tutorial-division">Division</span>
                            <span id="yh-division-tutorial-count">1 of 4</span>
                        </div>

                        <div class="yh-division-tutorial-eyebrow" id="yh-division-tutorial-eyebrow"></div>
                        <h2 id="yh-division-tutorial-title"></h2>
                        <p id="yh-division-tutorial-copy"></p>

                        <div class="yh-division-tutorial-features" id="yh-division-tutorial-features"></div>
                        <ol class="yh-division-tutorial-steps" id="yh-division-tutorial-steps" hidden></ol>
                        <div class="yh-division-tutorial-dots" id="yh-division-tutorial-dots" aria-label="Tutorial progress"></div>

                        <div class="yh-division-tutorial-actions">
                            <button type="button" class="yh-division-tutorial-back" id="yh-division-tutorial-back">Back</button>
                            <button type="button" class="yh-division-tutorial-next" id="yh-division-tutorial-next">Next</button>
                        </div>
                    </div>
                </div>
            </section>
        `;

        document.body.appendChild(overlay);
        bindOverlayEvents(overlay);
        return overlay;
    }

    function escapeHtml(value = '') {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function renderActiveSlide() {
        const config = DIVISION_CONFIG[activeDivision];
        if (!config) return;

        const slides = config.slides;
        const safeIndex = Math.max(0, Math.min(slides.length - 1, activeSlideIndex));
        const slide = slides[safeIndex];
        activeSlideIndex = safeIndex;

        const overlay = ensureOverlay();
        overlay.setAttribute('data-yh-division', activeDivision);

        const divisionEl = document.getElementById('yh-division-tutorial-division');
        const countEl = document.getElementById('yh-division-tutorial-count');
        const eyebrowEl = document.getElementById('yh-division-tutorial-eyebrow');
        const titleEl = document.getElementById('yh-division-tutorial-title');
        const copyEl = document.getElementById('yh-division-tutorial-copy');
        const imageEl = document.getElementById('yh-division-tutorial-image');
        const previewEl = document.getElementById('yh-division-tutorial-feature-preview');
        const featuresEl = document.getElementById('yh-division-tutorial-features');
        const stepsEl = document.getElementById('yh-division-tutorial-steps');
        const dotsEl = document.getElementById('yh-division-tutorial-dots');
        const backButton = document.getElementById('yh-division-tutorial-back');
        const nextButton = document.getElementById('yh-division-tutorial-next');

        if (divisionEl) divisionEl.textContent = config.label;
        if (countEl) countEl.textContent = `${safeIndex + 1} of ${slides.length}`;
        if (eyebrowEl) eyebrowEl.textContent = slide.eyebrow;
        if (titleEl) titleEl.textContent = slide.title;
        if (copyEl) copyEl.textContent = slide.copy;

        if (imageEl) {
            imageEl.src = slide.image;
            imageEl.alt = `${config.shortLabel}: ${slide.title}`;
        }

        if (previewEl) {
            previewEl.innerHTML = slide.features
                .map((feature, index) => `<span><b>${String(index + 1).padStart(2, '0')}</b>${escapeHtml(feature)}</span>`)
                .join('');
        }

        if (featuresEl) {
            featuresEl.innerHTML = slide.features
                .map((feature) => `<span>${escapeHtml(feature)}</span>`)
                .join('');
        }

        if (stepsEl) {
            const steps = Array.isArray(slide.steps) ? slide.steps : [];
            stepsEl.hidden = steps.length === 0;
            stepsEl.innerHTML = steps.map(step => `<li>${escapeHtml(step)}</li>`).join('');
        }

        if (dotsEl) {
            dotsEl.innerHTML = slides.map((_, index) => `
                <button
                    type="button"
                    class="${index === safeIndex ? 'is-active' : ''}"
                    data-yh-tutorial-slide="${index}"
                    aria-label="Go to slide ${index + 1}"
                    aria-current="${index === safeIndex ? 'step' : 'false'}"
                ></button>
            `).join('');
        }

        if (backButton) {
            backButton.disabled = safeIndex === 0;
            backButton.setAttribute('aria-disabled', safeIndex === 0 ? 'true' : 'false');
        }

        if (nextButton) {
            nextButton.textContent = safeIndex === slides.length - 1 ? 'Finish' : 'Next';
        }
    }

        function getTutorialFocusableElements() {
        const overlay = document.getElementById(
            'yh-division-tutorial-overlay'
        );

        if (
            !overlay ||
            overlay.hidden ||
            overlay.getAttribute('aria-hidden') === 'true'
        ) {
            return [];
        }

        return Array.from(
            overlay.querySelectorAll(
                'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
        ).filter((element) => (
            element instanceof HTMLElement &&
            !element.hidden &&
            element.getAttribute('aria-hidden') !== 'true'
        ));
    }


    function isEmbeddedChildPage() {
        try {
            return window.parent && window.parent !== window;
        } catch {
            return false;
        }
    }

    function isDashboardPage() {
        return document.body?.getAttribute('data-yh-page') === 'dashboard' ||
            document.body?.getAttribute('data-yh-view') === 'hub' ||
            String(window.location.pathname || '').replace(/\/+$/, '') === '/dashboard';
    }

    function getCurrentDivision() {
        if (isDashboardPage()) {
            return normalizeDivision(document.body?.getAttribute('data-yh-unified-division') || '');
        }

        return normalizeDivision(
            document.body?.getAttribute('data-yh-page') ||
            document.body?.getAttribute('data-yh-view') ||
            ''
        );
    }

    function getCurrentWorkspace() {
        return String(document.body?.getAttribute('data-yh-unified-workspace') || '').trim().toLowerCase();
    }

function currentWorkspaceBelongsToDivision(
    division = ''
) {
    const cleanDivision =
        normalizeDivision(
            division
        );

    const workspace =
        getCurrentWorkspace();

    if (!isDashboardPage()) {
        return true;
    }

    if (!workspace) {
        return false;
    }

    /*
     * The parent Division Overview is now the primary
     * tutorial entry point after approval.
     *
     * Child workspaces remain valid only as a fallback
     * for an unfinished tutorial.
     */
    if (workspace === cleanDivision) {
        return true;
    }

    return workspace.startsWith(
        `${cleanDivision}-`
    );
}

    function isStandalonePageReady(division = '') {
        if (isDashboardPage()) return true;

        if (division === 'academy') {
            return !document.body?.classList.contains('academy-startup-booting') &&
                !document.body?.classList.contains('academy-standalone-shell-pending');
        }

        if (division === 'plazas') {
            if (document.body?.classList.contains('yh-plaza-access-booting')) return false;

            const gate = document.getElementById('plazaAccessGate');
            if (gate && !gate.hidden) return false;
        }

        return true;
    }

        function normalizeDivisionAccessStatus(
        value = ''
    ) {
        return String(value || '')
            .trim()
            .toLowerCase()
            .replace(/[_-]+/g, ' ')
            .replace(/\s+/g, ' ');
    }

    function getDivisionAccessEndpoint(
        division = ''
    ) {
        const cleanDivision =
            normalizeDivision(division);

        if (cleanDivision === 'academy') {
            return '/api/academy/membership-status';
        }

        if (cleanDivision === 'plazas') {
            return '/api/plaza/application-status';
        }

        if (cleanDivision === 'federation') {
            return '/api/federation/application-status';
        }

        return '';
    }

    function divisionAccessPayloadIsApproved(
        division = '',
        payload = {}
    ) {
        const cleanDivision =
            normalizeDivision(division);

        const status =
            normalizeDivisionAccessStatus(
                payload?.applicationStatus ||
                payload?.application?.status ||
                payload?.status ||
                ''
            );

        if (cleanDivision === 'academy') {
            return (
                payload?.canEnterAcademy === true ||
                status === 'approved'
            );
        }

        if (cleanDivision === 'plazas') {
            return (
                payload?.canEnterPlaza === true ||
                status === 'approved'
            );
        }

        if (cleanDivision === 'federation') {
            return (
                payload?.canEnterFederation === true ||
                status === 'approved'
            );
        }

        return false;
    }

    async function verifyDivisionAccessApproved(
        division = ''
    ) {
        const cleanDivision =
            normalizeDivision(division);

        /*
         * Wallet access itself is already inside the
         * authenticated Dashboard. The canonical
         * tutorial GET/PATCH endpoints remain auth
         * protected on the server.
         */
        if (cleanDivision === 'wallet') {
            return true;
        }

        const endpoint =
            getDivisionAccessEndpoint(
                cleanDivision
            );

        if (!endpoint) {
            return false;
        }

        try {
            const payload =
                await tutorialFetch(
                    endpoint,
                    {
                        method: 'GET'
                    }
                );

            return divisionAccessPayloadIsApproved(
                cleanDivision,
                payload
            );
        } catch (error) {
            console.warn(
                `${cleanDivision || 'Division'} tutorial access check skipped:`,
                error?.message || error
            );

            return false;
        }
    }

    function requestParentTutorial(division = '') {
        if (!isEmbeddedChildPage()) return false;

        const cleanDivision = normalizeDivision(division);
        if (!cleanDivision) return false;

        const send = () => {
            try {
                window.parent.postMessage({
                    type: PARENT_MESSAGE_TYPE,
                    division: cleanDivision
                }, window.location.origin);
            } catch { /* Preserve existing non-throwing fallback behavior. */ }
        };

        send();
        window.setTimeout(send, 240);
        window.setTimeout(send, 800);
        return true;
    }


    const lifetimeClaims = new Map();

    async function claimLifetimeTutorial(division) {
        const account = getAccountScope();
        const key = account + ':' + division;
        if (lifetimeClaims.has(key)) return false;

        lifetimeClaims.set(key, true);
        try {
            if (isLocalFederationTutorialPreview()) {
                if (isDivisionCompleted(division, readLocalRecord().state)) return false;
                markDivisionCompletedLocally(division, 'seen');
                await persistDivisionCompletion(division, 'seen');
                return true;
            }

            const result = await tutorialFetch(
                API_URL + '/' + encodeURIComponent(division) + '/claim', {
                    method: 'PATCH',
                    keepalive: true,
                    body: JSON.stringify({ completionMethod: 'seen' })
                }
            );
            if (account !== getAccountScope() || result?.success !== true ||
                typeof result.alreadyCompleted !== 'boolean') return false;

            const entry = normalizeStateEntry(result.tutorials?.[division]);
            if (!entry.completedVersion) return false;

            const record = readLocalRecord();
            const state = normalizeState(tutorialStateCache || record.state);
            state[division] = entry;
            const pending = { ...record.pending };
            delete pending[division];
            tutorialStateCache = state;
            writeLocalRecord(state, pending);
            return !result.alreadyCompleted;
        } catch (error) {
            console.warn('Tutorial display claim unavailable:', error?.message);
            return false;
        } finally {
            lifetimeClaims.delete(key);
        }
    }

    const plazaDismissedScopes = new Set();

    async function openTutorial(
        division = '',
        options = {}
    ) {
        const openingEpoch = tutorialCloseEpoch;
        const cleanDivision =
            normalizeDivision(
                division
            );

        const config =
            DIVISION_CONFIG[
                cleanDivision
            ];

        if (!config) {
            return false;
        }
        const walletRouteActive = () => cleanDivision !== 'wallet' || (
            !options.signal?.aborted &&
            isDashboardPage() && getCurrentWorkspace() === 'wallet'
        );
        if (!walletRouteActive()) return false;
        const lifetime = LIFETIME_TUTORIALS.has(cleanDivision);
        if (lifetime && isDivisionCompleted(cleanDivision, readLocalRecord().state)) return false;

        /* YHU_ACADEMY_CONTEXT_FIX_20261029 */
        const attemptEpoch = academyOpenEpoch;
        if (cleanDivision === 'academy' && options.force !== true && academyOverviewDismissed()) return false;
        const entryGeneration = tutorialCloseGeneration;

        const plazaDismissalKey =
            cleanDivision === 'plazas'
                ? getAccountScope() + ':' + config.version
                : '';

        if (
            options.force !== true &&
            plazaDismissalKey &&
            plazaDismissedScopes.has(plazaDismissalKey)
        ) {
            return false;
        }

        if (
            options.force !== true &&
            isLocalFederationTutorialPreview() &&
            isDivisionCompleted(
                cleanDivision,
                readLocalRecord().state
            )
        ) {
            return false;
        }

        const existingOverlay =
            document.getElementById(
                'yh-division-tutorial-overlay'
            );

        if (
            options.force !== true &&
            activeDivision === cleanDivision &&
            existingOverlay &&
            existingOverlay.hidden === false &&
            existingOverlay.getAttribute(
                'aria-hidden'
            ) !== 'true'
        ) {
            return true;
        }

        /*
         * Parent Division Overview is a valid automatic
         * tutorial entry point.
         *
         * Approval and completion checks below remain
         * authoritative, so pending/rejected/completed
         * users still do not receive the tutorial.
         */

        if (isEmbeddedChildPage()) {
            if (
                !isStandalonePageReady(
                    cleanDivision
                )
            ) {
                return false;
            }

            return requestParentTutorial(
                cleanDivision
            );
        }

        if (
            !currentWorkspaceBelongsToDivision(
                cleanDivision
            ) &&
            options.force !== true
        ) {
            return false;
        }

        const accessApproved =
            await verifyDivisionAccessApproved(
                cleanDivision
            );

        if (!accessApproved) {
            return false;
        }

        let state;

        try {
            state =
                await loadTutorialState(
                    options.force === true ||
                    options.refresh === true
                );
        } catch (error) {
            console.warn(
                'Division tutorial state load skipped:',
                error?.message || error
            );

            return false;
        }

        if (
            (lifetime || options.force !== true) &&
            isDivisionCompleted(cleanDivision, state)
        ) {
            /*
             * Tutorial already completed.
             * Stay exactly where the user is.
             */
            return false;
        }

        if (
            cleanDivision === 'academy' &&
            options.force !== true
        ) {
            markFirstAcademyTutorialEligible();
        }

        if (cleanDivision === 'academy') {
            if (attemptEpoch !== academyOpenEpoch) return false;
            if (options.force !== true && academyOverviewDismissed()) return false;
            const shown = document.getElementById('yh-division-tutorial-overlay');
            if (activeDivision === cleanDivision && shown && !shown.hidden) return true;
            if (options.force !== true && getCurrentDivision() !== 'academy') return false;
        }
        /*
         * Ignore an older async open request if the
         * user has already skipped or finished.
         */
        if (
            options.force !== true &&
            entryGeneration !== tutorialCloseGeneration
        ) {
            return false;
        }

        if (
            options.force !== true &&
            plazaDismissalKey &&
            plazaDismissedScopes.has(plazaDismissalKey)
        ) {
            return false;
        }

        if (
            options.force !== true &&
            (
                openingEpoch !== tutorialCloseEpoch ||
                (
                    isLocalFederationTutorialPreview() &&
                    isDivisionCompleted(
                        cleanDivision,
                        readLocalRecord().state
                    )
                )
            )
        ) {
            return false;
        }

        if (lifetime) {
            if (getCurrentDivision() !== cleanDivision || activeDivision) return false;
            if (!(await claimLifetimeTutorial(cleanDivision))) return false;
            if (getCurrentDivision() !== cleanDivision || activeDivision || openingEpoch !== tutorialCloseEpoch) return false;
        }

        // Tutorial state can resolve after Wallet is no longer the active workspace.
        if (!walletRouteActive()) return false;
        activeDivision = cleanDivision;
        activeSlideIndex = Math.max(0, Math.min(config.slides.length - 1, Number(options.slide || 0) || 0));

        const overlay = ensureOverlay();
        const currentFocus = document.activeElement;

        if (
            currentFocus instanceof HTMLElement &&
            currentFocus !== document.body &&
            currentFocus !== document.documentElement &&
            !overlay.contains(currentFocus)
        ) {
            tutorialReturnFocus = currentFocus;
        }

        renderActiveSlide();

        overlay.removeAttribute('inert');
        overlay.hidden = false;
        overlay.classList.add('is-open');
        overlay.setAttribute('aria-hidden', 'false');
        document.documentElement.classList.add('yh-division-tutorial-open');
        document.body?.classList.add('yh-division-tutorial-open');

        window.setTimeout(() => {
            document.getElementById('yh-division-tutorial-next')?.focus({ preventScroll: true });
        }, 30);

        return true;
    }

    function closeTutorial(method = 'finish') {
        academyOpenEpoch += 1;
        const division = activeDivision;
        if (division === 'academy') academyDismissedScopes.add(getAccountScope());
        const overlay = document.getElementById('yh-division-tutorial-overlay');

        const activeElement = document.activeElement;

        if (
            overlay &&
            activeElement instanceof HTMLElement &&
            overlay.contains(activeElement)
        ) {
            activeElement.blur();
        }

        const returnFocus =
            tutorialReturnFocus instanceof HTMLElement
                ? tutorialReturnFocus
                : null;

        tutorialReturnFocus = null;

        if (overlay) {
            overlay.setAttribute('inert', '');
            overlay.classList.remove('is-open');
            overlay.setAttribute('aria-hidden', 'true');
            overlay.hidden = true;
        }

        document.documentElement.classList.remove('yh-division-tutorial-open');
        document.body?.classList.remove('yh-division-tutorial-open');

        tutorialCloseEpoch += 1;
        activeDivision = '';
        activeSlideIndex = 0;

        if (returnFocus?.isConnected) {
            window.requestAnimationFrame(() => {
                try {
                    returnFocus.focus({
                        preventScroll: true
                    });
                } catch {
                    returnFocus.focus();
                }
            });
        }

        if (!division || method === 'workspace-exit') return;

        tutorialCloseGeneration += 1;

        if (division === 'plazas') {
            plazaDismissedScopes.add(
                getAccountScope() + ':' +
                DIVISION_CONFIG.plazas.version
            );
        }

        if (LIFETIME_TUTORIALS.has(division)) {
        scheduleCurrentEntry(240);
        return; // Already recorded before displaying.
    }
        markDivisionCompletedLocally(division, method);
        if (division === 'academy') scheduleCurrentEntry(240);

        persistDivisionCompletion(
            division,
            method
        ).catch((error) => {
            console.warn(
                'Division tutorial completion will retry later:',
                error?.message || error
            );
        });

        /*
         * Finish / Skip closes only the tutorial.
         *
         * Do NOT activate Roadmap, Explorer, Command,
         * or any other child workspace.
         */
    }

    function goToSlide(index) {
        const config = DIVISION_CONFIG[activeDivision];
        if (!config) return;

        activeSlideIndex = Math.max(0, Math.min(config.slides.length - 1, Number(index) || 0));
        renderActiveSlide();
    }

    function goNext() {
        const config = DIVISION_CONFIG[activeDivision];
        if (!config) return;

        if (activeSlideIndex >= config.slides.length - 1) {
            closeTutorial('finish');
            return;
        }

        goToSlide(activeSlideIndex + 1);
    }

    function goBack() {
        if (activeSlideIndex <= 0) return;
        goToSlide(activeSlideIndex - 1);
    }

    function bindOverlayEvents(overlay) {
        if (!overlay || overlay.dataset.yhTutorialBound === 'true') return;
        overlay.dataset.yhTutorialBound = 'true';

        overlay.addEventListener('click', (event) => {
            const slideButton = event.target.closest('[data-yh-tutorial-slide]');
            if (slideButton) {
                goToSlide(Number(slideButton.getAttribute('data-yh-tutorial-slide') || 0));
                return;
            }

            if (event.target.closest('#yh-division-tutorial-skip')) {
                closeTutorial('skip');
                return;
            }

            if (event.target.closest('#yh-division-tutorial-back')) {
                goBack();
                return;
            }

            if (event.target.closest('#yh-division-tutorial-next')) {
                goNext();
            }
        });

        const visual = overlay.querySelector('#yh-division-tutorial-visual');

        visual?.addEventListener('touchstart', (event) => {
            const touch = event.changedTouches?.[0];
            if (!touch) return;
            touchStartX = touch.clientX;
            touchStartY = touch.clientY;
        }, { passive: true });

        visual?.addEventListener('touchend', (event) => {
            const touch = event.changedTouches?.[0];
            if (!touch) return;

            const deltaX = touch.clientX - touchStartX;
            const deltaY = touch.clientY - touchStartY;

            if (Math.abs(deltaX) < 44 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
            if (deltaX < 0) goNext();
            else goBack();
        }, { passive: true });
    }


/* YHU_ACADEMY_CONTEXT_FIX_20261029: first-time contextual guides; no API or mission changes. */
const ACADEMY_GUIDES = Object.freeze({
  roadmap: {
    title: 'How to Use Roadmap',
    steps: [
      ['Choose your goal', 'If you do not have a Roadmap yet, open the Roadmap builder and choose the goal you want to work on.', 'Example: Choose a skill-building roadmap if you want to get better at a specific skill.'],
      ['Review the next milestone', 'Open your current Roadmap phase and read what it asks you to do before moving ahead.', 'Example: Write down the first action you can finish today.'],
      ['Keep track of your work', 'Open available missions and check their instructions. Record progress using the mission controls as you go.', 'Example: Save a short journal entry before submitting a mission for review.']
    ]
  },
  missions: {
    title: 'How to Use Missions',
    steps: [
      ['Choose an available mission', 'Open a mission and read its requirements before starting.', 'Example: Start with a mission that fits your current goal.'],
      ['Record your progress', 'Use the journal or available mission controls to keep track of what you completed.', 'Example: Briefly describe what you did and add evidence only if the mission asks for it.'],
      ['Submit and check the outcome', 'When you are ready, submit for review if that option is available. Return to check the status or feedback.', 'Example: Look for review feedback before resubmitting the same mission.']
    ]
  },
  community: {
    title: 'How to Use Community Feed',
    steps: [
      ['Choose a feed', 'Open Circle for your network, Global for wider Academy posts, or Niches for topic-based communities.', 'Example: Select Global to discover other Academy members.'],
      ['Find conversations', 'Use Search Academy members and posts to find relevant people and topics.', 'Example: Search for a topic related to your next goal.'],
      ['Interact with posts', 'Use the available Like, Comment and Reply controls to participate in a discussion.', 'Example: Ask a useful question under a relevant post.'],
      ['Share an update', 'When posting is available, write an update or attach supported media and submit through the existing post controls.', 'Example: Share a mission milestone with your community.']
    ]
  },
  messages: {
    title: 'How to Use Messages',
    steps: [
      ['Select a conversation type', 'Choose Direct for private messages or Groups for group conversations.', 'Example: Select Direct to contact one Academy member.'],
      ['Open or start a chat', 'Choose a conversation from the inbox or use the new-message controls to find a member.', 'Example: Start a chat with someone from Community Feed.'],
      ['Send your message', 'Write in the composer, attach supported media if needed, and select Send.', 'Example: Hello! I saw your post. Can I ask a question?'],
      ['Follow up', 'Return to the same conversation to read replies and continue the discussion.', 'Example: Reply after reviewing the answer.']
    ]
  },
  voice: {
    title: 'How to Use Live Voice Lounge',
    steps: [
      ['Explore live rooms', 'Open Live Voice Lounge and review the active rooms. Use Refresh to update the list.', 'Example: Find a discussion about executing missions.'],
      ['Join a conversation', 'Choose a room and use its Join control. Grant microphone access if prompted.', 'Example: Join a room and listen first.'],
      ['Start your own room', 'Use + Start Lounge to create a session when that action is available.', 'Example: Start a discussion about weekly progress.'],
      ['Manage audio', 'Use the existing mute, unmute and leave controls when participating.', 'Example: Mute your microphone while listening.']
    ]
  },
  video: {
    title: 'How to Use Video Lounge',
    steps: [
      ['Find a live video room', 'Open Live Video to see available rooms. If the list is empty, use Refresh to check again or start your own room.', 'Example: Look for a live networking session about your niche.'],
      ['Join a room', 'Select Join Room and allow camera and microphone access when your browser prompts you.', 'Example: Join a member’s session and mute your mic when you are not speaking.'],
      ['Start a video call', 'Select + Start Video Call, enter a Room Title, add a Topic, then select Start Video Call.', 'Example: Room Title: Weekly Wins. Topic: Share what worked this week.'],
      ['Manage or leave the call', 'Use the camera and mic controls during the call. Select Leave Room to exit or, if you are the host, use End Live to end the session for everyone.', 'Example: Turn off your camera when you step away.']
    ]
  }
});

let academyGuideDialog = null, academyGuideName = '', academyGuideStep = 0, academyGuideLoading = false;
const academyGuidesDoneThisSession = new Set();

function academyOverviewDismissed() {
  if (academyDismissedScopes.has(getAccountScope())) return true;
  const pending = readLocalRecord().pending?.academy;
  return Number(pending?.completedVersion || 0) >= DIVISION_CONFIG.academy.version;
}

function academyOverviewCompleted() {
  return academyOverviewDismissed() || isDivisionCompleted('academy', tutorialStateCache || readLocalRecord().state);
}

const OTHER_TAB_GUIDES = Object.freeze({
  "plazas:explorer": {
    "title": "How to Use Plaza Home",
    "steps": [
      [
        "Scan Plaza activity",
        "Review regional zones, opportunity quests, and visible members to see what is active."
      ],
      [
        "Choose a next step",
        "Open Opportunities to find a request, or Regions to explore local hubs."
      ]
    ]
  },
  "plazas:opportunities": {
    "title": "How to Use Opportunities",
    "steps": [
      [
        "Find a relevant quest",
        "Use the filters and review the region, reward, and requirements before choosing a quest."
      ],
      [
        "Use the action on the listing",
        "Depending on the listing, follow the available request or application flow."
      ]
    ]
  },
  "plazas:directory": {
    "title": "How to Use Plaza Directory",
    "steps": [
      [
        "Find the right member",
        "Filter by region or marketplace mode and check what each member offers."
      ],
      [
        "Review and connect",
        "Open View Profile, then use Message in Plaza or Request Connection when available."
      ]
    ]
  },
  "plazas:regions": {
    "title": "How to Use Regions",
    "steps": [
      [
        "Explore local hubs",
        "Open a region card to review the countries and communities it covers."
      ],
      [
        "Check regional leadership",
        "Read the Patron details. Use Apply as Patron only if that option is available and the role suits you."
      ]
    ]
  },
  "plazas:meetups": {
    "title": "How to Use Meetups",
    "steps": [
      [
        "Check the meetup details",
        "Review the Plaza, location or link, and any preparation instructions."
      ],
      [
        "Provide clear instructions",
        "If event creation is available, include where to meet and what attendees should prepare."
      ]
    ]
  },
  "plazas:conversations": {
    "title": "How to Use Plaza Conversations",
    "steps": [
      [
        "Choose the right thread",
        "Read the conversation context and recent replies before sending a message."
      ],
      [
        "Keep updates together",
        "Reply in the existing Plaza thread when the update is about the same request."
      ]
    ]
  },
  "plazas:inbox": {
    "title": "How to Use Plaza Inbox",
    "steps": [
      [
        "Open an intake item",
        "Choose Open Intake and review the summary, owner, and status."
      ],
      [
        "Follow the available action",
        "Use the current status to see whether review, matching, or a conversation comes next."
      ]
    ]
  },
  "plazas:patron": {
    "title": "How to Use Patron",
    "steps": [
      [
        "Review the responsibilities",
        "Read what leading and supporting a Plaza involves before applying."
      ],
      [
        "Apply and check back",
        "Provide your region, experience, and plan, then follow the application status for admin review."
      ]
    ]
  },
  "plazas:patron-desk": {
    "title": "How to Use Patron Desk",
    "steps": [
      [
        "Review the assigned intake",
        "Open a request and check the requester, context, and current status."
      ],
      [
        "Follow the controls shown",
        "Take the available next action and leave items awaiting admin review in their current state."
      ]
    ]
  },
  "federation:command": {
    "title": "How to Use Command",
    "steps": [
      [
        "Read your snapshot",
        "Review your region, active operations, and alerts for the Federation."
      ],
      [
        "Follow a relevant signal",
        "Use Directory or Deal Rooms when you want to explore the people or operations behind an update."
      ]
    ]
  },
  "federation:connect": {
    "title": "How to Use Connect",
    "steps": [
      [
        "Describe the contact you need",
        "Add the target, location where known, and the goal and urgency of your introduction."
      ],
      [
        "Submit, then track",
        "Review the request before submitting. Follow it in My Requests rather than submitting a duplicate."
      ]
    ]
  },
  "federation:deal-rooms": {
    "title": "How to Use Deal Rooms",
    "steps": [
      [
        "Review existing rooms",
        "Check the deal type, host, and expected value before opening a similar room."
      ],
      [
        "Describe your opportunity",
        "If creating a room, include the type of deal, expected value, currency, and what support you need."
      ]
    ]
  },
  "federation:directory": {
    "title": "How to Use Federation Directory",
    "steps": [
      [
        "Find an approved member",
        "Search by name, company, or city, or narrow the list by Category and Country."
      ],
      [
        "Review the profile",
        "Use View Profile to see the member’s details before requesting an introduction."
      ]
    ]
  },
  "federation:requests": {
    "title": "How to Use My Requests",
    "steps": [
      [
        "Review your submissions",
        "Check each request’s status and details before following up."
      ],
      [
        "Follow the request instructions",
        "When shown, review payment status or delivered contact details on the same request."
      ]
    ]
  },
  "federation:referrals": {
    "title": "How to Use Federation Referrals",
    "steps": [
      [
        "Copy your invitation",
        "Use Copy Code or Copy Invite Link to share your referral with a relevant person."
      ],
      [
        "Track referral status",
        "Check which referrals are in review or approved. Sending a link does not guarantee access."
      ]
    ]
  },
  "federation:access": {
    "title": "How to Use My Access",
    "steps": [
      [
        "Review your membership",
        "Check your Federation access status and the profile information on file."
      ],
      [
        "Update details when prompted",
        "Provide accurate professional and regional information. A submission does not guarantee approval."
      ]
    ]
  }
});

function currentAcademyGuide() {
  if (getCurrentDivision() !== 'academy') return '';
  const workspace = getCurrentWorkspace();
  if (workspace === 'academy-roadmap') return 'roadmap';
  if (workspace === 'academy-missions') return 'missions';
  if (workspace === 'academy-community') return 'community';
  if (workspace === 'academy-messages') return 'messages';
  if (workspace === 'academy-voice') return 'voice';
  if (workspace === 'academy-video') return 'video';
  const match = location.pathname.match(/^\/academy\/(roadmap|missions|community|messages|voice|video)\/?$/);
  return match ? match[1] : '';
}

function currentTabGuide() {
  const division = getCurrentDivision();
  if (division === 'academy') return currentAcademyGuide();
  if (division !== 'plazas' && division !== 'federation') return '';
  const workspace = getCurrentWorkspace();
  const menuRoute = location.pathname.match(/^\/(plaza|plazas|federation)(?:\/([^/]+))?\/?$/);
  let section = workspace.startsWith(division + '-') ? workspace.slice(division.length + 1) : menuRoute?.[2];
  if (!section && menuRoute) section = division === 'plazas' ? 'explorer' : 'command';
  if (division === 'plazas' && section === 'messages') section = 'conversations';
  if (division === 'plazas' && section === 'home') section = 'explorer';
  const key = division + ':' + section;
  return Object.hasOwn(OTHER_TAB_GUIDES, key) ? key : '';
}

function tabGuideDefinition(name) {
  return Object.hasOwn(ACADEMY_GUIDES, name) ? ACADEMY_GUIDES[name] :
    Object.hasOwn(OTHER_TAB_GUIDES, name) ? OTHER_TAB_GUIDES[name] : null;
}

function academyGuideStorageKey(name) {
  const account = getAccountScope();
  return account && account !== 'current-user'
    ? 'yh_academy_context_guide_v1:' + account + ':' + name
    : '';
}

const ACADEMY_GUIDE_API = API_URL + '/academy-guides';
function tabGuideApi(name) {
  const [division, guide] = name.split(':');
  return guide ? { url: API_URL + '/tab-guides/' + division, division, guide } : { url: ACADEMY_GUIDE_API, division: 'academy', guide: name };
}
let academyGuideSaving = null;

function academyGuideDone(name) {
  const key = academyGuideStorageKey(name);
  return !key || academyGuidesDoneThisSession.has(key);
}

function academyGuideCompletedLocally(key) {
  try { return localStorage.getItem(key) === 'completed'; }
  catch { return false; }
}

async function saveAcademyGuideCompletion(name, method, key) {
  const { url, guide } = tabGuideApi(name);
  const result = await tutorialFetch(url + '/' + encodeURIComponent(guide), {
    method: 'PATCH',
    body: JSON.stringify({ completionMethod: method })
  });
  if (result?.success !== true || result.guide !== guide || !result.entry?.completedAt) {
    throw new Error('Tutorial completion was not saved.');
  }
  if (key !== academyGuideStorageKey(name)) return false;
  academyGuidesDoneThisSession.add(key);
  return true;
}

function closeAcademyGuide() {
  if (academyGuideDialog?.open) academyGuideDialog.close();
  academyGuideName = '';
  academyGuideStep = 0;
}

async function completeAcademyGuide(method) {
  const name = academyGuideName;
  const key = academyGuideStorageKey(name);
  const d = academyGuideDialog;
  if (!name || !key || academyGuideSaving || !d?.open) return;
  const save = { name, key };
  academyGuideSaving = save;
  const status = d.querySelector('[data-guide-save-status]');
  status.textContent = 'Saving tutorial progress…';
  d.querySelectorAll('[data-guide-action]').forEach(button => { button.disabled = true; });
  try {
    if (await saveAcademyGuideCompletion(name, method, key) && academyGuideName === name) closeAcademyGuide();
  } catch {
    if (academyGuideName === name) status.textContent = 'Could not save your progress. Try again.';
  } finally {
    if (academyGuideSaving === save) academyGuideSaving = null;
    d.querySelectorAll('[data-guide-action]').forEach(button => { button.disabled = false; });
    if (d.open && academyGuideName) drawAcademyGuide();
  }
}

function drawAcademyGuide() {
  const d = academyGuideDialog, g = tabGuideDefinition(academyGuideName);
  if (!d || !g) return;
  const step = g.steps[academyGuideStep];
  const put = (selector, value) => {
    d.querySelector(selector).textContent = value;
  };
  const { division } = tabGuideApi(academyGuideName);
  const label = division === 'academy' ? 'THE ACADEMY' : division === 'plazas' ? 'THE PLAZAS' : 'THE FEDERATION';
  put('[data-guide-kicker]', label + ' · HOW IT WORKS');
  put('[data-guide-count]', 'STEP ' + (academyGuideStep + 1) + ' OF ' + g.steps.length);
  put('[data-guide-title]', g.title);
  put('[data-guide-heading]', step[0]);
  put('[data-guide-body]', step[1]);
  put('[data-guide-example]', step[2]);
  d.querySelector('[data-guide-action="back"]').disabled = academyGuideStep === 0;
  put('[data-guide-action="next"]', academyGuideStep === g.steps.length - 1 ? 'Finish' : 'Next');
}

function academyGuideElement() {
  if (academyGuideDialog?.isConnected) return academyGuideDialog;

  const d = document.createElement('dialog');
  d.className = 'yh-academy-context-guide';
  d.setAttribute('aria-labelledby','yh-academy-context-title');

  d.innerHTML =
    '<div class="yh-academy-guide-inner"><div class="yh-academy-guide-kicker" data-guide-kicker></div>' +
    '<p data-guide-count aria-live="polite"></p><h2 id="yh-academy-context-title" data-guide-title></h2>' +
    '<h3 data-guide-heading></h3><p data-guide-body></p><p class="yh-academy-guide-example" data-guide-example></p>' +
    '<p class="yh-academy-guide-save-status" data-guide-save-status role="status"></p>' +
    '<div class="yh-academy-guide-buttons"><button type="button" data-guide-action="skip">Skip tutorial</button>' +
    '<button type="button" data-guide-action="back">Back</button><button type="button" data-guide-action="next">Next</button></div></div>';

  d.addEventListener('click', e => {
    const act = e.target.closest('[data-guide-action]')?.getAttribute('data-guide-action');
    if (!act || !academyGuideName || academyGuideSaving) return;

    if (act === 'skip') return void completeAcademyGuide('skip');
    if (act === 'back') academyGuideStep = Math.max(0,academyGuideStep - 1);
    else if (academyGuideStep === tabGuideDefinition(academyGuideName).steps.length - 1)
      return void completeAcademyGuide('finish');
    else academyGuideStep += 1;

    drawAcademyGuide();
  });

  d.addEventListener('cancel', e => {
    e.preventDefault();
    void completeAcademyGuide('skip');
  });

  document.body.appendChild(d);
  academyGuideDialog = d;
  return d;
}

function showAcademyGuide(name) {
  if (!tabGuideDefinition(name) || currentTabGuide() !== name || activeDivision || academyGuideDialog?.open) return false;
  const d = academyGuideElement();
  d.dataset.academyGuide = name;
  d.dataset.yhuAccountGuide = 'true';
  d.querySelector('[data-guide-save-status]').textContent = '';
  academyGuideName = name;
  academyGuideStep = 0;
  drawAcademyGuide();
  d.showModal();
  d.querySelector('[data-guide-action="next"]')?.focus({preventScroll:true});
  return true;
}

async function openAcademyGuide(name) {
  // The Video Lounge guide is available to all approved members on their
  // first visit, including members who completed onboarding before it existed.
  const { url, division, guide } = tabGuideApi(name);
  if (!tabGuideDefinition(name) ||
      academyGuideDone(name) || academyGuideDialog?.open || academyGuideLoading ||
      activeDivision || currentTabGuide() !== name) return false;

  academyGuideLoading = true;
  try {
    const key = academyGuideStorageKey(name);
    if (!(await verifyDivisionAccessApproved(division)) || academyGuideDone(name)) return false;
    if (name === 'plazas:patron-desk') {
      const patron = await tutorialFetch('/api/plaza/patron-application-status', { cache: 'no-store' });
      if (patron?.success !== true || String(patron.status || '').trim().toLowerCase() !== 'approved') return false;
    }
    const result = await tutorialFetch(url, { method: 'GET', cache: 'no-store' });
    if (result?.success !== true || !result.guides || key !== academyGuideStorageKey(name)) return false;
    if (result.guides[guide]?.completedAt) {
      academyGuidesDoneThisSession.add(key);
      return false;
    }
    // Import prior browser-only completion when that same account revisits this tab.
    if (division === 'academy' && academyGuideCompletedLocally(key)) {
      await saveAcademyGuideCompletion(name, 'legacy', key);
      return false;
    }
    return showAcademyGuide(name);
  } catch (error) {
    console.warn('Tab tutorial account state unavailable:', error?.message);
    return false;
  } finally {
    academyGuideLoading = false;
  }
}

function scheduleCurrentEntry(
    delay = 260
) {
    window.clearTimeout(
        entryTimer
    );

    entryTimer =
        window.setTimeout(
            async () => {
                const division =
                    getCurrentDivision();

                if (
                    !division ||
                    !DIVISION_CONFIG[
                        division
                    ]
                ) {
                    return;
                }

                if (
                    !isStandalonePageReady(
                        division
                    )
                ) {
                    if (
                        standaloneRetryCount <
                        16
                    ) {
                        standaloneRetryCount +=
                            1;

                        scheduleCurrentEntry(
                            420
                        );
                    }

                    return;
                }

                if (
                    isEmbeddedChildPage()
                ) {
                    requestParentTutorial(
                        division
                    );

                    return;
                }

                /*
                 * This now accepts either:
                 *
                 * academy
                 * plazas
                 * federation
                 *
                 * OR a child workspace belonging to
                 * that same division.
                 */
                if (
                    !currentWorkspaceBelongsToDivision(
                        division
                    )
                ) {
                    return;
                }

                standaloneRetryCount = 0;

                // Keep the consolidated overview; individual tab guides no longer auto-open.
                await openTutorial(division);
            },
            Math.max(
                0,
                Number(delay) || 0
            )
        );

    return true;
}

    function bindGlobalEvents() {
        window.addEventListener(
            'yh:division-access-status-updated',
            (event) => {
                const division =
                    normalizeDivision(
                        event?.detail
                            ?.division ||
                        ''
                    );

                const snapshot =
                    event?.detail
                        ?.snapshot &&
                    typeof event.detail
                        .snapshot ===
                        'object'
                        ? event.detail
                            .snapshot
                        : {};

                if (
                    !division ||
                    getCurrentDivision() !==
                        division
                ) {
                    return;
                }

                if (
                    !divisionAccessPayloadIsApproved(
                        division,
                        snapshot
                    )
                ) {
                    return;
                }

                /*
                 * Approval may change while the user is
                 * already inside the same workspace.
                 * Recheck immediately without requiring
                 * another tab click.
                 */
                scheduleCurrentEntry(
                    80
                );
            }
        );

        window.addEventListener(
            'focus',
            () => {
                scheduleCurrentEntry(
                    120
                );
            }
        );

        window.addEventListener(
            'pageshow',
            () => {
                scheduleCurrentEntry(
                    120
                );
            }
        );

        document.addEventListener(
            'visibilitychange',
            () => {
                if (!document.hidden) {
                    scheduleCurrentEntry(
                        120
                    );
                }
            }
        );

        window.addEventListener('message', (event) => {
            if (event.origin !== window.location.origin) return;
            if (event.data?.type !== PARENT_MESSAGE_TYPE) return;

            const division = normalizeDivision(event.data?.division || '');
            if (!division || getCurrentDivision() !== division) return;

            void openTutorial(division);
        });

        document.addEventListener('click', (event) => {
            const replayButton = event.target.closest('[data-yh-replay-division-tutorial]');
            if (!replayButton) return;

            event.preventDefault();

            const division = normalizeDivision(
                replayButton.getAttribute('data-yh-replay-division-tutorial') || ''
            );

            if (division) {
                void openTutorial(division, { force: true });
            }
        });

        document.addEventListener('keydown', (event) => {
            if (!activeDivision) return;

            if (event.key === 'Tab') {
                const overlay =
                    document.getElementById(
                        'yh-division-tutorial-overlay'
                    );

                const focusable =
                    getTutorialFocusableElements();

                if (!overlay || !focusable.length) {
                    event.preventDefault();
                    return;
                }

                const first = focusable[0];
                const last =
                    focusable[focusable.length - 1];

                const current =
                    document.activeElement;

                if (
                    event.shiftKey &&
                    (
                        current === first ||
                        !overlay.contains(current)
                    )
                ) {
                    event.preventDefault();

                    last.focus({
                        preventScroll: true
                    });

                    return;
                }

                if (
                    !event.shiftKey &&
                    (
                        current === last ||
                        !overlay.contains(current)
                    )
                ) {
                    event.preventDefault();

                    first.focus({
                        preventScroll: true
                    });

                    return;
                }
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                goNext();
            } else if (event.key === 'ArrowLeft') {
                event.preventDefault();
                goBack();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                closeTutorial('skip');
            }
        });

        if (isEmbeddedChildPage() && document.body) {
            let embeddedReadyLast =
                isStandalonePageReady(
                    getCurrentDivision()
                );

            const embeddedObserver =
                new MutationObserver(() => {
                    const division =
                        getCurrentDivision();

                    const ready =
                        Boolean(
                            division &&
                            DIVISION_CONFIG[
                                division
                            ] &&
                            isStandalonePageReady(
                                division
                            )
                        );

                    /*
                     * The child may initially boot while
                     * its access gate or workspace shell
                     * is still resolving.
                     *
                     * Trigger the tutorial request exactly
                     * when that child changes from not-ready
                     * to ready.
                     */
                    if (
                        ready &&
                        !embeddedReadyLast
                    ) {
                        standaloneRetryCount =
                            0;

                        scheduleCurrentEntry(
                            60
                        );
                    }

                    embeddedReadyLast =
                        ready;
                });

            embeddedObserver.observe(
                document.body,
                {
                    attributes: true,
                    subtree: true,
                    attributeFilter: [
                        'class',
                        'hidden',
                        'data-yh-dashboard-child-ready',
                        'data-yh-dashboard-active-screen'
                    ]
                }
            );

            window
                .__yhDivisionTutorialEmbeddedReadyObserverV1 =
                embeddedObserver;
        }

        /* YHU_TUTORIAL_FINAL_SPA_ENTRY: React route transitions */
        if (document.body) {
            const observer = new MutationObserver((mutations) => {
                if (mutations.some((mutation) => (
                    mutation.type === 'attributes' &&
                    (
                        mutation.attributeName === 'data-yh-unified-workspace' ||
                        mutation.attributeName === 'data-yh-unified-division'
                    )
                ))) {
                    scheduleCurrentEntry(220);
                }
            });

            observer.observe(document.body, {
                attributes: true,
                attributeFilter: [
                    'data-yh-unified-workspace',
                    'data-yh-unified-division'
                ]
            });

            window.__yhDivisionTutorialWorkspaceObserverV1 = observer;
        }
    }

    function boot() {
        ensureOverlay();
        bindGlobalEvents();
        retryPendingCompletions();

        if (isEmbeddedChildPage()) {
            scheduleCurrentEntry(180);
            return;
        }

        scheduleCurrentEntry(isDashboardPage() ? 420 : 720);
    }


    /* YHU_ACADEMY_MISSION_ELIGIBILITY_PHASE4 */
    const ACADEMY_MISSION_ELIGIBILITY_PREFIX =
        'yh_academy_mission_eligible_v1';

    function academyMissionEligibilityKey() {
        try {
            const scope = getAccountScope();
            if (!scope || scope === 'current-user') return '';
            return ACADEMY_MISSION_ELIGIBILITY_PREFIX + ':' + scope;
        } catch {
            return '';
        }
    }

    function markFirstAcademyTutorialEligible() {
        const key = academyMissionEligibilityKey();
        if (!key) return false;

        try {
            localStorage.setItem(key, 'eligible');
            return true;
        } catch {
            return false;
        }
    }

    function isAcademyMissionGuideEligible() {
        const key = academyMissionEligibilityKey();
        if (!key) return false;

        try {
            return localStorage.getItem(key) === 'eligible';
        } catch {
            return false;
        }
    }

    window.YHDivisionTutorials =
        Object.freeze({
            open:
                (
                    division,
                    options = {}
                ) =>
                    openTutorial(
                        division,
                        options
                    ),

            replay:
                (division) =>
                    openTutorial(
                        division,
                        {
                            force: true
                        }
                    ),

            close:
                (
                    method = 'skip'
                ) =>
                    closeTutorial(
                        method
                    ),

            dismissWallet: () => {
                if (activeDivision === 'wallet') closeTutorial('workspace-exit');
            },

            refreshState:
                () =>
                    loadTutorialState(
                        true
                    ),

            checkCurrent:
                () =>
                    scheduleCurrentEntry(
                        0
                    ),

            // The separate playbook walkthrough is retired with the tab guides.
            isAcademyMissionGuideEligible: () => false,

            getConfig:
                () =>
                    DIVISION_CONFIG
        });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();

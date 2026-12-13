const businessRepo = require('../backend/repositories/plazaBusinessMessagesSupabaseRepo');
const realtimeNotificationsRepo = require('../backend/repositories/realtimeSupabaseRepo');
const plazaRealtimeCrypto = require('node:crypto');
const { resolvePlazaDirectoryRecipient } = require('../backend/services/plazaDirectoryRecipient');
const directoryRepo = require('../backend/repositories/plazaDirectoryRegionsSupabaseRepo');
const bridgeRequestsRepo = require('../backend/repositories/plazaBridgeRequestsSupabaseRepo');
const yhuUsersSupabaseRepo = require('../backend/repositories/yhuUsersSupabaseRepo');

function sanitizeText(value, fallback = '') {
    if (value === null || value === undefined) return fallback;
    return String(value).trim();
}

function clampText(value, limit = 1000, fallback = '') {
    const clean = sanitizeText(value, fallback);
    return clean.slice(0, Math.max(1, Number(limit || 1000)));
}

function safeArray(value = []) {
    if (Array.isArray(value)) {
        return value.map((item) => sanitizeText(item)).filter(Boolean);
    }

    return String(value || '')
        .split(',')
        .map((item) => sanitizeText(item))
        .filter(Boolean);
}

function normalizeStatus(value = '', fallback = 'active') {
    const clean = sanitizeText(value || fallback).toLowerCase();
    return clean || fallback;
}

function isDiscoverableBusinessMemberAccount(row = {}) {
    if (!row || typeof row !== 'object') return false;

    const isDeleted =
        row.is_deleted === true ||
        ['true', '1', 'yes'].includes(
            sanitizeText(row.is_deleted).toLowerCase()
        );

    if (isDeleted) return false;

    const status =
        sanitizeText(
            row.account_status ||
            row.status ||
            ''
        )
            .toLowerCase()
            .replace(/\s+/g, '_');

    return ![
        'deleted',
        'disabled',
        'deactivated',
        'removed',
        'archived',
        'banned',
        'suspended',
        'blocked'
    ].includes(status);
}

function getViewerFromRequest(req = {}) {
    const user = req.user || {};

    return {
        id: sanitizeText(user.id || user.firebaseUid || user.uid),
        firebaseUid: sanitizeText(user.firebaseUid || user.id || user.uid),
        email: sanitizeText(user.email).toLowerCase(),
        username: sanitizeText(user.username),
        name: sanitizeText(
            user.name ||
            user.fullName ||
            user.displayName ||
            user.username ||
            user.email ||
            'YH Member'
        )
    };
}

function publicPlazaSenderName(viewer) {
    return viewer.name && !viewer.name.includes('@') ? viewer.name : viewer.username || 'YH Member';
}

function viewerKeys(viewer = {}) {
    return new Set([
        viewer.id,
        viewer.firebaseUid,
        viewer.email,
        viewer.username
    ].map(value => sanitizeText(value)).filter(Boolean));
}

function conversationBelongsToViewer(conversation = {}, viewer = {}) {
    const keys = viewerKeys(viewer);

    if (!keys.size) return false;

    const candidates = [
        conversation.requesterId,
        conversation.targetUserId,
        conversation.businessMemberId,
        conversation.authorId,
        ...(Array.isArray(conversation.participantIds) ? conversation.participantIds : [])
    ].map(value => sanitizeText(value)).filter(Boolean);

    return candidates.some((value) => keys.has(value));
}

function blockBelongsToViewer(block = {}, viewer = {}) {
    const keys = viewerKeys(viewer);

    if (!keys.size) return false;

    return keys.has(
        sanitizeText(
            block.blockerId
        )
    );
}

function getConversationPartyIds(
    conversation = {}
) {
    return Array.from(
        new Set(
            [
                conversation.requesterId,
                conversation.targetUserId,
                conversation.businessMemberId,
                conversation.authorId,
                ...(
                    Array.isArray(
                        conversation.participantIds
                    )
                        ? conversation.participantIds
                        : []
                )
            ]
                .map(value => sanitizeText(value))
                .filter(Boolean)
        )
    );
}

function getConversationOtherPartyIds(
    conversation = {},
    viewer = {}
) {
    const keys =
        viewerKeys(viewer);

    return getConversationPartyIds(
        conversation
    ).filter(
        (value) =>
            !keys.has(value)
    );
}

function buildInitialMessage(req = {}, viewer = {}) {
    const body = req.body || {};
    const text = clampText(
        body.message ||
        body.text ||
        body.body ||
        body.content ||
        body.initialMessage,
        1800
    );

    if (!text) return null;

    return {
        authorId: viewer.id,
        authorName: viewer.name,
        authorEmail: viewer.email,
        text,
        type: 'message',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
    };
}

function buildBaseConversationPayload({
    req,
    viewer,
    targetUserId = '',
    title = '',
    subject = '',
    conversationType = 'business',
    region = 'Global',
    source = '',
    sourceId = ''
}) {
    const body = req.body || {};
    const now =
        new Date().toISOString();

    const purpose = clampText(body.businessPurpose || '', 120);
    const purposes = ['Business collaboration', 'Partnership', 'Service request', 'Investment or deal flow', 'Introduction request', 'Hiring or project work', 'Looking for jobs'];
    if (purpose && !purposes.includes(purpose)) {
        throw Object.assign(new Error('Choose a valid Business Chat purpose.'), { statusCode: 400 });
    }
    const jobSearchIntent = purpose === 'Looking for jobs';
    const initialMessage =
        buildInitialMessage(
            req,
            viewer
        );

    /*
     * Conversation membership and routing metadata
     * are server-owned.
     *
     * Never accept target/participant identities,
     * conversation type, or lifecycle state from
     * member-controlled request fields.
     */
    const cleanTargetUserId =
        sanitizeText(
            targetUserId
        );

    const participantIds =
        Array.from(
            new Set(
                [
                    viewer.id,
                    viewer.firebaseUid,
                    cleanTargetUserId
                ]
                    .map(value => sanitizeText(value))
                    .filter(Boolean)
            )
        );

    const messages =
        initialMessage
            ? [initialMessage]
            : [];

    return {
        title:
            clampText(
                body.title ||
                title ||
                subject ||
                'Plaza Business Chat',
                180
            ),

        subject:
            clampText(
                body.subject ||
                subject ||
                title ||
                'Plaza Business Chat',
                180
            ),

        conversationType:
            clampText(
                conversationType,
                100,
                'business'
            ),

        region:
            clampText(
                region ||
                'Global',
                120,
                'Global'
            ) || 'Global',

        businessPurpose: purpose,
        businessIntent: jobSearchIntent ? 'looking_for_jobs' : 'business_chat',
        intentCategory: jobSearchIntent ? 'looking_for_jobs' : 'business_chat',
        jobSearchIntent,
        participantIds,

        /*
         * Keep the secondary participant object list
         * empty. Canonical identity is participantIds.
         * This prevents repository normalization from
         * importing arbitrary client-supplied IDs.
         */
        participants: [],

        requesterId:
            viewer.id,

        targetUserId:
            cleanTargetUserId,

        businessMemberId:
            cleanTargetUserId,

        authorId:
            viewer.id,

        authorName:
            viewer.name,

        authorEmail:
            viewer.email,

        preview:
            initialMessage?.text ||
            clampText(
                body.preview ||
                body.description ||
                '',
                600
            ),

        description:
            clampText(
                body.description ||
                body.summary ||
                '',
                1200
            ),

        messages,
        replies:
            messages,

        source:
            sanitizeText(
                source
            ),

        sourceId:
            sanitizeText(
                sourceId
            ),

        status:
            'open',

        reviewStatus:
            'active',

        createdAt:
            now,

        updatedAt:
            now,

        lastMessageAt:
            initialMessage?.createdAt ||
            now
    };
}

/* YHU_PLAZA_PHASE3_CANONICAL_REALTIME_DELIVERY */

async function publishSavedPlazaConversation(conversation) {
    const id = sanitizeText(conversation?.id);

    const emit =
        global.yhEmitPlazaBusinessConversationUpdated;

    if (!id || typeof emit !== 'function') {
        return false;
    }

    try {
        return Boolean(await emit(id));
    } catch (error) {
        console.warn(
            'Plaza realtime broadcast unavailable:',
            error?.message || error
        );

        return false;
    }
}

async function notifySavedPlazaReplyRecipients(
    conversation,
    viewer
) {
    const latest = Array.isArray(conversation?.messages)
        ? conversation.messages[
            conversation.messages.length - 1
        ]
        : null;

    if (!latest?.id || !conversation?.id) {
        return;
    }

    const senderKeys = viewerKeys(viewer);

    const recipients = Array.from(
        new Set(
            safeArray(conversation.participantIds)
                .filter(id => !senderKeys.has(id))
        )
    );

    if (!recipients.length) {
        return;
    }

    const results = await Promise.allSettled(
        recipients.map(userId => {
            const fingerprint = plazaRealtimeCrypto
                .createHash('sha256')
                .update(
                    String(latest.id) + ':' + userId
                )
                .digest('hex')
                .slice(0, 32);

            return realtimeNotificationsRepo
                .createNotification({
                    notificationId:
                        'plaza_reply_' + fingerprint,
                    userId,
                    source: 'plaza',
                    type: 'plaza-message',
                    notificationType:
                        'plaza-business-chat',
                    title: 'New Plaza message',
                    body: clampText(
                        (conversation.conversationType === 'directory_dm' ? publicPlazaSenderName(viewer) : viewer.name || 'A member') +
                        ' sent a message in your Plaza conversation.',
                        280
                    ),
                    target: conversation.conversationType === 'directory_dm' ? 'plaza-directory-chat' : 'plazas-conversations',
                    targetId: String(conversation.id),
                    avatarStr: 'P'
                });
        })
    );

    const failed = results.filter(
        result => result.status === 'rejected'
    ).length;

    if (failed) {
        console.warn(
            'Plaza notification delivery failed for',
            failed,
            'recipient(s).'
        );
    }
}

async function createConversationAndRespond(req, res, payload) {
    const conversation = await businessRepo.createConversation(payload);

    await publishSavedPlazaConversation(conversation);

    if (
        Array.isArray(conversation.messages) &&
        conversation.messages.length
    ) {
        await notifySavedPlazaReplyRecipients(
            conversation,
            getViewerFromRequest(req)
        );
    }

    return res.status(201).json({
        success: true,
        source: 'supabase',
        conversation,
        message: conversation.messages?.length ? conversation.messages[conversation.messages.length - 1] : null
    });
}

exports.getBusinessMembers = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        const normalizedQuery =
            sanitizeText(
                req.query?.q ||
                req.query?.query ||
                req.query?.search ||
                ''
            )
                .toLowerCase()
                .normalize('NFKD')
                .replace(/[\u0300-\u036f]/g, '')
                .replace(/\s+/g, ' ')
                .trim();

        const requestedLimit =
            Math.max(
                1,
                Math.min(
                    Number.parseInt(
                        req.query?.limit,
                        10
                    ) || 24,
                    60
                )
            );

        const directoryResult =
            await directoryRepo.listDirectory(160);

        const directory =
            Array.isArray(directoryResult)
                ? directoryResult
                : Array.isArray(directoryResult?.items)
                    ? directoryResult.items
                    : [];

        const normalizeSearchText =
            (value = '') =>
                sanitizeText(value)
                    .toLowerCase()
                    .normalize('NFKD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .replace(/\s+/g, ' ')
                    .trim();

        const matchesQuery = (member = {}) => {
            if (!normalizedQuery) return true;

            return [
                member.name,
                member.username,
                member.headline,
                member.role,
                member.focus,
                member.region,
                ...safeArray(member.tags),
                ...safeArray(member.skills),
                ...safeArray(member.services)
            ]
                .map(normalizeSearchText)
                .filter(Boolean)
                .some(
                    (value) =>
                        value.includes(
                            normalizedQuery
                        )
                );
        };

        const rankFor = (member = {}) => {
            if (!normalizedQuery) return 0;

            const name =
                normalizeSearchText(
                    member.name
                );

            const username =
                normalizeSearchText(
                    member.username
                );

            if (
                name === normalizedQuery ||
                username === normalizedQuery
            ) {
                return 0;
            }

            if (
                name.startsWith(normalizedQuery) ||
                username.startsWith(normalizedQuery)
            ) {
                return 1;
            }

            if (
                name.includes(normalizedQuery) ||
                username.includes(normalizedQuery)
            ) {
                return 2;
            }

            return 3;
        };

        const candidates =
            directory
                .filter((member) => {
                    const canonicalUserId =
                        sanitizeText(
                            member.userId ||
                            member.firebaseUid ||
                            member.id
                        );

                    return (
                        canonicalUserId &&
                        canonicalUserId !== viewer.id &&
                        canonicalUserId !== viewer.firebaseUid &&
                        matchesQuery(member)
                    );
                })
                .sort((a, b) => {
                    const rankDiff =
                        rankFor(a) -
                        rankFor(b);

                    if (rankDiff) return rankDiff;

                    return String(
                        a.name ||
                        a.username ||
                        ''
                    ).localeCompare(
                        String(
                            b.name ||
                            b.username ||
                            ''
                        ),
                        undefined,
                        {
                            sensitivity: 'base'
                        }
                    );
                })
                .slice(
                    0,
                    normalizedQuery
                        ? Math.max(
                            requestedLimit * 2,
                            24
                        )
                        : requestedLimit
                );

        const checkedMembers =
            await Promise.all(
                candidates.map(
                    async (member) => {
                        const canonicalUserId =
                            sanitizeText(
                                member.userId ||
                                member.firebaseUid ||
                                member.id
                            );

                        /*
                         * Keep the existing no-query
                         * Business Chats listing behavior.
                         *
                         * Strict canonical validation is
                         * required for actual searches.
                         */
                        if (!normalizedQuery) {
                            return directoryRepo
                                .toPublicDirectoryProfile(
                                    member
                                );
                        }

                        const canonicalAccount =
                            await yhuUsersSupabaseRepo
                                .getByUid(
                                    canonicalUserId
                                )
                                .catch(
                                    () => null
                                );

                        if (
                            !isDiscoverableBusinessMemberAccount(
                                canonicalAccount
                            )
                        ) {
                            return null;
                        }

                        const publicProfile =
                            directoryRepo
                                .toPublicDirectoryProfile(
                                    member
                                );

                        /*
                         * Directory record ID is preserved
                         * separately. Public member ID is
                         * now the actual YHU account UID.
                         */
                        return {
                            ...publicProfile,

                            directoryProfileId:
                                publicProfile.id,

                            id:
                                canonicalUserId,

                            userId:
                                canonicalUserId,

                            firebaseUid:
                                canonicalUserId
                        };
                    }
                )
            );

        const members =
            checkedMembers
                .filter(Boolean)
                .slice(
                    0,
                    requestedLimit
                );

        return res.json({
            success: true,
            source: 'supabase',
            query: normalizedQuery,
            members,
            businessMembers: members
        });
    } catch (error) {
        console.error(
            'plazaBusinessMessagesSupabaseLite.getBusinessMembers error:',
            error
        );

        return res.status(500).json({
            success: false,
            source: 'supabase',
            message:
                error?.message ||
                'Failed to load Plaza business members.'
        });
    }
};

exports.getBusinessBlocks = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        const blocks = await businessRepo.listBusinessBlocks([...viewerKeys(viewer)]);
        const activeBlocks = blocks.filter((block) => {
            return blockBelongsToViewer(block, viewer) && normalizeStatus(block.status) === 'active';
        });

        return res.json({
            success: true,
            source: 'supabase',
            blocks: activeBlocks,
            businessBlocks: activeBlocks
        });
    } catch (error) {
        console.error('plazaBusinessMessagesSupabaseLite.getBusinessBlocks error:', error);

        return res.status(500).json({
            success: false,
            source: 'supabase',
            message: error?.message || 'Failed to load Plaza business blocks.'
        });
    }
};

exports.unblockBusinessMember = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);
        const blockedUserId = sanitizeText(req.params?.blockedUserId);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        if (!blockedUserId) {
            return res.status(400).json({
                success: false,
                message: 'Blocked user id is required.'
            });
        }

        const blocks = await businessRepo.listBusinessBlocks([...viewerKeys(viewer)], [blockedUserId]);
        const matching = blocks.filter((block) => {
            return (
                blockBelongsToViewer(block, viewer) &&
                sanitizeText(block.blockedUserId) === blockedUserId
            );
        });

        for (const block of matching) {
            await businessRepo.deleteRecord('business_user_block', block.id);
        }

        return res.json({
            success: true,
            source: 'supabase',
            blockedUserId,
            deletedCount: matching.length
        });
    } catch (error) {
        console.error('plazaBusinessMessagesSupabaseLite.unblockBusinessMember error:', error);

        return res.status(500).json({
            success: false,
            source: 'supabase',
            message: error?.message || 'Failed to unblock Plaza business member.'
        });
    }
};

exports.getMessages = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        const requestedId = clampText(req.query?.conversationId, 160);
        const [recent, directoryConversations, requestedConversation] = await Promise.all([
            businessRepo.listConversations(250),
            businessRepo.listDirectoryConversations([viewer.id, viewer.firebaseUid]),
            requestedId ? businessRepo.getConversationById(requestedId) : null
        ]);
        const allConversations = [...new Map([...recent, ...directoryConversations].map(item => [item.id, item])).values()];
        if (requestedConversation && !['deleted', 'hidden', 'archived', 'removed'].includes(requestedConversation.status) &&
            !allConversations.some(item => item.id === requestedId) &&
            conversationBelongsToViewer(requestedConversation, viewer)) {
            allConversations.unshift(requestedConversation);
        }
        const conversations = allConversations.filter((conversation) => {
            return conversationBelongsToViewer(conversation, viewer);
        });

        const identity = [...viewerKeys(viewer)];
        const relatedBlocks = (await Promise.all([
            businessRepo.listBusinessBlocks(identity),
            businessRepo.listBusinessBlocks([], identity)
        ])).flat();
        const visible = conversations.map(conversation => ({
            ...conversation,
            businessBlock: businessRepo.businessDeliveryState(conversation, relatedBlocks, identity).businessBlock
        }));
        return res.json({ success: true, source: 'supabase', viewerId: viewer.id, conversations: visible, messages: visible });
    } catch (error) {
        console.error('plazaBusinessMessagesSupabaseLite.getMessages error:', error);

        return res.status(500).json({
            success: false,
            source: 'supabase',
            message: error?.message || 'Failed to load Plaza messages.'
        });
    }
};

exports.createConversationFromRequest = async (
    req,
    res
) => {
    try {
        const viewer =
            getViewerFromRequest(req);

        const requestId =
            sanitizeText(
                req.params?.requestId
            );

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message:
                    'Missing authenticated user.'
            });
        }

        if (!requestId) {
            return res.status(400).json({
                success: false,
                message:
                    'Plaza request id is required.'
            });
        }

        /*
         * Request-backed conversations must originate
         * from a real Plaza request.
         *
         * Do not swallow repository lookup failures and
         * do not create an orphan conversation when the
         * referenced request does not exist.
         */
        const request =
            await bridgeRequestsRepo
                .getRequestById(
                    requestId
                );

        if (!request) {
            return res.status(404).json({
                success: false,
                message:
                    'Plaza request not found.'
            });
        }

        const requestStatus =
            sanitizeText(
                request.status
            )
                .toLowerCase()
                .replace(
                    /[-_]+/g,
                    ' '
                )
                .replace(
                    /\s+/g,
                    ' '
                );

        /*
         * The normal Plaza workflow creates the chat
         * only after the request advances to
         * Conversation Opened.
         */
        if (
            requestStatus !==
            'conversation opened'
        ) {
            return res.status(409).json({
                success: false,
                message:
                    'This Plaza request is not ready for a conversation.'
            });
        }

        const viewerIdentityKeys =
            viewerKeys(viewer);

        const ownerIds =
            Array.from(
                new Set(
                    [
                        request.authorId,
                        request.authorFirebaseUid
                    ]
                        .map(value => sanitizeText(value))
                        .filter(Boolean)
                )
            );

        const managerIds =
            Array.from(
                new Set(
                    [
                        request.assignedTo,
                        request.targetUserId,
                        request.patronUserId
                    ]
                        .map(value => sanitizeText(value))
                        .filter(Boolean)
                )
            );

        const viewerIsOwner =
            ownerIds.some(
                (id) =>
                    viewerIdentityKeys
                        .has(id)
            );

        const viewerIsManager =
            managerIds.some(
                (id) =>
                    viewerIdentityKeys
                        .has(id)
            );

        if (
            !viewerIsOwner &&
            !viewerIsManager
        ) {
            return res.status(403).json({
                success: false,
                message:
                    'You are not part of this Plaza request.'
            });
        }

        /*
         * Select the opposite side of the request.
         * Never allow the caller or request body to
         * choose an unrelated conversation target.
         */
        const targetUserId =
            viewerIsOwner
                ? (
                    managerIds.find(
                        (id) =>
                            !viewerIdentityKeys
                                .has(id)
                    ) ||
                    ''
                )
                : (
                    ownerIds.find(
                        (id) =>
                            !viewerIdentityKeys
                                .has(id)
                    ) ||
                    ''
                );

        if (!targetUserId) {
            return res.status(409).json({
                success: false,
                message:
                    'This Plaza request does not have a valid conversation counterpart.'
            });
        }

        const payload =
            buildBaseConversationPayload({
                req,
                viewer,
                targetUserId,
                title:
                    `Plaza Request: ${
                        request.title ||
                        requestId
                    }`,
                subject:
                    request.subject ||
                    request.title ||
                    requestId,
                conversationType:
                    'request',
                region:
                    request.region ||
                    'Global',
                source:
                    'request',
                sourceId:
                    requestId
            });

        return await createConversationAndRespond(
            req,
            res,
            payload
        );
    } catch (error) {
        console.error(
            'plazaBusinessMessagesSupabaseLite.createConversationFromRequest error:',
            error
        );

        return res.status(
            Number(
                error?.statusCode ||
                error?.status
            ) || 500
        ).json({
            success: false,
            source: 'supabase',
            message:
                error?.message ||
                'Failed to create Plaza request conversation.'
        });
    }
};

exports.createConversationFromBusinessMember = async (
    req,
    res
) => {
    try {
        const viewer =
            getViewerFromRequest(req);

        const requestedTargetId =
            sanitizeText(
                req.params?.targetUserId
            );

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message:
                    'Missing authenticated user.'
            });
        }

        if (!requestedTargetId) {
            return res.status(400).json({
                success: false,
                message:
                    'Target user id is required.'
            });
        }

        /*
         * The URL may identify only an actual,
         * currently published Plaza Directory member.
         * Never treat an arbitrary caller-supplied ID
         * as a valid Business Chat recipient.
         */
        const targetMember =
            await directoryRepo
                .getDirectoryProfileById(
                    requestedTargetId
                );

        if (!targetMember) {
            return res.status(404).json({
                success: false,
                message:
                    'Active Plaza business member not found.'
            });
        }

        const viewerIdentityKeys =
            viewerKeys(viewer);

        const targetIdentityKeys =
            Array.from(
                new Set(
                    [
                        targetMember.id,
                        targetMember.userId,
                        targetMember.firebaseUid
                    ]
                        .map(value => sanitizeText(value))
                        .filter(Boolean)
                )
            );

        /*
         * Reject self-conversations even when the same
         * account is represented by a different alias
         * such as directory id vs Firebase uid.
         */
        if (
            targetIdentityKeys.some(
                (id) =>
                    viewerIdentityKeys
                        .has(id)
            )
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'You cannot start a Plaza Business Chat with yourself.'
            });
        }

        const targetUserId =
            sanitizeText(
                targetMember.userId ||
                targetMember.firebaseUid ||
                targetMember.id
            );

        if (!targetUserId) {
            return res.status(409).json({
                success: false,
                message:
                    'This Plaza member does not have a valid conversation identity.'
            });
        }

        const targetAccount = await yhuUsersSupabaseRepo.getByUid(targetUserId);
        if (!isDiscoverableBusinessMemberAccount(targetAccount)) {
            return res.status(404).json({ success: false, message: 'Active Plaza business member not found.' });
        }

        const payload =
            buildBaseConversationPayload({
                req,
                viewer,
                targetUserId,

                title:
                    'Plaza Business Chat',

                subject:
                    `Business member: ${
                        targetMember.name ||
                        requestedTargetId
                    }`,

                conversationType:
                    'business',

                region:
                    targetMember.region ||
                    req.body?.region ||
                    'Global',

                source:
                    'business_member',

                sourceId:
                    requestedTargetId
            });

        return await createConversationAndRespond(
            req,
            res,
            payload
        );
    } catch (error) {
        console.error(
            'plazaBusinessMessagesSupabaseLite.createConversationFromBusinessMember error:',
            error
        );

        return res.status(
            Number(
                error?.statusCode ||
                error?.status
            ) || 500
        ).json({
            success: false,
            source: 'supabase',
            message:
                error?.message ||
                'Failed to create Plaza business conversation.'
        });
    }
};

exports.createConversationFromMember = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);
        if (!viewer.id) return res.status(401).json({ success: false, message: 'Missing authenticated user.' });

        const directoryId = clampText(req.params?.directoryId || req.params?.targetUserId, 160);
        if (!directoryId) return res.status(400).json({ success: false, message: 'Directory listing is required.' });

        const target = await resolvePlazaDirectoryRecipient(directoryId, viewer);
        if (['federation', 'both'].includes(target.division)) {
            return res.status(403).json({ success: false, message: 'Use a screened introduction or bridge request for this listing.' });
        }

        const id = 'plaza_directory_dm_' + plazaRealtimeCrypto.createHash('sha256')
            .update(JSON.stringify([viewer.id, target.userId].sort())).digest('hex');
        const payload = {
            ...buildBaseConversationPayload({
                req: {}, viewer: { ...viewer, name: publicPlazaSenderName(viewer), email: '' }, targetUserId: target.userId,
                title: 'Plaza Directory Chat', conversationType: 'directory_dm',
                region: target.region, source: 'plaza_directory', sourceId: directoryId
            }),
            id,
            directoryPeerName: clampText(target.name, 180)
        };
        const { conversation, created } = await businessRepo.openDirectoryConversation(payload);

        // Opening a thread is not a message. Notify only after a real reply.
        return res.status(created ? 201 : 200).json({ success: true, conversation });
    } catch (error) {
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode ? error.message : 'Could not open the Plaza conversation.'
        });
    }
};

exports.createConversationFromRegion = async (
    req,
    res
) => {
    try {
        const viewer =
            getViewerFromRequest(req);

        const regionId =
            sanitizeText(
                req.params?.regionId
            );

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message:
                    'Missing authenticated user.'
            });
        }

        if (!regionId) {
            return res.status(400).json({
                success: false,
                message:
                    'Region id is required.'
            });
        }

        /*
         * Region conversations may only originate
         * from a real, currently published Plaza
         * region.
         */
        const regionRecord =
            await directoryRepo
                .getRegionById(
                    regionId
                );

        if (!regionRecord) {
            return res.status(404).json({
                success: false,
                message:
                    'Active Plaza region not found.'
            });
        }

        const regionLabel =
            sanitizeText(
                regionRecord.region ||
                regionRecord.name ||
                regionRecord.title ||
                'Global'
            ) || 'Global';

        const regionTitle =
            sanitizeText(
                regionRecord.name ||
                regionRecord.title ||
                regionLabel
            );

        const payload =
            buildBaseConversationPayload({
                req,
                viewer,

                targetUserId:
                    '',

                title:
                    `Plaza Region Chat: ${
                        regionTitle
                    }`,

                subject:
                    `Region: ${
                        regionTitle
                    }`,

                conversationType:
                    'region',

                region:
                    regionLabel,

                source:
                    'region',

                sourceId:
                    sanitizeText(
                        regionRecord.id ||
                        regionId
                    )
            });

        return await createConversationAndRespond(
            req,
            res,
            payload
        );
    } catch (error) {
        console.error(
            'plazaBusinessMessagesSupabaseLite.createConversationFromRegion error:',
            error
        );

        return res.status(
            Number(
                error?.statusCode ||
                error?.status
            ) || 500
        ).json({
            success: false,
            source: 'supabase',
            message:
                error?.message ||
                'Failed to create Plaza region conversation.'
        });
    }
};

exports.createConversationReply = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);
        const conversationId = sanitizeText(req.params?.id);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        if (!conversationId) {
            return res.status(400).json({
                success: false,
                message: 'Conversation id is required.'
            });
        }

        const text = clampText(
            req.body?.message ||
            req.body?.text ||
            req.body?.body ||
            req.body?.content,
            1800
        );

        if (!text) {
            return res.status(400).json({
                success: false,
                message: 'Reply text is required.'
            });
        }

        const currentConversation =
            await businessRepo
                .getConversationById(
                    conversationId
                );

        if (!currentConversation) {
            return res.status(404).json({
                success: false,
                message:
                    'Plaza conversation not found.'
            });
        }

        if (
            !conversationBelongsToViewer(
                currentConversation,
                viewer
            )
        ) {
            return res.status(403).json({
                success: false,
                message:
                    'You are not part of this Plaza conversation.'
            });
        }

        const directoryChat = currentConversation.conversationType === 'directory_dm';
        const reply = {
            authorId: viewer.id,
            authorName: directoryChat ? publicPlazaSenderName(viewer) : viewer.name,
            authorEmail: directoryChat ? '' : viewer.email,
            text,
            type: directoryChat ? 'message' : sanitizeText(req.body?.type || 'message'),
            createdAt:
                new Date().toISOString(),
            updatedAt:
                new Date().toISOString()
        };

        const conversation =
            await businessRepo
                .addConversationReply(
                    conversationId,
                    reply,
                    [...viewerKeys(viewer)]
                );

        await publishSavedPlazaConversation(conversation);

        await notifySavedPlazaReplyRecipients(
            conversation,
            viewer
        );

        return res.status(201).json({
            success: true,
            source: 'supabase',
            conversation,
            reply: conversation.messages?.[conversation.messages.length - 1] || reply
        });
    } catch (error) {
        console.error('plazaBusinessMessagesSupabaseLite.createConversationReply error:', error);

        return res.status(Number(error?.statusCode) || 500).json({
            success: false,
            source: 'supabase',
            message: error?.message || 'Failed to create Plaza conversation reply.'
        });
    }
};

exports.reportConversation = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);
        const conversationId = sanitizeText(req.params?.id);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        if (!conversationId) {
            return res.status(400).json({
                success: false,
                message: 'Conversation id is required.'
            });
        }

        const conversation =
            await businessRepo
                .getConversationById(
                    conversationId
                );

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message:
                    'Plaza conversation not found.'
            });
        }

        if (
            !conversationBelongsToViewer(
                conversation,
                viewer
            )
        ) {
            return res.status(403).json({
                success: false,
                message:
                    'You cannot report a Plaza conversation you are not part of.'
            });
        }

        const otherPartyIds =
            getConversationOtherPartyIds(
                conversation,
                viewer
            );

        const requestedReportedUserId =
            sanitizeText(
                req.body?.reportedUserId ||
                req.body?.targetUserId ||
                ''
            );

        if (
            requestedReportedUserId &&
            !otherPartyIds.includes(
                requestedReportedUserId
            )
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Reported user is not part of this Plaza conversation.'
            });
        }

        const reportedUserId =
            requestedReportedUserId ||
            otherPartyIds[0] ||
            '';

        if (!sanitizeText(req.body?.reason || req.body?.category)) {
            return res.status(400).json({ success: false, message: 'Add a reason first.' });
        }
        const report =
            await businessRepo.createReport({
                conversationId,
                reportedUserId,
                reporterId:
                    viewer.id,
                reporterName:
                    viewer.name,
                reporterEmail:
                    viewer.email,
                reason:
                    clampText(
                        req.body?.reason ||
                        req.body?.category ||
                        'Report',
                        180
                    ),
                details:
                    clampText(
                        req.body?.details ||
                        req.body?.description ||
                        req.body?.message ||
                        '',
                        1600
                    ),
                status:
                    'pending_review',
                reviewStatus:
                    'pending_review',
                createdAt:
                    new Date()
                        .toISOString(),
                updatedAt:
                    new Date()
                        .toISOString()
            });

        return res.status(201).json({
            success: true,
            source: 'supabase',
            report
        });
    } catch (error) {
        console.error('plazaBusinessMessagesSupabaseLite.reportConversation error:', error);

        return res.status(500).json({
            success: false,
            source: 'supabase',
            message: error?.message || 'Failed to report Plaza conversation.'
        });
    }
};

exports.closeConversation = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);
        const conversationId = sanitizeText(req.params?.id);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        if (!conversationId) {
            return res.status(400).json({
                success: false,
                message: 'Conversation id is required.'
            });
        }

        const currentConversation =
            await businessRepo
                .getConversationById(
                    conversationId
                );

        if (!currentConversation) {
            return res.status(404).json({
                success: false,
                message:
                    'Plaza conversation not found.'
            });
        }

        if (
            !conversationBelongsToViewer(
                currentConversation,
                viewer
            )
        ) {
            return res.status(403).json({
                success: false,
                message:
                    'You cannot close a Plaza conversation you are not part of.'
            });
        }

        await businessRepo.assertBusinessDeliveryAllowed(currentConversation, [...viewerKeys(viewer)]);
        const conversation =
            await businessRepo
                .closeConversation(
                    conversationId,
                    {
                        closedBy:
                            viewer.id,
                        closedByName:
                            viewer.name,
                        closedAt:
                            new Date()
                                .toISOString()
                    }
                );

        await publishSavedPlazaConversation(conversation);

        return res.json({
            success: true,
            source: 'supabase',
            conversation
        });
    } catch (error) {
        console.error('plazaBusinessMessagesSupabaseLite.closeConversation error:', error);

        return res.status(Number(error?.statusCode) || 500).json({
            success: false,
            source: 'supabase',
            message: error?.message || 'Failed to close Plaza conversation.'
        });
    }
};

exports.blockConversationParticipant = async (req, res) => {
    try {
        const viewer = getViewerFromRequest(req);
        const conversationId = sanitizeText(req.params?.id);

        if (!viewer.id) {
            return res.status(401).json({
                success: false,
                message: 'Missing authenticated user.'
            });
        }

        if (!conversationId) {
            return res.status(400).json({
                success: false,
                message: 'Conversation id is required.'
            });
        }

        const conversation =
            await businessRepo
                .getConversationById(
                    conversationId
                );

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message:
                    'Plaza conversation not found.'
            });
        }

        if (
            !conversationBelongsToViewer(
                conversation,
                viewer
            )
        ) {
            return res.status(403).json({
                success: false,
                message:
                    'You cannot block from a Plaza conversation you are not part of.'
            });
        }

        const otherPartyIds =
            getConversationOtherPartyIds(
                conversation,
                viewer
            );

        const requestedBlockedUserId =
            sanitizeText(
                req.body?.blockedUserId ||
                req.body?.targetUserId ||
                ''
            );

        const blockedUserId =
            requestedBlockedUserId ||
            otherPartyIds[0] ||
            '';

        if (!blockedUserId) {
            return res.status(400).json({
                success: false,
                message:
                    'Blocked user id is required.'
            });
        }

        if (
            !otherPartyIds.includes(
                blockedUserId
            )
        ) {
            return res.status(400).json({
                success: false,
                message:
                    'Blocked user is not part of this Plaza conversation.'
            });
        }

        const block = await businessRepo.createBlock({
            id: `business_block_${viewer.id}__${blockedUserId}`,
            blockerId: viewer.id,
            blockedUserId,
            blockerName: viewer.name,
            blockedUserName: sanitizeText(req.body?.blockedUserName || ''),
            reason: clampText(req.body?.reason || 'Blocked from Plaza business chat.', 1000),
            status: 'active',
            reviewStatus: 'active',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        });

        let closedConversation = conversation;
        try {
            closedConversation = await businessRepo.closeConversation(conversationId, {
                closedBy: viewer.id,
                closedByName: viewer.name,
                closedReason: 'blocked',
                closedAt: new Date().toISOString()
            });
        } catch (error) {
            console.warn('Conversation close after block skipped:', error?.message || error);
        }

        await publishSavedPlazaConversation(
            closedConversation
        );

        return res.status(201).json({
            success: true,
            source: 'supabase',
            block,
            conversation: closedConversation
        });
    } catch (error) {
        console.error('plazaBusinessMessagesSupabaseLite.blockConversationParticipant error:', error);

        return res.status(500).json({
            success: false,
            source: 'supabase',
            message: error?.message || 'Failed to block Plaza conversation participant.'
        });
    }
};

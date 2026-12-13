const { createHash } = require('node:crypto');
const realtimeRepo = require('../repositories/realtimeSupabaseRepo');

const NOTICE = {
    'member-connection': { title: 'New Plaza connection request', body: 'A member sent you a connection request from the Plaza Directory.', target: 'plaza-directory-request' },
    'request-status': { title: 'Plaza request updated', body: 'The status of your Plaza request changed.', target: 'plaza-requests' },
    'meetup-status': { title: 'Plaza meetup updated', body: 'The Patron review for your Plaza meetup changed.', target: 'plaza-meetups' },
    'patron-assignment': { title: 'New routed Plaza request', body: 'A Plaza request was assigned to you.', target: 'plaza-patron-desk' }
};

const clean = (value) => String(value || '').trim();

async function notifyPlazaInteraction({ kind, id, recipient, actor, version, state } = {}) {
    if (!Object.hasOwn(NOTICE, kind)) return null;
    const requestId = clean(id);
    const userId = clean(recipient);
    if (!requestId || !userId || [clean(actor?.id), clean(actor?.firebaseUid)].includes(userId)) return null;

    try {
        if (kind === 'patron-assignment') {
            const patronRepo = require('../repositories/plazaPatronSupabaseRepo');
            const patron = await patronRepo.getApplicationForUser({ id: userId });
            if (clean(patron?.status || patron?.reviewStatus).toLowerCase() !== 'approved' ||
                ![clean(patron?.userId), clean(patron?.firebaseUid)].includes(userId)) return null;
        }

        const digest = createHash('sha256')
            .update(JSON.stringify([kind, requestId, userId, clean(version), clean(state).toLowerCase()]))
            .digest('hex');
        return await realtimeRepo.createNotification({
            ...NOTICE[kind],
            notificationId: 'plaza_' + digest,
            notificationType: 'plaza-' + kind,
            source: 'plaza',
            userId,
            targetId: requestId,
            avatarStr: 'P'
        });
    } catch (error) {
        console.warn('Plaza notification could not be persisted:', kind, error?.code || error?.name);
        return null;
    }
}

module.exports = { notifyPlazaInteraction };

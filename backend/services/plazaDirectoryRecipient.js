const directoryRepo = require('../repositories/plazaDirectoryRegionsSupabaseRepo');
const usersRepo = require('../repositories/yhuUsersSupabaseRepo');
const businessRepo = require('../repositories/plazaBusinessMessagesSupabaseRepo');

const clean = value => String(value ?? '').trim();
const fail = (status, message) => Object.assign(new Error(message), { statusCode: status });

async function resolvePlazaDirectoryRecipient(directoryId, viewer) {
    const profile = await directoryRepo.getDirectoryProfileById(directoryId);
    const userId = clean(profile?.userId);
    if (!userId) throw fail(404, 'This Plaza Directory member is unavailable.');

    const viewerIds = [viewer.id, viewer.firebaseUid].map(clean).filter(Boolean);
    if ([userId, clean(profile.firebaseUid)].some(id => viewerIds.includes(id))) {
        throw fail(400, 'You cannot contact yourself in Plaza.');
    }

    const account = await usersRepo.getByUid(userId);
    const status = clean(account?.account_status || account?.status).toLowerCase().replace(/\s+/g, '_');
    if (!account || ['true', '1', 'yes'].includes(clean(account.is_deleted).toLowerCase()) ||
        ['deleted', 'disabled', 'deactivated', 'removed', 'archived', 'banned', 'suspended', 'blocked'].includes(status)) {
        throw fail(404, 'This Plaza Directory member is unavailable.');
    }

    const division = clean(profile.division).toLowerCase();
    if (!['federation', 'both'].includes(division)) {
        await businessRepo.assertBusinessDeliveryAllowed({ participantIds: [...viewerIds, userId] }, viewerIds);
    }
    return { ...profile, userId, division };
}

module.exports = { resolvePlazaDirectoryRecipient };

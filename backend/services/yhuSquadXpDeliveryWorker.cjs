'use strict';

const { randomUUID } = require('node:crypto');

const MISSION_TYPES = Object.freeze({
    plaza_opportunity_approved: 'plaza_opportunities',
    federation_deal_room_approved: 'federation_deal_rooms'
});
const TERMINAL_INELIGIBLE = new Set([
    'division_access_required',
    'no_active_squad',
    'division_event_precedes_squad_membership',
    'no_matching_active_squad_mission'
]);

function withDeadline(operation, timeoutMs) {
    const controller = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => {
            reject(new Error('Squad XP delivery timed out.'));
            controller.abort();
        }, timeoutMs);
    });
    return Promise.race([Promise.resolve().then(() => operation(controller.signal)), deadline])
        .finally(() => clearTimeout(timer));
}

function classifyDelivery(result) {
    if (!result) return { outcome: 'retry', detail: 'missing_award_result' };
    if (TERMINAL_INELIGIBLE.has(result.reason)) {
        return { outcome: 'ignored', detail: result.reason };
    }
    if (result.reason === 'squad_mission_progress_failed') {
        return { outcome: 'retry', detail: 'award_store_unavailable' };
    }
    if (result.completionDelivery?.deliveries?.some(item => item.error || item.notificationFailures?.length)) {
        return { outcome: 'retry', detail: 'completion_delivery_incomplete' };
    }
    if (result.created === true || result.duplicate === true || result.applied === true) {
        return { outcome: 'done', detail: 'award_processed' };
    }
    return { outcome: 'retry', detail: 'unconfirmed_award_result' };
}

function createSquadXpDeliveryWorker({ client, award, logger = console, timeoutMs = 12000, batchSize = 4, makeLease = randomUUID } = {}) {
    let running = false;
    let claimUnavailable = false;

    const rpc = (name, args) => withDeadline(async signal => {
        const { data, error } = await client.rpc(name, args).abortSignal(signal);
        if (error) throw Object.assign(new Error('Squad XP delivery storage unavailable.'), { code: error.code });
        return data;
    }, timeoutMs);

    async function drain() {
        if (running) return { claimed: 0 };
        running = true;
        try {
            const lease = makeLease();
            let jobs;
            try {
                jobs = await rpc('yhu_claim_squad_xp_delivery_v1', { p_lease: lease, p_limit: batchSize });
                claimUnavailable = false;
            } catch (error) {
                if (!claimUnavailable) logger.warn('[squad-xp-delivery] queue unavailable', error?.code || 'unavailable');
                claimUnavailable = true;
                return { claimed: 0 };
            }
            if (!Array.isArray(jobs)) return { claimed: 0 };
            for (const job of jobs) {
                const missionType = MISSION_TYPES[job.event_type];
                let completion;
                if (!missionType || !job.owner_uid || !job.source_id || !Number.isFinite(Date.parse(job.event_at))) {
                    completion = { outcome: 'failed', detail: 'invalid_verified_event' };
                } else {
                    try {
                        // The existing ledger call cannot be physically aborted; a late
                        // completion or reclaimed lease reuses the same event/reward and notice IDs.
                        completion = classifyDelivery(await withDeadline(() => award({
                            missionType,
                            eventType: job.event_type,
                            ownerUid: job.owner_uid,
                            sourceId: job.source_id,
                            eventAt: job.event_at
                        }), timeoutMs));
                    } catch {
                        completion = { outcome: 'retry', detail: 'award_unavailable' };
                    }
                }

                try {
                    const state = await rpc('yhu_settle_squad_xp_delivery_v1', {
                        p_id: job.id,
                        p_lease: lease,
                        p_outcome: completion.outcome,
                        p_detail: completion.detail
                    });
                    if (state === 'failed') logger.warn('[squad-xp-delivery] event needs operational review');
                } catch {
                    // An expired lease is automatically due again. The reward path is idempotent.
                    logger.warn('[squad-xp-delivery] could not confirm event result');
                }
            }
            return { claimed: jobs.length };
        } finally {
            running = false;
        }
    }

    return { drain };
}

module.exports = { createSquadXpDeliveryWorker };

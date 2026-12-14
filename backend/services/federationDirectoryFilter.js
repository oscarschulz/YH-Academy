const { createHash } = require('node:crypto');
const hiddenTrialDigests = require('../config/federationDirectoryHiddenTrials.json');

// This suppression applies only to Federation Directory cards, not to user
// identity, access approval, discovery elsewhere, or account data. To restore
// an archived card, remove its canonical ID digest from the JSON configuration.
function buildFederationDirectoryFilter(digests = hiddenTrialDigests) {
    const hidden = new Set(digests);
    return ({ uid, user } = {}) => {
        if (user?.hasFederationAccess !== true) return false;
        if (!uid || !hidden.size) return true;
        return !hidden.has(createHash('sha256').update(uid, 'utf8').digest('hex'));
    };
}

module.exports = { buildFederationDirectoryFilter };

const PREFIX = 'academy-feed-counts:';
const WATCH = 'academyFeed:watchCounts';
const CHANGE = 'academyFeed:countsChanged';

function normalizeFeedPostIds(input, limit = 50) {
    const values = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
    return [...new Set(values.filter(id => typeof id === 'string').map(id => id.trim())
        .filter(id => /^[a-zA-Z0-9_.:-]{1,120}$/.test(id)))].slice(0, limit);
}

function attachFeedCountWatch(socket, authorize) {
    let generation = 0;
    let lastWatch = 0;
    socket.on(WATCH, async input => {
        const now = Date.now();
        if (now - lastWatch < 400) return;
        lastWatch = now;
        const version = ++generation;
        for (const room of socket.rooms) if (room.startsWith(PREFIX)) socket.leave(room);
        const requested = normalizeFeedPostIds(input, 200);
        if (!requested.length || !socket.user?.id) return;
        try {
            const allowed = new Set(await authorize(socket.user.id, requested));
            if (version !== generation || !socket.connected) return;
            for (const id of requested) if (allowed.has(id)) socket.join(PREFIX + id);
            socket.emit(CHANGE);
        } catch { /* Keep the HTTP reconciliation path available. */ }
    });
}

function signalFeedCountChange(io, postId) {
    const [id] = normalizeFeedPostIds([postId]);
    if (id) io.to(PREFIX + id).emit(CHANGE, id);
}

module.exports = { attachFeedCountWatch, signalFeedCountChange, normalizeFeedPostIds };

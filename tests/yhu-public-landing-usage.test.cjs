const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../backend/repositories/publicLandingEventsRepo.js'), 'utf8');

function fixture(memberRows) {
    let now = Date.parse('2026-12-12T05:24:00Z'), queries = 0, firebaseReads = 0, fail = false;
    const mod = { exports: {} };
    const supabase = {
        from(table) {
            return {
                select(columns) {
                    if (table === 'yhu_public_landing_events') {
                        assert.equal(columns, '*');
                        return { or: () => ({ order: () => ({ limit: async () => ({ data: [] }) }) }) };
                    }
                    assert.equal(table, 'yhu_users');
                    assert.equal(columns, 'country,account_status');
                    return {
                        eq(column, value) {
                            assert.equal(column, 'is_deleted');
                            assert.equal(value, false);
                            return {
                                or(filter) {
                                    assert.equal(filter, 'public_meta->>isVerified.eq.true,raw_data->>isVerified.eq.true');
                                    return { order: () => ({
                                        async range(first, last) {
                                            queries++;
                                            if (fail) return { error: { message: 'fixture unavailable' } };
                                            return { data: memberRows.slice(first, last + 1) };
                                        }
                                    }) };
                                }
                            };
                        }
                    };
                }
            };
        }
    };
    vm.runInNewContext(source, {
        module: mod,
        require(id) {
            if (id.endsWith('/firebaseAdmin')) return { firestore: { collection: () => ({
                where() { firebaseReads++; throw Error('Unexpected Firebase scan'); },
                doc() { firebaseReads++; throw Error('Unexpected Firebase read'); },
            }) } };
            if (id.endsWith('/supabaseAdmin')) return { yhuSupabaseAdmin: supabase };
            if (id.endsWith('/geocodingService')) return {};
            throw Error('Unexpected dependency');
        },
        console: { warn() {} },
        Date: class extends Date { static now() { return now; } },
    });
    return {
        snapshot: mod.exports.buildPublicLandingSnapshot,
        counts: () => [queries, firebaseReads],
        advance: ms => { now += ms; },
        fail: () => { fail = true; },
    };
}

test('landing snapshots coalesce mirror refreshes, paginate, and never scan Firestore', async () => {
    const fixtureRows = [
        ...Array.from({ length: 500 }, () => ({ country: 'Philippines', account_status: 'active' })),
        { country: 'Canada', account_status: 'active' },
        { country: 'Japan', account_status: 'disabled' },
    ];
    const f = fixture(fixtureRows);
    const results = await Promise.all([f.snapshot(), f.snapshot(), f.snapshot()]);
    for (const result of results) {
        assert.equal(result.source, 'supabase');
        assert.equal(result.stats.members, 501);
        assert.equal(result.stats.reach, 2);
        assert.equal(result.liveEvents.length, 0);
    }
    await f.snapshot();
    assert.deepEqual(f.counts(), [2, 0]);
    f.advance(5 * 60 * 1000 + 1);
    await f.snapshot();
    assert.deepEqual(f.counts(), [4, 0]);
});

test('mirror failure keeps last good numbers and backs off without touching Firestore', async () => {
    const f = fixture([{ country: 'Philippines', account_status: 'active' }]);
    assert.equal((await f.snapshot()).stats.members, 1);
    f.advance(5 * 60 * 1000 + 1);
    f.fail();
    const snapshot = await f.snapshot();
    assert.equal(snapshot.source, 'supabase');
    assert.equal(snapshot.stats.members, 1);
    await f.snapshot();
    assert.deepEqual(f.counts(), [2, 0]);
    f.advance(60 * 1000 + 1);
    await f.snapshot();
    assert.deepEqual(f.counts(), [3, 0]);
});
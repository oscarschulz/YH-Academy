const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname, '..', 'routes', 'admin-auth-routes.js'), 'utf8');
const start = source.indexOf('function federationAdminLeadMatchConflict(');
const end = source.indexOf("apiRouter.post('/api/admin/federation/connection-requests/:requestId/deal-package'", start);
const editableStart = source.indexOf('async function getAdminFederationEditableRecord(');
const editableEnd = source.indexOf('/* END YHF_PHASE1_ADMIN_FEDERATION_RECORD_AUTHORITY_V1 */', editableStart);
assert.ok(start > 0 && end > start && editableStart > 0 && editableEnd > editableStart);

const pending = { requesterUid: 'buyer', requesterName: 'Test buyer', status: 'pending_admin_match', adminStatus: 'pending_review', paymentStatus: 'not_started' };

async function invoke({ legacy = pending, canonical = pending, currentLegacy = legacy, currentCanonical = canonical, lead = { federationReady: true }, owner = 'seller' } = {}) {
  let handler, writes = [], notifications = 0, leads = 0, transactions = 0, syncs = 0;
  let postWrite;
  const snap = data => ({ exists: !!data, id: 'req-1', data: () => data });
  const ref = { get: async () => snap(postWrite || legacy) };
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  runInNewContext(source.slice(editableStart, editableEnd) + '\n' + source.slice(start, end), {
    ADMIN_FEDERATION_COLLECTION_TYPES: { federationConnectionRequests: 'connection_request' },
    requireAdminSession() {},
    apiRouter: { post(_path, _auth, callback) { handler = callback; } },
    cleanText: value => String(value ?? '').trim(),
    adminFederationSourceData: row => row.data,
    adminFederationPreferSupabase: (_, supa) => !!supa,
    firestore: {
      collection(name) {
        assert.equal(name, 'federationConnectionRequests', 'must not read lead from Firestore');
        return { doc: () => ref };
      },
      async runTransaction(callback) {
        transactions++;
        return callback({
          get: async target => { assert.equal(target, ref); return snap(currentLegacy); },
          set: (target, data, options) => {
            assert.equal(target, ref);
            assert.equal(options.merge, true);
            writes.push(data);
            postWrite = { ...currentLegacy, ...data };
          }
        });
      }
    },
    federationConnectSupabaseRepo: {
      normalizeValue: data => data,
      getFederationRecord: async () => {
        const data = transactions ? currentCanonical : canonical;
        return data ? { data } : null;
      }
    },
    academyFirestoreRepo: { async getLeadMissionLeadById(uid, id) { assert.equal(uid, owner); assert.equal(id, 'lead-1'); leads++; return lead; } },
    Timestamp: { now: () => 'now' },
    buildAdminMatchedFederationOpportunitySnapshot: () => ({ id: 'opp-1', title: 'Test lead' }),
    createAdminBroadcastWithSupabaseSync: async () => {},
    mapAdminFederationConnectionRequestDoc: doc => doc.data(),
    syncAdminFederationConnectionRequestToSupabaseRecord: async () => { syncs++; },
    appendFederationConnectionRequestNotificationToRequester: async () => { notifications++; return true; }
  });
  await handler({ params: { requestId: 'req-1' }, body: { ownerUid: owner, leadId: 'lead-1' }, adminSession: { username: 'qa-admin' } }, res);
  return { res, writes, notifications, leads, transactions, syncs };
}

test('matches a new request and Supabase-only lead without legacy lookups', async () => {
  const result = await invoke({ legacy: null });
  assert.equal(result.res.statusCode, 200);
  assert.equal(result.res.body.request.status, 'matched');
  assert.equal(result.writes[0].leadPath, 'users/seller/academyLeadMissions/lead-1');
  assert.equal(result.writes[0].requesterUid, 'buyer');
  assert.equal(result.leads, 1);
  assert.equal(result.transactions, 1);
  assert.equal(result.notifications, 1);
  assert.equal(result.syncs, 1);
});

test('rejects paid, closed, priced, payment-in-progress and previously matched requests', async () => {
  for (const fields of [
    { status: 'paid' }, { status: 'closed' }, { status: 'pricing_sent' },
    { status: 'completed' }, { status: 'matched' }, { status: 'rejected' },
    { paymentStatus: 'checkout_started' }, { dealPackage: { paymentStatus: 'paid' } },
    { requestMode: 'approved_academy_lead' }, { leadId: 'already-linked' }
  ]) {
    const result = await invoke({ canonical: { ...pending, ...fields } });
    assert.equal(result.res.statusCode, 409, JSON.stringify(fields));
    assert.equal(result.writes.length + result.notifications + result.syncs, 0);
  }
});

test('rejects mismatched store snapshots and refuses own lead', async () => {
  const stale = await invoke({ legacy: { ...pending, status: 'paid' } });
  const own = await invoke({ owner: 'buyer' });
  for (const result of [stale, own]) {
    assert.equal(result.res.statusCode, 409);
    assert.equal(result.writes.length + result.notifications + result.syncs, 0);
  }
});

test('confirms an unpriced selected lead without allowing a substitution', async () => {
  const selected = { ...pending, requestMode: 'selected_lead', ownerUid: 'seller', leadId: 'lead-1' };
  assert.equal((await invoke({ legacy: selected, canonical: selected })).res.statusCode, 200);
  const swap = await invoke({ legacy: selected, canonical: selected, owner: 'another-seller' });
  assert.equal(swap.res.statusCode, 409);
  assert.equal(swap.writes.length + swap.notifications + swap.syncs, 0);
});

test('rechecks both stores after lead lookup and before matching', async () => {
  for (const fixture of [
    { currentLegacy: { ...pending, status: 'paid' } },
    { currentCanonical: { ...pending, status: 'closed' } }
  ]) {
    const result = await invoke(fixture);
    assert.equal(result.res.statusCode, 409);
    assert.equal(result.transactions, 1);
    assert.equal(result.writes.length + result.notifications + result.syncs, 0);
  }
});

test('does not match missing or unready leads', async () => {
  for (const [lead, code] of [[null, 404], [{ federationReady: false }, 403]]) {
    const result = await invoke({ lead });
    assert.equal(result.res.statusCode, code);
    assert.equal(result.writes.length + result.notifications + result.syncs, 0);
  }
});

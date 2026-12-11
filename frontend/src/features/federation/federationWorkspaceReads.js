const options = () => ({ method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(15000) })

export async function readFederationReferralOverview(request) {
  // /me already returns the same live snapshot as the dedicated referrals endpoint.
  const me = await request('/api/federation/me', options())
  if (!me || (me.canEnterFederation === true && !me.referrals)) {
    throw new Error('The Federation referral snapshot was not returned. Please retry.')
  }
  return me
}

export async function readFederationDirectory(request) {
  // Application status is enough for redaction; /me also computes the entire referral snapshot.
  const [access, directory] = await Promise.allSettled([
    request('/api/federation/application-status', options()),
    request('/api/federation/directory', options()),
  ])
  if (access.status === 'rejected') throw access.reason
  const me = access.value || {}
  if (directory.status === 'rejected') {
    if (directory.reason?.status === 403 && me.canEnterFederation !== true) return { me, members: [] }
    throw directory.reason
  }
  if (me.canEnterFederation !== true) return { me, members: [] }
  if (!Array.isArray(directory.value?.members)) throw new Error('The Federation Directory did not return a member list. Please retry.')
  return { me, members: directory.value.members }
}

// Keep authorization checks before starting protected detail reads.
// Referral totals already come from /me; do not request them twice.
const commandExtras = [
  [0, '/api/federation/directory'],
  [3, '/api/federation/deal-rooms'],
  [4, '/api/federation/influence?limit=50'],
  [5, '/api/federation/connect/opportunities'],
  [6, '/api/federation/connect/my-requests'],
]

export async function readFederationCommand(request, onCore = () => {}) {
  // The server independently protects /command. Overlap its read with /me,
  // but render nothing protected until both checks pass. Start extra reads after the core.
  const [access, core] = await Promise.allSettled([
    Promise.resolve().then(() => request('/api/federation/me', options())),
    Promise.resolve().then(() => request('/api/federation/command', options())),
  ])
  if (access.status === 'rejected') throw access.reason
  const me = access.value
  if (!me || typeof me !== 'object') throw new Error('Federation access could not be verified.')
  if (me.canEnterFederation !== true) return { me, settled: [] }
  if (core.status === 'rejected') throw core.reason

  const primary = core.value
  if (!primary?.command || typeof primary.command !== 'object' || Array.isArray(primary.command)) {
    throw new Error('Federation Command data could not be verified. Retry Command.')
  }

  const settled = []
  settled[1] = { status: 'fulfilled', value: primary }
  onCore({ me, settled: [...settled] })
  const extras = await Promise.allSettled(commandExtras.map(([, url]) =>
    Promise.resolve().then(() => request(url, options()))))
  extras.forEach((item, index) => { settled[commandExtras[index][0]] = item })
  return { me, settled }
}

export async function readFederationMyRequests(request, isApproved) {
  const me = await request('/api/federation/me', options())
  if (!me || typeof me !== 'object') throw new Error('Federation access could not be verified.')
  if (!isApproved(me)) return { me, requests: [] }
  const result = await request('/api/federation/connect/my-requests', options())
  if (!Array.isArray(result?.requests)) throw new Error('Federation requests could not be verified. Please retry.')
  return { me, requests: result.requests }
}

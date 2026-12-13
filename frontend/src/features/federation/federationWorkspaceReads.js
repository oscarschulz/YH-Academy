const options = (timeout = 15000) => ({ method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(timeout) })

const REFERRALS_URL = '/api/federation/referrals'

const ACCESS_URL = '/api/federation/me?includeReferrals=0'

export async function readFederationAccess(request) {
  const me = await request(ACCESS_URL, options())
  if (typeof me?.canEnterFederation !== 'boolean') {
    throw new Error('Federation access could not be verified. Please retry.')
  }
  return me
}

export async function readFederationReferralOverview(request) {
  const [access, detail] = await Promise.allSettled([
    readFederationAccess(request),
    request(REFERRALS_URL, options()),
  ])
  if (access.status === 'rejected') throw access.reason
  const me = access.value
  if (!me.canEnterFederation) return me
  if (detail.status === 'rejected') throw detail.reason
  if (!detail.value?.referrals || !Array.isArray(detail.value.referrals.recent)) {
    throw new Error('The Federation referral snapshot was not returned. Please retry.')
  }
  return { ...me, referrals: detail.value.referrals }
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
// Referral details are optional, not a dependency of membership or Command.
const commandExtras = [
  [0, '/api/federation/directory'],
  [2, REFERRALS_URL],
  [3, '/api/federation/deal-rooms'],
  [4, '/api/federation/influence?limit=50'],
  [5, '/api/federation/connect/opportunities'],
  [6, '/api/federation/connect/my-requests'],
]

// Federation Command's optional referrals read can briefly fail on entry.
// Retry only temporary GET failures once; keep denied or persistently failed sections visible.
async function readCommandExtra(request, url) {
  try {
    return await request(url, options())
  } catch (error) {
    const status = Number(error?.status || error?.statusCode || 0)
    const transient = [408, 500, 502, 503, 504].includes(status) ||
      (!status && ['TypeError', 'NetworkError', 'TimeoutError'].includes(error?.name))
    if (url !== REFERRALS_URL || !transient) throw error
    await new Promise(resolve => setTimeout(resolve, 350))
    return request(url, options(5000))
  }
}

export async function readFederationCommand(request, onCore = () => {}) {
  // The server independently protects /command. Overlap its read with /me,
  // but render nothing protected until both checks pass. Start extra reads after the core.
  const [access, core] = await Promise.allSettled([
    readFederationAccess(request),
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
    Promise.resolve().then(() => readCommandExtra(request, url))))
  extras.forEach((item, index) => { settled[commandExtras[index][0]] = item })
  return { me, settled }
}

export async function readFederationMyRequests(request, isApproved = me => me.canEnterFederation) {
  const [access, detail] = await Promise.allSettled([
    readFederationAccess(request),
    request('/api/federation/connect/my-requests', options()),
  ])
  if (access.status === 'rejected') throw access.reason
  const me = access.value
  if (!isApproved(me)) return { me, requests: [] }
  if (detail.status === 'rejected') throw detail.reason
  if (!Array.isArray(detail.value?.requests)) throw new Error('Federation requests could not be verified. Please retry.')
  return { me, requests: detail.value.requests }
}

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

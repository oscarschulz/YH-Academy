const REVIEW_DIVISIONS = new Map([
  ['academyApplication', 'academy'],
  ['plazaApplication', 'plazas'],
  ['federationApplication', 'federation'],
])

// An authenticated push tells the dashboard to recheck, never to grant access.
export function applicationReviewDivision(raw, authority) {
  if (authority !== 'member-system' || raw?.notificationType !== 'application-review') return ''
  return REVIEW_DIVISIONS.get(raw.applicationField) || ''
}

const statusLabels = { approved: 'Approved', rejected: 'Rejected', waitlisted: 'Waitlisted', 'under review': 'Under Review', new: 'New' }

export const applicationStatusKey = value => String(value ?? '').trim().toLowerCase()
export const applicationStatusLabel = value => statusLabels[applicationStatusKey(value)] || value || 'Under Review'

// Keep open applications first, and preserve newest-first submission chronology in each group.
export function sortApplicationQueue(applications) {
  return [...applications].sort((a, b) =>
    Number(applicationStatusKey(a.status) === 'approved') - Number(applicationStatusKey(b.status) === 'approved') ||
    (Date.parse(b.submittedAt) || 0) - (Date.parse(a.submittedAt) || 0)
  )
}

// Only accept the exact application's server-confirmed decision. Never infer a
// successful approval from the button click or from an unrelated response.
export function confirmedApplicationReview(application, id, expected) {
  if (!application || String(application.id ?? '').trim() !== String(id) ||
      applicationStatusKey(application.status) !== expected) return null
  return { id: String(id), status: applicationStatusLabel(application.status) }
}

export function applyConfirmedApplicationReview(applications, reviewed) {
  if (!reviewed || !Array.isArray(applications)) return applications
  return applications.map(app => String(app.id ?? '').trim() === reviewed.id
    ? { ...app, status: reviewed.status }
    : app)
}
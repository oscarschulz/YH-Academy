import { NETWORK_INDUSTRIES, normalizeContact } from './contactsUtils.js'

export function createNetworkProgress(result) {
  if (!Array.isArray(result?.internalContacts) || !Array.isArray(result?.externalContacts)) {
    throw new Error('Saved contacts were not returned. Please try again.')
  }
  const contacts = [...result.internalContacts.map(item => normalizeContact(item, "internal")),
    ...result.externalContacts.map(item => normalizeContact(item, "external"))]
    .filter(contact => !["archived", "deleted", "inactive"].includes(contact.status))
  const categories = new Map(NETWORK_INDUSTRIES.map(item => [item.id, new Set()]))
  let uncategorized = 0
  for (const contact of contacts) {
    // Company-only prospects do not establish that a contact was saved.
    if (!contact.fullName && !contact.email && !contact.phone) continue
    const category = categories.get(contact.networkIndustry)
    if (!category) { uncategorized++; continue }
    const phone = contact.phone.replace(/\D/g, "")
    const key = contact.email ? `email:${contact.email}` : phone ? `phone:${phone}` : `id:${contact.contactType}:${contact.id}`
    if (contact.email || phone || contact.id) category.add(key)
  }
  const industries = NETWORK_INDUSTRIES.map(item => ({ ...item, contacts: categories.get(item.id).size }))
  return { industries, covered: industries.filter(item => item.contacts > 0).length, uncategorized }
}

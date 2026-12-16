import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient.js'

export const PLAZA_DIRECTORY_FIRST_PAGE = '/api/plaza/directory?limit=80'

// Only first pages of shared Plaza listings are reusable. Never retain chats,
// requests, application status, or any other protected response here.
const reusableListings = new Map([
  ['/api/plaza/regions?limit=80', 'regions'],
  [PLAZA_DIRECTORY_FIRST_PAGE, 'directory'],
  ['/api/plaza/opportunities?limit=80', 'opportunities'],
  ['/api/plaza/meetups?limit=120', 'meetups'],
])
const PAGE_TTL_MS = 15_000
const requestOptions = { method: 'GET', cache: 'no-store' }

export function createPlazaListingReader({
  request = apiFetch,
  getToken = getStoredAuthToken,
  now = Date.now,
} = {}) {
  let session = ''
  const entries = new Map()

  function syncSession() {
    const current = getToken()
    if (current !== session) {
      entries.clear()
      session = current
    }
    return current
  }

  function invalidate(field) {
    syncSession()
    for (const [url, category] of reusableListings) {
      if (category === field) entries.delete(url)
    }
  }

  async function read(url, { fresh = false } = {}) {
    const token = syncSession()
    const field = reusableListings.get(url)
    if (!token || !field) return request(url, requestOptions)

    const existing = entries.get(url)
    if (!fresh && existing) {
      if (existing.pending) return existing.pending
      if (existing.expiresAt > now()) return existing.data
    }

    const entry = {}
    entries.set(url, entry)
    entry.pending = (async () => {
      try {
        const data = await request(url, requestOptions)
        if (syncSession() !== token) throw new Error('Plaza session changed.')
        if (!Array.isArray(data?.[field])) throw new Error('Unexpected Plaza listing response.')
        if (entries.get(url) === entry) {
          entry.data = data
          entry.expiresAt = now() + PAGE_TTL_MS
        }
        return data
      } catch (error) {
        if (entries.get(url) === entry) entries.delete(url)
        if ([401, 403, 410].includes(error?.status) && syncSession() === token) {
          entries.clear()
        }
        throw error
      } finally {
        entry.pending = null
      }
    })()
    return entry.pending
  }

  return { read, invalidate }
}

export const { read: readPlazaListing, invalidate: invalidatePlazaListing } = createPlazaListingReader()

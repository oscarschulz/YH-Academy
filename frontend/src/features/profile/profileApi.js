import { apiFetch, getStoredAuthToken } from '../../services/api/apiClient'
import { clean, getStoredToken } from './profileUtils'
export async function uploadProfileAsset(
  file,
  kind,
) {
  if (!file) return ''

  const token =
    getStoredToken()

  const normalizedKind =
    kind === 'cover'
      ? 'cover'
      : 'avatar'

  const mimeType =
    clean(file.type) ||
    'image/jpeg'

  const safeName =
    `${normalizedKind}-${clean(
      file.name ||
        `${normalizedKind}.jpg`,
    )
      .replace(
        /[^\w.-]+/g,
        '-',
      )
      .slice(0, 90)}`

  const response =
    await fetch(
      '/api/academy/profile/uploads',
      {
        method: 'POST',
        credentials:
          'include',

        headers: {
          ...(token
            ? {
                Authorization:
                  `Bearer ${token}`,
              }
            : {}),

          'Content-Type':
            mimeType,

          'X-File-Name':
            encodeURIComponent(
              safeName,
            ),

          'X-File-Mime':
            mimeType,

          'X-Asset-Kind':
            normalizedKind,
        },

        body: file,
      },
    )

  const contentType =
    clean(
      response.headers.get(
        'content-type',
      ),
    ).toLowerCase()

  const result =
    contentType.includes(
      'application/json',
    )
      ? await response
          .json()
          .catch(() => ({}))
      : {
          success: false,
          message:
            await response
              .text()
              .catch(
                () =>
                  'Upload failed.',
              ),
        }

  if (
    !response.ok ||
    result?.success ===
      false ||
    !result?.media?.url
  ) {
    throw new Error(
      result?.message ||
        'Failed to upload profile image.',
    )
  }

  return clean(
    result.media.url,
  )
}

// Share pending own-profile reads between the header and Profile page. Never reuse them across sessions.
const ownProfileRequests = new Map()

export function clearOwnProfileRequests() { ownProfileRequests.clear() }

export function readOwnProfile(source) {
  const session = getStoredAuthToken()
  const existing = ownProfileRequests.get(source)
  if (session && existing?.session === session) return existing.promise
  const promise = apiFetch(source === 'academy' ? '/api/academy/profile' : '/api/universe/profile', {
    method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(12000),
  })
  if (!session) return promise
  const active = { session, promise }
  ownProfileRequests.set(source, active)
  const release = () => { if (ownProfileRequests.get(source) === active) ownProfileRequests.delete(source) }
  void promise.then(release, release)
  return promise
}

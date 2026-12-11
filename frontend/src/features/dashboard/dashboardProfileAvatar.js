import { normalizeAcademyInboxAvatar } from '../academy/academyInboxAvatar.js'

// This exact YH artwork also exists as a member upload, so a URL denylist
// alone can't distinguish it from a portrait. Fingerprint content, not an
// account, filename, or all small images. Only the header display is affected.
const REUPLOADED_BRAND_SHA256 = '6eec3d3166923ace8788cfcf8f0e8da40dcfaa8c473fb6aeb603abbe3bc0e7d7'

export async function isReuploadedDashboardBrand(image, runtime = globalThis) {
  if (image.naturalWidth !== 79 || image.naturalHeight !== 94 || !runtime.crypto?.subtle) return false
  try {
    const origin = runtime.location.origin
    const url = new URL(image.currentSrc || image.src, origin)
    // No secondary requests to external photo hosts.
    if (url.origin !== origin || !url.pathname.startsWith('/uploads/')) return false
    const response = await runtime.fetch(url.href, {
      credentials: 'same-origin',
      cache: 'force-cache',
      redirect: 'error',
      signal: AbortSignal.timeout(1800),
    })
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return false
    const content = await response.arrayBuffer()
    if (content.byteLength !== 3325) return false
    const digest = await runtime.crypto.subtle.digest('SHA-256', content)
    const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    return hex === REUPLOADED_BRAND_SHA256
  } catch {
    return false
  }
}

const PROFILE_PHOTO_KEYS = [
  'avatar', 'avatarUrl', 'avatar_url', 'profile_photo', 'profilePhoto', 'profile_picture',
  'profilePicture', 'photo_url', 'photoURL', 'image_url_avatar',
]

function sources(profile) {
  return [...new Set(PROFILE_PHOTO_KEYS.map(key =>
    normalizeAcademyInboxAvatar(profile?.[key])
  ).filter(Boolean))]
}

export function dashboardProfileAvatarSources(academy, universe) {
  // A confirmed removal outranks every cache/legacy alias, even if it has an old URL.
  if (academy?.profile_avatar_removed === true || academy?.profileAvatarRemoved === true) return []
  const ownSources = sources(academy)
  if (ownSources.length) return ownSources
  if (universe?.profile_avatar_removed === true || universe?.profileAvatarRemoved === true) return []
  return sources(universe)
}

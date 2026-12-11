const LOCAL_AVATAR_BASE = 'https://academy-avatar.invalid'
const BRAND_PLACEHOLDER_PATHS = new Set([
  '/images/logo.png', '/images/logo.avif', '/images/newlogojpg.jpg',
  '/pwa/yhu-gold-64.png', '/pwa/yhu-gold-192.png', '/pwa/yhu-gold-512.png',
])

function isBrandPlaceholder(url) {
  const isFirstParty = url.origin === LOCAL_AVATAR_BASE ||
    ['younghustlersuniverse.com', 'www.younghustlersuniverse.com'].includes(url.hostname)
  return isFirstParty && BRAND_PLACEHOLDER_PATHS.has(url.pathname.toLowerCase())
}

export function normalizeAcademyInboxAvatar(value) {
  if (typeof value !== 'string') return ''
  const source = value.trim()
  if (!source || /[\u0000-\u001F\u007F\\]/.test(source)) return ''

  if (/^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z0-9+/]+=*$/i.test(source)) {
    return source
  }

  const candidate = source.startsWith('//') ? 'https:' + source : source
  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate)
      return parsed.username || parsed.password || isBrandPlaceholder(parsed) ? '' : parsed.href
    } catch {
      return ''
    }
  }

  // Old avatars are sometimes stored as site-root file paths with no leading slash.
  // Don't turn placeholders, schemes, or arbitrary route names into image requests.
  const relative = source.replace(/^\.\//, '').replace(/^\//, '')
  if (relative.includes(':') || !/^(?:uploads\/|img\/|images\/|assets\/|media\/)|\.(?:jpe?g|png|webp|gif|avif|svg|ico)(?:[?#]|$)/i.test(relative)) {
    return ''
  }
  try {
    const parsed = new URL('/' + relative, LOCAL_AVATAR_BASE)
    return parsed.origin === LOCAL_AVATAR_BASE && !isBrandPlaceholder(parsed)
      ? parsed.pathname + parsed.search + parsed.hash
      : ''
  } catch {
    return ''
  }
}

const AVATAR_SOURCE_KEYS = [
  'avatarUrl',
  'avatar_url',
  'avatar',
  'recipient_avatar',
  'recipientAvatar',
  'recipient_avatar_url',
  'recipientAvatarUrl',
]

export function academyInboxAvatarSources(room = {}) {
  return [...new Set(AVATAR_SOURCE_KEYS.map(key => normalizeAcademyInboxAvatar(room[key])).filter(Boolean))]
}

export function academyInboxAvatarPatchSources(room, currentSources) {
  // A partial room-state event updates unread/mute status without photo fields.
  // A supplied but empty field is different: it represents no longer having a photo.
  return AVATAR_SOURCE_KEYS.some(key => Object.hasOwn(room, key))
    ? academyInboxAvatarSources(room)
    : currentSources
}

const LOCAL_AVATAR_BASE = 'https://academy-avatar.invalid'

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
      return parsed.username || parsed.password ? '' : parsed.href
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
    return parsed.origin === LOCAL_AVATAR_BASE ? parsed.pathname + parsed.search + parsed.hash : ''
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

export function academyInboxAvatarInitials(name) {
  if (typeof name !== 'string' || /^(direct message|private group)$/i.test(name.trim())) return ''
  const initials = name.trim().split(/\s+/u).map(word => word.match(/[\p{L}\p{N}]/u)?.[0]).filter(Boolean)
  return initials.slice(0, 2).join('').toLocaleUpperCase()
}

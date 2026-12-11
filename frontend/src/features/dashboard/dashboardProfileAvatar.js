import { normalizeAcademyInboxAvatar } from '../academy/academyInboxAvatar.js'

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

import { normalizeAcademyInboxAvatar } from '../academy/academyInboxAvatar.js'

const avatarKeys = [
  'avatar', 'avatar_url', 'avatarUrl', 'profile_photo', 'profilePhoto',
  'photoURL', 'photo_url', 'profile_picture', 'profilePicture', 'image_url_avatar',
]

function avatarRemoved(profile) {
  return profile?.profile_avatar_removed === true || profile?.profileAvatarRemoved === true
}

export function selectProfileAvatar(academy, universe) {
  if (avatarRemoved(academy)) return ''
  for (const profile of [academy, universe]) {
    if (avatarRemoved(profile)) return ''
    for (const key of avatarKeys) {
      const avatar = normalizeAcademyInboxAvatar(profile?.[key])
      if (avatar) return avatar
    }
  }
  return ''
}

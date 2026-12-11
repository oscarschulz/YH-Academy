const value = input => String(input ?? '').trim()

export function isUsableProfileCover(width, height) {
  return Number.isFinite(width) && Number.isFinite(height) && height > 0 && width >= height
}

export function getProfilePostActions(post, profileId) {
  const id = value(post?.id)
  const author = value(post?.user_id || post?.userId || post?.author_id || post?.authorId)
  if (!id || post?.is_deleted === true || post?.owned_by_me === false ||
    (author && value(profileId) && author !== value(profileId))) return []
  if (post?.owned_by_me !== true && (!author || author !== value(profileId))) return []
  return [
    ...(post?.can_edit === false ? [] : ['edit']),
    ...(post?.can_delete === false ? [] : ['delete']),
  ]
}

export async function mutateProfilePost(request, action, post, profileId, draft) {
  if (!getProfilePostActions(post, profileId).includes(action)) throw new Error('Post action unavailable.')
  const endpoint = '/api/academy/feed/posts/' + encodeURIComponent(value(post.id))
  if (action === 'delete') {
    await request(endpoint, { method: 'DELETE' })
    return null
  }
  const body = value(draft)
  if (!body) throw new Error('Post cannot be empty.')
  const payload = await request(endpoint, { method: 'PATCH', body: JSON.stringify({ body }) })
  const updated = payload?.post
  return {
    body: typeof updated?.body === 'string' ? updated.body : body,
    ...(updated?.edited_at ? { edited_at: updated.edited_at } : {}),
  }
}

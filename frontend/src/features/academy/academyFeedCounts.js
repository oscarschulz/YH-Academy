export function feedPostIdsKey(posts, enabled) {
  if (!enabled) return ''
  return [...new Set(posts.map(post => String(post.id || post.postId || post._id || ''))
    .filter(id => /^[a-zA-Z0-9_.:-]{1,120}$/.test(id)))].join(',')
}

export function mergeFeedCounts(posts, counts) {
  if (!Array.isArray(counts) || !counts.length) return posts
  const byId = new Map(counts.map(count => [count.postId, count]))
  let changed = false
  const next = posts.map(post => {
    const count = byId.get(String(post.id || post.postId || post._id || ''))
    if (!count) return post
    const { likeCount, commentCount, shareCount, likedByMe } = count
    if (![likeCount, commentCount, shareCount].every(n => Number.isSafeInteger(n) && n >= 0) ||
        typeof likedByMe !== 'boolean') return post
    const oldLiked = post.liked === true || post.isLiked === true || post.likedByMe === true || post.liked_by_me === true
    if (post.likeCount === likeCount && post.commentCount === commentCount &&
        post.shareCount === shareCount && oldLiked === likedByMe) return post
    changed = true
    return { ...post, likeCount, like_count: likeCount, commentCount, comment_count: commentCount,
      shareCount, share_count: shareCount, liked: likedByMe, isLiked: likedByMe, likedByMe, liked_by_me: likedByMe }
  })
  return changed ? next : posts
}

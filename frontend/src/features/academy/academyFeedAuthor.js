const clean = value => String(value ?? '').trim()

export function feedAuthorRole(post = {}) {
  const role = clean(post.role_label || post.roleLabel || post.role)
  return /^academy member$/i.test(role) ? '' : role
}

export function feedPostDisplayBody(post = {}, body = '') {
  const share = post.share
  if (!share?.sourcePostId) return body
  const names = [share.author?.displayName, share.author?.display_name,
    share.author?.fullName, share.author?.full_name, share.author?.username].map(clean).filter(Boolean)
  const blocks = body.split(/\r?\n\r?\n/)
  // Only the old generated attribution (first paragraph or after one caption).
  const index = blocks.findIndex((line, i) => i < 2 &&
    names.some(name => line === 'Shared from ' + name + ' (Academy Member)'))
  if (index < 0) return body
  blocks[index] = blocks[index].slice(0, -' (Academy Member)'.length)
  return blocks.join('\n\n')
}

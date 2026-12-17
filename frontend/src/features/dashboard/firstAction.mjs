// In-memory handoff from signup verification, never a membership or permission grant.
let handoff = null
const MAX_AGE_MS = 120_000

export function rememberFirstAction(result, now = Date.now()) {
  const token = typeof result?.token === 'string' ? result.token.trim() : ''
  handoff = result?.success === true && token && (result.user?.id || result.user?.uid)
    ? { token, expiresAt: now + MAX_AGE_MS }
    : null
}

export function hasFirstAction(token, now = Date.now()) {
  return Boolean(token && handoff?.token === token && now < handoff.expiresAt)
}

export function consumeFirstAction(token, now = Date.now()) {
  const matched = hasFirstAction(token, now)
  handoff = null
  return matched
}

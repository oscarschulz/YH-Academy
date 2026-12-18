export const ACADEMY_LIVE_ROOM_MAX_AGE_MS = 24 * 60 * 60 * 1000

// Socket termination is authoritative; this also stops local media at TTL if the event was missed.
export function scheduleAcademyRoomExpiry(startedAt, onExpire, {
  now = Date.now, timers = window, visibility = document
} = {}) {
  if (!Number.isFinite(startedAt) || startedAt <= 0) return undefined
  const deadline = startedAt + ACADEMY_LIVE_ROOM_MAX_AGE_MS
  let stopped = false
  let timer

  function dispose() {
    stopped = true
    timers.clearTimeout(timer)
    visibility.removeEventListener('visibilitychange', check)
  }

  function check() {
    if (stopped) return
    timers.clearTimeout(timer)
    const remaining = deadline - now()
    if (remaining <= 0) {
      dispose()
      onExpire()
      return
    }
    timer = timers.setTimeout(check, Math.min(remaining, ACADEMY_LIVE_ROOM_MAX_AGE_MS))
  }

  visibility.addEventListener('visibilitychange', check)
  check()
  return dispose
}

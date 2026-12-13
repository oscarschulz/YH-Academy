export function profileUsername(value) {
  return String(value ?? '').trim().replace(/^@+/, '').toLowerCase()
}

export function isValidProfileUsername(value) {
  return /^[a-z0-9._-]{1,32}$/.test(value) && /[a-z0-9]/.test(value)
}

export async function readProfileUsernameAvailability(username, signal) {
  const response = await fetch('/api/registration/username', {
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || result?.success !== true || typeof result.available !== 'boolean') {
    throw new Error('Could not check username availability.')
  }
  return result.available
}

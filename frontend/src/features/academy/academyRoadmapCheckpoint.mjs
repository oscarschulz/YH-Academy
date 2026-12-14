
const DRAFT_PREFIX = 'yh_academy_roadmap_builder_draft_v1'
const clean = value => typeof value === 'string' ? value.trim() : ''
const browserStorage = () => globalThis.localStorage
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export function roadmapCheckpointKeys(mode, { id, email, username } = {}) {
  const oldIdentity = clean(email).toLowerCase() || clean(username).toLowerCase()
  const identity = clean(id) ? 'uid:' + clean(id) : oldIdentity ? 'handle:' + oldIdentity : ''
  const legacyOwner = oldIdentity.replace(/[^a-z0-9@._-]+/g, '_').slice(0, 160)
  return {
    current: identity ? DRAFT_PREFIX + ':checkpoint:' + encodeURIComponent(identity) + ':' + encodeURIComponent(mode) : '',
    legacy: legacyOwner ? DRAFT_PREFIX + ':' + legacyOwner : '',
  }
}

function parse(storage, key) {
  if (!key) return null
  try {
    return JSON.parse(storage().getItem(key))
  } catch {
    return null
  }
}

export function readRoadmapCheckpoint(keys, mode, storage = browserStorage) {
  const current = parse(storage, keys.current)
  if (current?.version === 2 && current.mode === mode && object(current.form)) {
    const phase = Number.isInteger(current.phase) && current.phase >= 1 && current.phase <= 5 ? current.phase : 1
    return { form: current.form, phase }
  }
  const legacy = parse(storage, keys.legacy)
  if (legacy?.version === 1 && legacy.mode === mode && object(legacy.form)) {
    return { form: legacy.form, phase: 1 }
  }
  return null
}

export function writeRoadmapCheckpoint(keys, mode, form, phase, storage = browserStorage) {
  if (!keys.current) return
  try {
    storage().setItem(keys.current, JSON.stringify({ version: 2, mode, form, phase, savedAt: new Date().toISOString() }))
  } catch { /* Optional browser storage. */ }
}

export function clearRoadmapCheckpoint(keys, mode, storage = browserStorage) {
  try {
    if (keys.current) storage().removeItem(keys.current)
    const legacy = parse(storage, keys.legacy)
    if (legacy?.mode === mode) storage().removeItem(keys.legacy)
  } catch { /* Optional browser storage. */ }
}


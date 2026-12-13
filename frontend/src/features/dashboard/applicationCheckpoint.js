import { useMemo, useRef } from "react"

// Keep a modal checkpoint even when browser storage is unavailable. Persist only
// under an account-specific key, never under a shared anonymous storage key.
export function useApplicationCheckpoint(key, storageName = "localStorage") {
  const memory = useRef(null)
  return useMemo(() => ({
    read() {
      if (memory.current?.key === key) return memory.current.draft
      if (!key) return null
      try {
        const draft = JSON.parse(window[storageName].getItem(key) || "null")
        return draft && typeof draft === "object" && !Array.isArray(draft) ? draft : null
      } catch { return null }
    },
    save(draft) {
      memory.current = { key, draft }
      try { if (key) window[storageName].setItem(key, JSON.stringify(draft)) } catch { /* Storage is optional. */ }
    },
    clear() {
      memory.current = { key, draft: null }
      try { if (key) window[storageName].removeItem(key) } catch { /* Storage is optional. */ }
    },
  }), [key, storageName])
}

export function applicationStepIndex(keys, draft) {
  const index = keys.indexOf(draft?.currentStep)
  if (index >= 0) return index
  const legacy = draft?.currentStep ? 0 : Number(draft?.activeIndex)
  return Number.isInteger(legacy) ? Math.max(0, Math.min(legacy, keys.length - 1)) : 0
}

const key = 'yhu.web.appearance'
const modes = new Set(['dark', 'bright'])

export function readAppearance(storage) {
  try {
    const saved = storage.getItem(key)
    return modes.has(saved) ? saved : 'dark'
  } catch {
    return 'dark'
  }
}

export function setAppearance(mode) {
  if (!modes.has(mode)) return
  document.documentElement.dataset.yhuAppearance = mode
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'bright' ? '#ffffff' : '#000000')
  try { window.localStorage.setItem(key, mode) } catch { /* Continue without saved preference. */ }
}

let initialMode = 'dark'
try { initialMode = readAppearance(window.localStorage) } catch { /* Storage may be disabled. */ }
setAppearance(initialMode)

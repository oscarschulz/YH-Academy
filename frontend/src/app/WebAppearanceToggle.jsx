import { useSyncExternalStore } from 'react'
import { setAppearance } from './webAppearance.js'
import { useUiCopy } from './YHUText.jsx'

function subscribeToAppearance(callback) {
  const observer = new MutationObserver(callback)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-yhu-appearance'] })
  return () => observer.disconnect()
}

function isBright() {
  return document.documentElement.dataset.yhuAppearance === 'bright'
}

export default function WebAppearanceToggle({ inHeader = false }) {
  const ui = useUiCopy()
  const bright = useSyncExternalStore(subscribeToAppearance, isBright, () => false)
  return (
    <button type="button" className={inHeader ? "yhu-appearance-toggle yhu-appearance-toggle--header" : "yhu-appearance-toggle"}
      title={ui(bright ? "Switch to Dark mode" : "Switch to Bright mode")} aria-label={ui("Bright mode")} aria-pressed={bright}
      onClick={() => setAppearance(isBright() ? 'dark' : 'bright')}>
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        {bright ? (
          <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M2 12h2m16 0h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>
        ) : (
          <path d="M20.9 13.35A9 9 0 0 1 10.65 3.1a9 9 0 1 0 10.25 10.25Z" />
        )}
      </svg>
    </button>
  )
}

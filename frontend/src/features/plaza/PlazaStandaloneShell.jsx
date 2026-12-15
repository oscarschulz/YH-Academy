import { PLAZA_TABS } from '../../app/memberDivisionNavigation.js'
import PlazaSignalsPanel from './PlazaSignalsPanel.jsx'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import UniverseLoading from '../../app/UniverseLoading'
import WebAppearanceToggle from '../../app/WebAppearanceToggle.jsx'
import { Link as PlazaDashboardLink } from 'react-router-dom'
import { useEffect, useRef, useState } from 'react'
import { apiFetch } from '../../services/api/apiClient'
import plazaOriginalCssUrl from './PlazaShell.css?url'

/* YHU_PLAZA_STANDALONE_SHELL_1TO1 */
export function PlazaLoadingBar({ failed = false }) {
  return <UniverseLoading
    title={failed ? "Unable to load Plaza" : "Loading Plaza"}
    description={failed ? <YHUText value={"The page styles could not be loaded. You can return to the Dashboard and try again."} /> : undefined}
    error={failed}
    action={failed ? <div className="yhu-loading-recovery-actions">
      <button className="yhu-member-primary" type="button" onClick={() => window.location.reload()}><YHUText value="Reload Plaza" /></button>
      <PlazaDashboardLink className="yhu-member-secondary" to="/dashboard"><YHUText value="Back to Dashboard" /></PlazaDashboardLink>
    </div> : undefined}
  />
}

// Plain line icons keep the mobile menu free of the halo in the illustrated assets.
const MOBILE_TAB_PATHS = {
  explorer: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM3 12h18M12 3a15 15 0 0 1 0 18m0-18a15 15 0 0 0 0 18",
  opportunities: "M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Zm4 0V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18m-11 0v2h4v-2",
  directory: "M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m14-6a4 4 0 0 1 4 4v2M12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm4-3a3 3 0 0 1 0 6",
  regions: "M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 0 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  meetups: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3-2v4m8-4v4M3 10h18m-12 5h2m3 0h2m-7 3h2",
  messages: "M19 10a5 5 0 0 1-5 5H8l-5 3V9a4 4 0 0 1 4-4h7a5 5 0 0 1 5 5Zm2 2a4 4 0 0 1 1 3v5l-4-2h-4",
  inbox: "M3 13l3-8h12l3 8v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5Zm0 0h6l1 3h4l1-3h6",
  patron: "M12 22s7-3 7-9V6l-7-3-7 3v7c0 6 7 9 7 9Zm-3-10 2 2 4-4",
  "patron-desk": "M12 22s7-3 7-9V6l-7-3-7 3v7c0 6 7 9 7 9Zm-3-10 2 2 4-4",
}

const isApprovedPatron = result => result?.success === true &&
  String(result.status || '').trim().toLowerCase() === 'approved'

function PlazaStandaloneShell({ sectionId, onNavigate, children }) {
  const memberUiCopy = useUiCopy()

  const inPatronSection = sectionId === 'patron' || sectionId === 'patron-desk'
  const [patronDeskVisible, setPatronDeskVisible] = useState(false)
  const [signals, setSignals] = useState([])
  const [signalsLoading, setSignalsLoading] = useState(true)
  const [signalsError, setSignalsError] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const navigationRef = useRef(null)
  const [stylesheetState, setStylesheetState] = useState('loading')

  useEffect(() => {
    const body = document.body
    const oldPage = body.getAttribute('data-yh-page')
    const oldView = body.getAttribute('data-yh-view')
    const oldClass = body.classList.contains('yh-plaza-page')

    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = plazaOriginalCssUrl
    link.setAttribute('data-yh-plaza-original-css', '1')

    let active = true
    const styleTimeout = window.setTimeout(() => {
      if (active) setStylesheetState('error')
    }, 12_000)
    const finish = (state) => {
      window.clearTimeout(styleTimeout)
      if (active) setStylesheetState(state)
    }
    link.onload = () => finish('ready')
    link.onerror = () => finish('error')

    body.classList.add('yh-plaza-page')
    body.setAttribute('data-yh-page', 'plaza')
    body.setAttribute('data-yh-view', 'plaza')
    document.head.appendChild(link)

    return () => {
      active = false
      window.clearTimeout(styleTimeout)
      link.onload = null
      link.onerror = null
      link.remove()
      if (!oldClass) body.classList.remove('yh-plaza-page')

      if (oldPage === null) body.removeAttribute('data-yh-page')
      else body.setAttribute('data-yh-page', oldPage)

      if (oldView === null) body.removeAttribute('data-yh-view')
      else body.setAttribute('data-yh-view', oldView)
    }
  }, [])

  useEffect(() => {
    if (!mobileMenuOpen) return undefined

    const closeEscape = event => {
      if (event.key === 'Escape') setMobileMenuOpen(false)
    }

    const closeOutside = event => {
      if (!navigationRef.current?.contains(event.target)) {
        setMobileMenuOpen(false)
      }
    }

    document.addEventListener('keydown', closeEscape)
    document.addEventListener('pointerdown', closeOutside)

    return () => {
      document.removeEventListener('keydown', closeEscape)
      document.removeEventListener('pointerdown', closeOutside)
    }
  }, [mobileMenuOpen])

  useEffect(() => {
    let active = true
    let busy = false
    const refreshPatronStatus = async () => {
      if (!active || busy) return
      busy = true
      try {
        const result = await apiFetch('/api/plaza/patron-application-status', { cache: 'no-store' })
        if (active) setPatronDeskVisible(isApprovedPatron(result))
      } catch {
        if (active) setPatronDeskVisible(false)
      } finally {
        busy = false
      }
    }
    void refreshPatronStatus()
    window.addEventListener('focus', refreshPatronStatus)
    return () => {
      active = false
      window.removeEventListener('focus', refreshPatronStatus)
    }
  }, [inPatronSection])

  /* YHU_PLAZA_PHASE2_LIVE_SIGNALS_REFRESH */
  useEffect(() => {
    let active = true
    let busy = false

    const refreshSignals = async () => {
      if (!active || busy || document.hidden) return

      busy = true

      try {
        const results = await Promise.allSettled([
          apiFetch('/api/plaza/feed?limit=2', {
            method: 'GET',
            cache: 'no-store'
          }),
          apiFetch('/api/plaza/bridge?limit=1', {
            method: 'GET',
            cache: 'no-store'
          })
        ])

        if (!active) return

        const feedOk =
          results[0].status === 'fulfilled' &&
          Array.isArray(results[0].value?.feed)

        const bridgeOk =
          results[1].status === 'fulfilled' &&
          Array.isArray(results[1].value?.bridge)

        setSignalsError(!feedOk || !bridgeOk)

        if (feedOk && bridgeOk) {
          const feed = results[0].value.feed.slice(0, 2)
          const bridge = results[1].value.bridge.slice(0, 1)

          setSignals([
            ...feed.map(item => ({
              title: item.title,
              note: [
                item.member || item.authorName,
                item.region
              ].filter(Boolean).join(' • ')
            })),
            ...bridge.map(item => ({
              title: item.title,
              note: [
                item.stage,
                item.region
              ].filter(Boolean).join(' • ')
            }))
          ])
        }
      } catch {
        if (active) setSignalsError(true)
      } finally {
        if (active) setSignalsLoading(false)
        busy = false
      }
    }

    void refreshSignals()

    const interval = window.setInterval(refreshSignals, 30000)
    window.addEventListener('focus', refreshSignals)

    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', refreshSignals)
    }
  }, [])

  if (stylesheetState !== 'ready') {
    return <PlazaLoadingBar failed={stylesheetState === 'error'} />
  }

  return (
    <div className="yhu-plaza-spa-shell" data-yh-react-plaza-shell="standalone">
      <header className="yhu-plaza-spa-header">
        <div className="yhu-plaza-spa-brand">
          <img src="/images/newlogojpg.jpg" alt="" />
          <strong>The Plaza</strong>
          <WebAppearanceToggle inHeader />
        </div>

        <div
          className="yhu-plaza-spa-navigation"
          ref={navigationRef}
          data-mobile-open={mobileMenuOpen ? 'true' : 'false'}
        >
          <button
            type="button"
            className="yhu-plaza-spa-menu-toggle"
            aria-controls="yhu-plaza-spa-tabs"
            aria-expanded={mobileMenuOpen}
            aria-label={memberUiCopy("Plaza Menu")}
            onClick={event => {
              const details = event.currentTarget.closest('.yhu-plaza-spa-header')?.querySelector('details.yhu-plaza-spa-signals[open]')
              if (details) details.open = false
              setMobileMenuOpen(current => !current)
            }}
          >
            <span aria-hidden="true">☰</span>
            <span><YHUText value={"Plaza Menu"} /></span>
          </button>

          <div className="yhu-plaza-spa-navigation-panel">
          <nav
            id="yhu-plaza-spa-tabs"
            className="yhu-plaza-spa-tabs"
            aria-label={memberUiCopy("Plaza Menu")}
          >
            {PLAZA_TABS.filter(([key]) => key !== 'patron-desk' || patronDeskVisible).map(([key, title, workspaceKey, icon]) => {
              const active = sectionId === (
                key === 'messages' ? 'conversations' : key
              )

              return (
                <button
                  key={key}
                  type="button"
                  data-nav-tab={key}
                  aria-current={active ? 'page' : undefined}
                  className={
                    'yhu-plaza-spa-tab' +
                    (active ? ' is-active' : '')
                  }
                  onClick={() => {
                    setMobileMenuOpen(false)
                    onNavigate(workspaceKey)
                  }}
                >
                  <img className="yhu-plaza-spa-tab-icon" src={`/assets/academy/plaza icons/${icon}`} alt="" />
                  <svg className="yhu-plaza-spa-tab-icon yhu-plaza-spa-tab-icon--plain" viewBox="0 0 24 24" aria-hidden="true"
                    fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d={MOBILE_TAB_PATHS[key]} />
                  </svg>
                  <span><YHUText value={title} /></span>
                </button>
              )
            })}
          </nav>
          <PlazaDashboardLink
            to="/dashboard"
            className="yhu-plaza-spa-dashboard-link"
            aria-label={memberUiCopy("Back to Dashboard")}
          ><YHUText value={"← Dashboard"} /></PlazaDashboardLink>
          </div>
        </div>

        <PlazaSignalsPanel signals={signals} signalsLoading={signalsLoading} signalsError={signalsError} />
      </header>

      <main className="yhu-plaza-spa-main">
        <section className="yh-plaza-workspace-card">
          {children}
        </section>
      </main>
    </div>
  )}
/* END YHU_PLAZA_STANDALONE_SHELL_1TO1 */

export default PlazaStandaloneShell

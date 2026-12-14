import FederationNetworkPulse from './FederationNetworkPulse.jsx'
import { FEDERATION_TABS } from '../../app/memberDivisionNavigation.js'
import { YHUText, useUiCopy } from "../../app/YHUText.jsx"
import UniverseLoading from '../../app/UniverseLoading'
import WebAppearanceToggle from '../../app/WebAppearanceToggle.jsx'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import federationCssUrl from './FederationShell.css?url'
import { useRouteScopedBoolean } from '../../hooks/useRouteScopedBoolean'

function FederationLoadingBar({ failed = false }) {
  return <UniverseLoading
    title={failed ? "Unable to load Federation" : "Loading Federation"}
    description={failed ? <YHUText value={"The page styles could not be loaded. You can return to the Dashboard and try again."} /> : undefined}
    error={failed}
    action={failed ? <Link to="/dashboard"><YHUText value={"Back to Dashboard"} /></Link> : undefined}
  />
}

export default function FederationStandaloneShell({ sectionId, children }) {
  const navigate = useNavigate()
  const location = useLocation()
  const navigationRef = useRef(null)
  const menuButtonRef = useRef(null)
  const pulseRef = useRef(null)
  const focusMenuOnOpen = useRef(false)
  const routeScopeKey = JSON.stringify([
    location.pathname,
    location.search,
    location.hash,
  ])

  const memberUiCopy = useUiCopy()
  const [mobileMenuOpen, setMobileMenuOpen] =
    useRouteScopedBoolean(routeScopeKey)
  const [stylesheetState, setStylesheetState] = useState('loading')

  useEffect(() => {
    const body = document.body
    const previousPage = body.getAttribute('data-yh-page')
    const previousView = body.getAttribute('data-yh-view')
    const stylesheet = document.createElement('link')

    stylesheet.rel = 'stylesheet'
    stylesheet.href = federationCssUrl
    stylesheet.setAttribute('data-yhu-federation-css', '1')

    let active = true
    stylesheet.onload = () => {
      if (active) setStylesheetState('ready')
    }

    stylesheet.onerror = () => {
      if (active) setStylesheetState('error')
    }

    body.setAttribute('data-yh-page', 'federation')
    body.setAttribute('data-yh-view', 'federation')
    document.head.appendChild(stylesheet)

    return () => {
      active = false
      stylesheet.onload = null
      stylesheet.onerror = null
      stylesheet.remove()

      if (previousPage === null) body.removeAttribute('data-yh-page')
      else body.setAttribute('data-yh-page', previousPage)

      if (previousView === null) body.removeAttribute('data-yh-view')
      else body.setAttribute('data-yh-view', previousView)
    }
  }, [])

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 768px)")
    if (mobile.matches && mobileMenuOpen && focusMenuOnOpen.current) {
      focusMenuOnOpen.current = false
      navigationRef.current?.querySelector("a")?.focus()
    }
    const closeOnEscape = event => {
      if (!mobile.matches || event.key !== "Escape") return
      const pulse = pulseRef.current
      if (mobileMenuOpen) {
        setMobileMenuOpen(false)
        menuButtonRef.current?.focus()
      } else if (pulse?.open) {
        pulse.open = false
        pulse.querySelector("summary")?.focus()
      }
    }

    const closeOnOutside = event => {
      if (!mobile.matches) return
      if (mobileMenuOpen && !navigationRef.current?.contains(event.target) &&
          !menuButtonRef.current?.contains(event.target)) {
        setMobileMenuOpen(false)
      }
      const pulse = pulseRef.current
      if (pulse?.open && !pulse.contains(event.target)) pulse.open = false
    }

    const closeOnDesktop = event => {
      if (!event.matches) setMobileMenuOpen(false)
    }
    mobile.addEventListener("change", closeOnDesktop)
    document.addEventListener("keydown", closeOnEscape)
    document.addEventListener("pointerdown", closeOnOutside)

    return () => {
      mobile.removeEventListener("change", closeOnDesktop)
      document.removeEventListener("keydown", closeOnEscape)
      document.removeEventListener("pointerdown", closeOnOutside)
    }
  }, [mobileMenuOpen, setMobileMenuOpen])

  const goBack = () => navigate('/dashboard', { replace: true })

  if (stylesheetState !== 'ready') {
    return (
      <FederationLoadingBar
        failed={stylesheetState === 'error'}
      />
    )
  }

  return (
    <div
      className="yhu-fed-spa-shell"
      data-yhu-federation-shell="standalone"
    >
      <header className="yhu-fed-spa-header">
        <div className="yhu-fed-spa-brand">
          <img src="/images/newlogojpg.jpg" alt="Young Hustlers" />
          <strong>The Federation</strong>
          <WebAppearanceToggle inHeader />
        </div>

        <div
          className="yhu-fed-spa-navigation"
          id="yhu-fed-spa-navigation"
          ref={navigationRef}
          data-mobile-open={mobileMenuOpen ? 'true' : 'false'}
        >
          <nav
            id="yhu-fed-spa-tabs"
            className="yhu-fed-spa-tabs"
            aria-label={memberUiCopy("Federation sections")}
          >
            {FEDERATION_TABS.map(item => (
              <Link
                key={item.id}
                to={`/federation/${item.id}`}
                title={memberUiCopy(item.description)}
                className={
                  'yhu-fed-spa-tab' +
                  (sectionId === item.id ? ' is-active' : '')
                }
                aria-current={
                  sectionId === item.id ? 'page' : undefined
                }
                onClick={() => setMobileMenuOpen(false)}
              >
                <img
                  className="yhu-fed-spa-tab-icon"
                  src={'/assets/academy/federation%20icons/' + encodeURIComponent(item.icon)}
                  alt=""
                />
                <span><YHUText value={item.label} /></span>
              </Link>
            ))}
          </nav>
          <Link to="/dashboard" replace className="yhu-fed-spa-tab yhu-fed-spa-mobile-back" onClick={() => setMobileMenuOpen(false)}>
            <span aria-hidden="true">{"\u2190"}</span><YHUText value="Dashboard" />
          </Link>
        </div>

        <FederationNetworkPulse key={sectionId} detailsRef={pulseRef} onToggle={event => {
          if (event.currentTarget.open) setMobileMenuOpen(false)
        }} />
        <button ref={menuButtonRef} type="button" className="yhu-fed-spa-menu-toggle"
          aria-label={memberUiCopy("Federation sections")}
          aria-controls="yhu-fed-spa-navigation" aria-expanded={mobileMenuOpen}
          onClick={event => {
            focusMenuOnOpen.current = !mobileMenuOpen && event.detail === 0
            if (pulseRef.current?.open) pulseRef.current.open = false
            setMobileMenuOpen(open => !open)
          }}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
        </button>
        <button type="button" className="yhu-fed-spa-dashboard-link" onClick={goBack}><YHUText value={"← Back"} /></button>
      </header>

      <main id="fedMain" className="yhu-fed-spa-main">
        {children}
      </main>
    </div>
  )
}

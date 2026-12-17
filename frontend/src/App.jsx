import { useLayoutEffect, useRef } from 'react'
import { useWebLanguage } from './app/webLanguage'
import { useLocation } from 'react-router-dom'
import AppRouter from './app/AppRouter'
import WebAppearanceToggle from './app/WebAppearanceToggle'
import './app/DarkModeSurfaces.css'

export default function App() {
  const { pathname } = useLocation()
  const homepageHead = useRef(null)
  const { code, dir } = useWebLanguage()

  useLayoutEffect(() => {
    const route = pathname.toLowerCase().replace(/\/+$/, '')
    const onDashboard = route === '/dashboard' || route === '/dashboard.html'
    document.documentElement.dataset.yhuDarkOutsideDashboard = String(!onDashboard)
    document.documentElement.toggleAttribute('data-yhu-standalone-auth',
      ['/login', '/register', '/forgot-password'].includes(route))
  }, [pathname])
  useLayoutEffect(() => {
    // Root-only tags come from the homepage response, not from private shells.
    const homepageTitle = document.head.querySelector('title[data-yhu-home-title]')
    const homepageMetadata = [...document.head.querySelectorAll('[data-yhu-home-meta]')]
    if (!homepageTitle) return
    const landingTitle = homepageTitle.textContent

    function updateHomepageHead() {
      if (window.location.pathname === '/') {
        for (const tag of homepageMetadata) document.head.append(tag)
        document.title = landingTitle
      } else {
        for (const tag of homepageMetadata) tag.remove()
        if (document.title === landingTitle) document.title = 'YH Universe'
      }
    }

    updateHomepageHead()
    // Subscribe to React Router's pathname changes using the captured nodes below.
    homepageHead.current = updateHomepageHead
    return () => {
      for (const tag of homepageMetadata) document.head.append(tag)
      document.title = landingTitle
      homepageHead.current = null
    }
  }, [])
  useLayoutEffect(() => {
    homepageHead.current?.()
  }, [pathname])
  useLayoutEffect(() => {
    document.documentElement.lang = code
    document.documentElement.dir = dir
  }, [code, dir])
  return (
    <>
      <AppRouter />
      {pathname !== '/' && <WebAppearanceToggle />}
    </>
  )
}

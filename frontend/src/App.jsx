import { useLayoutEffect } from 'react'
import { useWebLanguage } from './app/webLanguage'
import { useLocation } from 'react-router-dom'
import AppRouter from './app/AppRouter'
import WebAppearanceToggle from './app/WebAppearanceToggle'
import './app/DarkModeSurfaces.css'

export default function App() {
  const { pathname } = useLocation()
  const { code, dir } = useWebLanguage()

  useLayoutEffect(() => {
    const route = pathname.toLowerCase().replace(/\/+$/, '')
    const onDashboard = route === '/dashboard' || route === '/dashboard.html'
    document.documentElement.dataset.yhuDarkOutsideDashboard = String(!onDashboard)
    document.documentElement.toggleAttribute('data-yhu-standalone-auth',
      ['/login', '/register', '/forgot-password'].includes(route))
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

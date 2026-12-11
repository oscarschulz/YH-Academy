import { useLayoutEffect } from 'react'
import { useWebLanguage } from './app/webLanguage'
import { useLocation } from 'react-router-dom'
import AppRouter from './app/AppRouter'
import WebAppearanceToggle from './app/WebAppearanceToggle'

export default function App() {
  const { pathname } = useLocation()
  const { code, dir } = useWebLanguage()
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

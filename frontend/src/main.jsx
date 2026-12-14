import './app/webAppearance.js'
import './app/WebAppearance.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import { captureYhuLegionSignup } from './features/landing/legionYhuSignupHandoff.mjs'
import './index.css'
import './features/plaza/PlazaWorkspace.css'
import '../../public/css/yhu-metallic-lining.css'
import './app/BrightModeControls.css'
import './app/DarkModeControls.css'
import './features/dashboard/BrightApplicationForms.css'
import './app/MobileDensity.css'

captureYhuLegionSignup(window, import.meta.env.VITE_YHU_LEGION_SIGNUPS === 'true')

if ('serviceWorker' in navigator) {
  window.addEventListener(
    'load',
    () => {
      navigator.serviceWorker.register('/sw.js')
        .catch(
          (error) => {
            console.warn(
              '[YHU PWA] Service worker registration failed:',
              error,
            )
          },
        )
    },
  )
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)

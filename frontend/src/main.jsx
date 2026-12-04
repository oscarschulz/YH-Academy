import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import './index.css'
import './features/plaza/PlazaWorkspace.css'
import '../../public/css/yhu-metallic-lining.css'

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

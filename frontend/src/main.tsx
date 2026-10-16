import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { I18nProvider } from './i18n'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
)

// Registered only for a built app. In dev the worker would serve stale modules
// and fight hot reload, which is a confusing way to lose an afternoon.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Service workers need a secure context: fine on localhost, refused over
      // plain HTTP to a LAN address. The app works either way, only the
      // install-to-home-screen and offline shell are lost.
    })
  })
}

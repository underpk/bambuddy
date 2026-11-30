import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { i18nReady } from './i18n'
import App from './App.tsx'

// Keep the app in portrait; the lock is only honored in installed/fullscreen
// contexts (Android PWA) — browsers reject it silently elsewhere.
const lockPortrait = () => {
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (o: string) => Promise<void>
  }
  orientation?.lock?.('portrait').catch(() => {})
}
lockPortrait()
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) lockPortrait()
})

// Only English is bundled (#3175). Wait for the language in use, so the first
// paint is not English or raw keys; a slow network gets English after 3 s and
// switches when the file arrives.
const LANGUAGE_WAIT_MS = 3000

Promise.race([i18nReady, new Promise((resolve) => setTimeout(resolve, LANGUAGE_WAIT_MS))])
  .catch(() => {})
  .then(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })

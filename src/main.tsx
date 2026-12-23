import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import './ui/tokens.css'
import './index.css'
import { Start } from './ui/Start'
import { startLanguage } from './ui/useLocale'

startLanguage()

// Asked for at once, so it loads while the start page is already up.
const app = import('./ui/Root')
app.catch(() => {})
const loadApp = () => app

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Start load={loadApp} />
  </StrictMode>,
)

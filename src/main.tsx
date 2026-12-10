import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import './ui/tokens.css'
import './index.css'
import App from './ui/App.tsx'
import { startLanguage } from './ui/useLocale'

startLanguage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

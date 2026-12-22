import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/figtree'
import './ui/tokens.css'
import './index.css'
import { Root } from './ui/Root.tsx'
import { startLanguage } from './ui/useLocale'

startLanguage()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)

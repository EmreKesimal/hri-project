import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/ibm-plex-mono/500.css'
import '@fontsource/ibm-plex-mono/600.css'
import './styles.css'
import { App } from './App'

// Canvas textures (labels, signs) need the fonts loaded before they are drawn.
Promise.all([
  document.fonts.load('600 82px "IBM Plex Mono"'),
  document.fonts.load('500 28px "IBM Plex Mono"'),
  document.fonts.load('700 96px Inter'),
  document.fonts.load('600 40px Inter'),
]).finally(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
})

import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { SiteInfo, sitePageFromPath } from './SiteInfo'
import '@fontsource/dm-sans/latin-400.css'
import '@fontsource/dm-sans/latin-500.css'
import '@fontsource/dm-sans/latin-600.css'
import '@fontsource/instrument-serif/latin-400.css'
import './styles.css'
import './spots.css'
import './leak-drills.css'
import './quick-drill.css'
import './live.css'

const sitePage = sitePageFromPath(location.pathname)
if (sitePage) document.title = `${sitePage.title} — River`
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{sitePage ? <SiteInfo page={sitePage} /> : <App />}</React.StrictMode>,
)

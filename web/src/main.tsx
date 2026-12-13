import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import './endfield/endfield.css'
import './global.css'
import './components/LobbyHome.css'

try {
  const theme = localStorage.getItem('theme')
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
} catch { /* The system theme still applies without local storage. */ }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)

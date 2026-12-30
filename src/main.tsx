import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './app/App'
import { OverlayFormApp } from './overlay-form/OverlayFormApp'
import './app/design-tokens.css'
import './app/app.css'

const isNativeOverlayForm = new URLSearchParams(window.location.search).has(
  'overlayForm',
)

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isNativeOverlayForm ? <OverlayFormApp /> : <App />}
  </React.StrictMode>,
)

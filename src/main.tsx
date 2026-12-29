import React from 'react'
import { Capacitor } from '@capacitor/core'
import { NativeDriverStateRepository, recoverNativeRestoreAtStartup } from './infrastructure/persistence/native/NativeDriverStateRepository'
import { IndexedDbDriverStateRepository } from './infrastructure/persistence/browser/IndexedDbDriverStateRepository'
import ReactDOM from 'react-dom/client'
import App from './app/App'
import { OverlayFormApp } from './overlay-form/OverlayFormApp'
import './app/app.css'

const isNativeOverlayForm = new URLSearchParams(window.location.search).has(
  'overlayForm',
)

const root = ReactDOM.createRoot(document.getElementById('root')!)

async function bootstrap() {
  try {
    if (Capacitor.isNativePlatform()) {
      await recoverNativeRestoreAtStartup()
    } else {
      // Opening the repository runs any durable PWA restore recovery before
      // the application tree can issue normal reads or writes.
      await new IndexedDbDriverStateRepository().capture()
    }
    root.render(
      <React.StrictMode>
        {isNativeOverlayForm ? <OverlayFormApp /> : <App />}
      </React.StrictMode>,
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown recovery failure.'
    root.render(
      <main role="alert" className="app-recovery-error">
        <h1>Local data recovery required</h1>
        <p>The driver workspace is locked because restore recovery could not be verified.</p>
        <p>{message}</p>
      </main>,
    )
  }
}

void bootstrap()

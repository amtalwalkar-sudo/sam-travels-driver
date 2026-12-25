import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { nativeOverlay } from '../infrastructure/platform/OverlayControl'

interface Props {
  children: ReactNode
}

/**
 * Collect the Android overlay permission once at app startup, outside the
 * operational workspace. The driver may continue without it; shift work
 * remains available and the overlay starts automatically when permission
 * has been granted.
 */
export function OverlayPermissionStartup({ children }: Props) {
  const [ready, setReady] = useState(false)
  const [showPrompt, setShowPrompt] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      setReady(true)
      return
    }

    let mounted = true
    void nativeOverlay
      .getStatus()
      .then((status) => {
        if (!mounted) return
        if (!status.supported || status.permissionGranted) {
          setReady(true)
        } else {
          setShowPrompt(true)
        }
      })
      .catch(() => {
        // Permission discovery must never prevent access to the offline app.
        if (mounted) setReady(true)
      })

    return () => {
      mounted = false
    }
  }, [])

  async function requestOverlayPermission() {
    setBusy(true)
    try {
      const result = await nativeOverlay.requestPermission()
      if (result.permissionGranted) {
        setShowPrompt(false)
        setReady(true)
      }
    } catch {
      // The driver can continue without the optional floating companion.
    } finally {
      setBusy(false)
    }
  }

  if (!ready) {
    return (
      <main className="startup-permission-screen">
        {showPrompt ? (
          <section
            className="startup-permission-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="overlay-permission-title"
          >
            <p className="eyebrow">ONE-TIME APP SETUP</p>
            <h1 id="overlay-permission-title">
              Enable the floating driver bar
            </h1>
            <p>
              Allow Sam Travels to display a small driver control over other
              apps. It appears only while a shift is active, can be minimised
              to a timer bubble, and closes when the shift ends.
            </p>
            <button
              className="startup-permission-primary"
              type="button"
              onClick={() => void requestOverlayPermission()}
              disabled={busy}
            >
              {busy ? 'Waiting for Android…' : 'Allow floating bar'}
            </button>
            <button
              className="startup-permission-secondary"
              type="button"
              onClick={() => setReady(true)}
              disabled={busy}
            >
              Continue without floating bar
            </button>
            <p className="startup-permission-note">
              You can continue using shifts and trips without this permission.
              The app will offer setup again the next time it starts.
            </p>
          </section>
        ) : (
          <p className="startup-permission-loading" role="status">
            Preparing Sam Travels…
          </p>
        )}
      </main>
    )
  }

  return <>{children}</>
}

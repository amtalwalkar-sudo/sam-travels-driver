import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Capacitor } from '@capacitor/core'
import { nativeOverlay } from '../infrastructure/platform/OverlayControl'

interface Props {
  children: ReactNode
}

type SetupStep = 'location' | 'overlay' | 'ready'

/**
 * Collect foreground location and optional overlay permissions before opening
 * the driver workspace. Denial never locks the driver out of offline operations.
 */
export function OverlayPermissionStartup({ children }: Props) {
  const [step, setStep] = useState<SetupStep>('location')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      setStep('ready')
      return
    }

    let mounted = true
    void Promise.all([
      nativeOverlay.getLocationStatus(),
      nativeOverlay.getStatus(),
    ])
      .then(([location, overlay]) => {
        if (!mounted) return
        if (!location.permissionGranted) {
          setStep('location')
        } else if (overlay.supported && !overlay.permissionGranted) {
          setStep('overlay')
        } else {
          setStep('ready')
        }
      })
      .catch(() => {
        // Permission discovery must never prevent access to the offline app.
        if (mounted) setStep('location')
      })

    return () => {
      mounted = false
    }
  }, [])

  async function requestLocationPermission() {
    setBusy(true)
    try {
      const result = await nativeOverlay.requestLocationPermission()
      if (result.permissionGranted) {
        const overlay = await nativeOverlay.getStatus()
        setStep(
          overlay.supported && !overlay.permissionGranted ? 'overlay' : 'ready',
        )
      }
    } catch {
      // Location-dependent features remain best-effort when permission is denied.
    } finally {
      setBusy(false)
    }
  }

  async function requestOverlayPermission() {
    setBusy(true)
    try {
      const result = await nativeOverlay.requestPermission()
      if (result.permissionGranted) setStep('ready')
    } catch {
      // The driver can continue without the optional floating companion.
    } finally {
      setBusy(false)
    }
  }

  if (step === 'ready') return <>{children}</>

  if (step === 'location' || step === 'overlay') {
    const isLocation = step === 'location'
    return (
      <main className="startup-permission-screen">
        <section
          className="startup-permission-card"
          role="dialog"
          aria-modal="true"
          aria-labelledby="startup-permission-title"
        >
          <p className="eyebrow">ONE-TIME APP SETUP</p>
          <h1 id="startup-permission-title">
            {isLocation
              ? 'Allow location access'
              : 'Enable the floating driver bar'}
          </h1>
          <p>
            {isLocation
              ? 'Allow Sam Travels to access your location while you use the app. This records trip and shift location snapshots. Location capture stays best-effort and never blocks saving a trip or changing shift state.'
              : 'Allow Sam Travels to display a small driver control over other apps. It appears only while a shift is active, can be minimised to a timer bubble, and closes when the shift ends.'}
          </p>
          <button
            className="startup-permission-primary"
            type="button"
            onClick={() =>
              void (isLocation
                ? requestLocationPermission()
                : requestOverlayPermission())
            }
            disabled={busy}
          >
            {busy
              ? 'Waiting for Android…'
              : isLocation
                ? 'Allow location'
                : 'Allow floating bar'}
          </button>
          <button
            className="startup-permission-secondary"
            type="button"
            onClick={() => {
              if (isLocation) setStep('overlay')
              else setStep('ready')
            }}
            disabled={busy}
          >
            {isLocation
              ? 'Continue without location'
              : 'Continue without floating bar'}
          </button>
          <p className="startup-permission-note">
            {isLocation
              ? 'Without location access, trips and shifts still work, but their GPS snapshots will be unavailable. You can enable permission later in Android settings.'
              : 'You can use shifts and trips without the floating bar. You can enable it later in Android settings.'}
          </p>
        </section>
      </main>
    )
  }

  return (
    <main className="startup-permission-screen">
      <p className="startup-permission-loading" role="status">
        Preparing Sam Travels…
      </p>
    </main>
  )
}

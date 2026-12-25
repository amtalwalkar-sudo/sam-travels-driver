import { Capacitor } from '@capacitor/core'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Shift } from '../domain/shift/Shift'
import { nativeOverlay } from '../infrastructure/platform/OverlayControl'
import { driverOperations } from './driverOperations'

export default function App() {
  const [activeShift, setActiveShift] = useState<Shift | null>(null)
  const [previousShift, setPreviousShift] = useState<Shift | null>(null)
  const [odometer, setOdometer] = useState('')
  const [odometerConfirmed, setOdometerConfirmed] = useState(false)
  const [endOdometer, setEndOdometer] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [ending, setEnding] = useState(false)
  const [message, setMessage] = useState('')
  const [overlaySupported, setOverlaySupported] = useState(false)
  const [overlayPermission, setOverlayPermission] = useState(false)
  const [overlayRunning, setOverlayRunning] = useState(false)
  const [overlayBusy, setOverlayBusy] = useState(false)

  useEffect(() => {
    let mounted = true

    async function restoreWorkspace() {
      try {
        const shift = await driverOperations.getActiveShift()
        if (!mounted) return
        setActiveShift(shift)

        if (!shift) {
          try {
            const previous = await driverOperations.getLatestCompletedShift()
            if (!mounted) return
            setPreviousShift(previous)
            if (
              previous?.endOdometerKm !== null &&
              previous?.endOdometerKm !== undefined
            ) {
              setOdometer(String(previous.endOdometerKm))
              setOdometerConfirmed(false)
            }
          } catch {
            if (mounted) {
              setMessage('The previous closing odometer could not be loaded.')
            }
          }
        }

        if (Capacitor.isNativePlatform()) {
          const status = await nativeOverlay.getStatus()
          if (!mounted) return
          setOverlaySupported(status.supported)
          setOverlayPermission(status.permissionGranted)
          setOverlayRunning(status.running)

          if (shift && status.permissionGranted && !status.running) {
            await nativeOverlay.start()
            if (mounted) setOverlayRunning(true)
          } else if (!shift && status.running) {
            await nativeOverlay.stop()
            if (mounted) setOverlayRunning(false)
          }
        }
      } catch {
        if (mounted) {
          setMessage('Local storage unavailable; existing data is unchanged.')
        }
      } finally {
        if (mounted) setLoading(false)
      }
    }

    void restoreWorkspace()
    return () => {
      mounted = false
    }
  }, [])

  async function startOverlayForActiveShift() {
    if (!Capacitor.isNativePlatform()) return
    try {
      const status = await nativeOverlay.getStatus()
      setOverlaySupported(status.supported)
      setOverlayPermission(status.permissionGranted)
      if (status.permissionGranted) {
        await nativeOverlay.start()
        setOverlayRunning(true)
        setMessage('Shift saved locally. The floating driver bar is active.')
      } else {
        setMessage(
          'Shift saved locally. Allow the floating bar permission to show it over other apps.',
        )
      }
    } catch {
      setMessage(
        'Shift saved locally, but the floating bar could not start. Your shift is safe.',
      )
    }
  }

  async function handleOverlayControl() {
    setOverlayBusy(true)
    setMessage('')
    try {
      let permissionGranted = overlayPermission
      if (!permissionGranted) {
        const result = await nativeOverlay.requestPermission()
        permissionGranted = result.permissionGranted
        setOverlayPermission(permissionGranted)
      }
      if (permissionGranted && activeShift) {
        await nativeOverlay.start()
        setOverlayRunning(true)
        setMessage('Floating driver bar is active.')
      } else if (!permissionGranted) {
        setMessage(
          'Floating bar permission was not granted. Your shift remains saved.',
        )
      }
    } catch {
      setMessage('Android could not start the floating driver bar.')
    } finally {
      setOverlayBusy(false)
    }
  }

  async function handleStartShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setSaving(true)
    try {
      const result = await driverOperations.startShift(
        new Date().toISOString(),
        Number(odometer),
      )
      if (result.ok) {
        setActiveShift(result.shift)
        setPreviousShift(null)
        setEndOdometer('')
        setMessage('Shift saved on this device.')
        await startOverlayForActiveShift()
      } else if (result.reason === 'shift-already-active') {
        setMessage('A shift is already active.')
      } else if (result.reason === 'invalid-start-odometer') {
        setMessage('Enter a valid non-negative odometer reading.')
      } else {
        setMessage('The start time is invalid.')
      }
    } catch {
      setMessage(
        'The shift could not be saved. Your existing data has been preserved.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleEndShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setEnding(true)
    try {
      const result = await driverOperations.endShift(
        new Date().toISOString(),
        Number(endOdometer),
      )
      if (!result.ok) {
        if (result.reason === 'shift-not-active') {
          setMessage('There is no active shift to end.')
        } else if (result.reason === 'end-odometer-before-start') {
          setMessage(
            'Closing odometer cannot be lower than the starting odometer.',
          )
        } else if (result.reason === 'end-before-start') {
          setMessage('The shift end time cannot be before its start time.')
        } else {
          setMessage('Enter a valid closing odometer reading.')
        }
        return
      }

      setActiveShift(null)
      setPreviousShift(result.shift)
      setOdometer(String(result.shift.endOdometerKm))
      setOdometerConfirmed(false)
      setEndOdometer('')
      setMessage('Shift ended and saved on this device.')

      if (Capacitor.isNativePlatform()) {
        try {
          await nativeOverlay.stop()
          setOverlayRunning(false)
        } catch {
          setMessage(
            'Shift ended and saved. The floating bar may need to be closed manually.',
          )
        }
      }
    } catch {
      setMessage(
        'The shift could not be ended. Your existing data has been preserved.',
      )
    } finally {
      setEnding(false)
    }
  }

  const shiftTitle = activeShift
    ? 'Your shift is active.'
    : 'Your shift starts here.'
  const previousOdometer = previousShift?.endOdometerKm
  const needsPreviousConfirmation =
    previousOdometer !== null &&
    previousOdometer !== undefined &&
    odometer === String(previousOdometer) &&
    !odometerConfirmed

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">SAM TRAVELS</p>
          <h1>Driver workspace</h1>
        </div>
        <span className="connection-state">
          <span className="status-dot" />
          Offline ready
        </span>
      </header>

      <section className="welcome-panel" aria-labelledby="welcome-title">
        <p className="eyebrow">DRIVER EDITION</p>
        <h2 id="welcome-title">{shiftTitle}</h2>
        {loading && <p>Restoring saved shift…</p>}

        {!loading && activeShift && (
          <>
            <div className="shift-summary">
              <strong>Active shift</strong>
              <span>
                Started {new Date(activeShift.startedAt).toLocaleString()}
              </span>
              <span>
                Starting odometer:{' '}
                {activeShift.startOdometerKm.toLocaleString()} km
              </span>
            </div>
            <form className="end-shift-form" onSubmit={handleEndShift}>
              <label htmlFor="end-odometer">Closing odometer (km)</label>
              <input
                id="end-odometer"
                type="number"
                inputMode="decimal"
                min={activeShift.startOdometerKm}
                step="0.1"
                required
                value={endOdometer}
                onChange={(event) => setEndOdometer(event.target.value)}
                placeholder="Enter current odometer"
              />
              <span className="form-hint">
                Your starting reading is{' '}
                {activeShift.startOdometerKm.toLocaleString()} km. The closing
                reading cannot be lower.
              </span>
              <button type="submit" disabled={ending || !endOdometer.trim()}>
                {ending ? 'Saving shift end…' : 'End shift'}
              </button>
            </form>
          </>
        )}

        {!loading && !activeShift && (
          <form className="shift-form" onSubmit={handleStartShift}>
            <label htmlFor="start-odometer">Starting odometer (km)</label>
            <input
              id="start-odometer"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              required
              value={odometer}
              onChange={(event) => setOdometer(event.target.value)}
              placeholder="Enter current odometer"
            />
            {previousShift &&
              previousOdometer !== null &&
              previousOdometer !== undefined && (
                <span className="form-hint">
                  Prefilled from your previous shift's closing reading. Confirm
                  it or edit it.
                </span>
              )}
            {needsPreviousConfirmation && (
              <label className="confirm-reading">
                <input
                  type="checkbox"
                  checked={odometerConfirmed}
                  onChange={(event) =>
                    setOdometerConfirmed(event.target.checked)
                  }
                />
                I confirm this previous closing odometer reading.
              </label>
            )}
            <button
              type="submit"
              disabled={saving || !odometer.trim() || needsPreviousConfirmation}
            >
              {saving ? 'Saving shift…' : 'Start shift'}
            </button>
          </form>
        )}

        {overlaySupported && activeShift && (
          <div className="overlay-panel">
            <strong>Floating driver bar</strong>
            <span>
              {overlayRunning
                ? 'The floating bar is active over other apps.'
                : overlayPermission
                  ? 'The floating bar is not running yet.'
                  : 'Allow this permission to keep the driver bar available over other apps.'}
            </span>
            {!overlayRunning && (
              <button
                className="overlay-control-button"
                type="button"
                onClick={handleOverlayControl}
                disabled={overlayBusy}
              >
                {overlayBusy
                  ? 'Please wait…'
                  : overlayPermission
                    ? 'Start floating bar'
                    : 'Enable floating bar'}
              </button>
            )}
          </div>
        )}

        {message && (
          <p className="operation-message" role="status">
            {message}
          </p>
        )}
        <div className="setup-note">
          <strong>Saved locally on this device</strong>
          <span>
            Starting and ending a shift works without internet. Your active
            shift is restored when you reopen the app.
          </span>
        </div>
      </section>

      <nav className="bottom-nav" aria-label="Main navigation">
        <span aria-current="page">Drive</span>
        <span>Timeline</span>
        <span>Fuel</span>
        <span>History</span>
      </nav>
    </main>
  )
}

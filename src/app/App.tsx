import { Capacitor } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent as ReactPointerEvent } from 'react'
import type { Shift } from '../domain/shift/Shift'
import type { Trip } from '../domain/trip/Trip'
import { nativeOverlay } from '../infrastructure/platform/OverlayControl'
import { driverOperations } from './driverOperations'

interface SwipeActionProps {
  label: string
  onAction: () => void
}

function SwipeAction({ label, onAction }: SwipeActionProps) {
  const startX = useRef<number | null>(null)
  const pointerGesture = useRef(false)

  function handlePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    startX.current = event.clientX
    pointerGesture.current = false
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function handlePointerUp(event: ReactPointerEvent<HTMLButtonElement>) {
    if (startX.current === null) return
    const distance = event.clientX - startX.current
    startX.current = null
    pointerGesture.current = true
    if (distance > 80 || Math.abs(distance) < 10) onAction()
  }

  function handleClick() {
    if (pointerGesture.current) {
      pointerGesture.current = false
      return
    }
    onAction()
  }

  return (
    <button
      className="swipe-action"
      type="button"
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        startX.current = null
        pointerGesture.current = false
      }}
      onClick={handleClick}
    >
      <span className="swipe-action-handle" aria-hidden="true">
        ⇢
      </span>
      <span>{label}</span>
    </button>
  )
}

function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

export default function App() {
  const [activeShift, setActiveShift] = useState<Shift | null>(null)
  const [pendingFareTrip, setPendingFareTrip] = useState<Trip | null>(null)
  const [fareAmount, setFareAmount] = useState('')
  const [tollAmount, setTollAmount] = useState('')
  const [parkingAmount, setParkingAmount] = useState('')
  const [fareBusy, setFareBusy] = useState(false)
  const [previousShift, setPreviousShift] = useState<Shift | null>(null)
  const [odometer, setOdometer] = useState('')
  const [odometerConfirmed, setOdometerConfirmed] = useState(false)
  const [endOdometer, setEndOdometer] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [ending, setEnding] = useState(false)
  const [tripBusy, setTripBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [clock, setClock] = useState(() => Date.now())
  const [overlaySupported, setOverlaySupported] = useState(false)
  const [overlayPermission, setOverlayPermission] = useState(false)
  const [overlayRunning, setOverlayRunning] = useState(false)
  const [overlayBusy, setOverlayBusy] = useState(false)

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [])

  useEffect(() => {
    let mounted = true

    async function restoreWorkspace() {
      try {
        const shift = await driverOperations.getActiveShift()
        if (!mounted) return
        setActiveShift(shift)
        if (shift?.driverState === 'fare-pending') {
          const trip = await driverOperations.getActiveTrip()
          if (!mounted) return
          setPendingFareTrip(trip)
        }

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
        } else if (result.reason === 'trip-in-progress') {
          setMessage('End the passenger trip before ending the shift.')
        } else if (result.reason === 'fare-pending') {
          setMessage('Submit the pending fare before ending the shift.')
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

  async function handleStartTrip() {
    setMessage('')
    setTripBusy(true)
    try {
      const result = await driverOperations.startTrip(new Date().toISOString())
      if (result.ok) {
        setActiveShift(result.shift)
        setMessage('Passenger trip started.')
      } else if (result.reason === 'shift-not-active') {
        setMessage('Start a shift before starting a passenger trip.')
      } else if (result.reason === 'trip-already-active') {
        setMessage('A passenger trip is already active.')
      } else if (result.reason === 'fare-pending') {
        setMessage('Submit the previous fare before starting another trip.')
      } else if (result.reason === 'event-before-state') {
        setMessage(
          'The trip start time is earlier than the current pickup leg.',
        )
      } else if (result.reason === 'invalid-event-time') {
        setMessage('The trip start time is invalid.')
      } else {
        setMessage('The driver is not in Going to Pickup.')
      }
    } catch {
      setMessage('The trip could not be saved. Your shift remains unchanged.')
    } finally {
      setTripBusy(false)
    }
  }

  async function handleEndTrip() {
    setMessage('')
    setTripBusy(true)
    try {
      const result = await driverOperations.endTrip(new Date().toISOString())
      if (result.ok) {
        setActiveShift(result.shift)
        setPendingFareTrip(result.trip)
        setMessage('Trip ended. Fare entry is now required.')
      } else if (result.reason === 'shift-not-active') {
        setMessage('There is no active shift.')
      } else if (result.reason === 'no-active-trip') {
        setMessage('There is no passenger trip to end.')
      } else if (result.reason === 'trip-not-found') {
        setMessage('The active trip record could not be found.')
      } else if (result.reason === 'end-before-start') {
        setMessage('Trip end time cannot be before passenger boarding.')
      } else {
        setMessage('The trip could not be ended with the supplied time.')
      }
    } catch {
      setMessage(
        'The trip could not be saved. Your current state is unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  async function handleSubmitFare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setFareBusy(true)
    try {
      const result = await driverOperations.submitFare(
        {
          fareAmount: Number(fareAmount),
          tollAmount: tollAmount.trim() ? Number(tollAmount) : 0,
          parkingAmount: parkingAmount.trim() ? Number(parkingAmount) : 0,
        },
        new Date().toISOString(),
      )
      if (!result.ok) {
        setMessage(
          result.reason === 'fare-not-pending'
            ? 'There is no fare waiting to be submitted.'
            : result.reason === 'trip-not-found'
              ? 'The trip record could not be found. Your data is unchanged.'
              : 'Please check the fare, toll and parking amounts.',
        )
        return
      }
      setActiveShift(result.shift)
      setPendingFareTrip(null)
      setFareAmount('')
      setTollAmount('')
      setParkingAmount('')
      setMessage('Fare saved on this device. Ready for the next pickup.')
    } catch {
      setMessage(
        'Fare could not be saved. The trip remains safely pending; retry when ready.',
      )
    } finally {
      setFareBusy(false)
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
  const stateElapsedSeconds = activeShift
    ? Math.max(
        0,
        Math.floor((clock - Date.parse(activeShift.stateEnteredAt)) / 1000),
      )
    : 0
  const stateTimer = formatDuration(stateElapsedSeconds)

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

            <div className="driver-state-panel">
              <p className="eyebrow">CURRENT DRIVER STATE</p>
              <strong>
                {activeShift.driverState === 'going-to-pickup'
                  ? 'Going to Pickup'
                  : activeShift.driverState === 'passenger-onboard'
                    ? 'Start Trip'
                    : 'Fare Entry Required'}
              </strong>
              {activeShift.driverState !== 'fare-pending' && (
                <span className="state-timer" aria-live="off">
                  {stateTimer}
                </span>
              )}

              {activeShift.driverState === 'going-to-pickup' && (
                <SwipeAction
                  label={
                    tripBusy ? 'Please wait…' : 'Swipe right to Start Trip'
                  }
                  onAction={() => void handleStartTrip()}
                />
              )}
              {activeShift.driverState === 'passenger-onboard' && (
                <SwipeAction
                  label={tripBusy ? 'Please wait…' : 'Swipe right to End Trip'}
                  onAction={() => void handleEndTrip()}
                />
              )}
              {activeShift.driverState === 'fare-pending' && (
                <span>
                  Trip ended at{' '}
                  {pendingFareTrip?.endedAt
                    ? new Date(pendingFareTrip.endedAt).toLocaleTimeString()
                    : 'the saved trip end time'}
                  . Submit the fare to begin the next pickup leg.
                </span>
              )}
            </div>

            {activeShift.driverState === 'fare-pending' && (
              <form className="end-shift-form" onSubmit={handleSubmitFare}>
                <label htmlFor="fare-amount">Fare amount (₹)</label>
                <input
                  id="fare-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  required
                  value={fareAmount}
                  onChange={(event) => setFareAmount(event.target.value)}
                  placeholder="Enter fare"
                />
                <label htmlFor="toll-amount">Toll (₹) — optional</label>
                <input
                  id="toll-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={tollAmount}
                  onChange={(event) => setTollAmount(event.target.value)}
                  placeholder="0"
                />
                <label htmlFor="parking-amount">Parking (₹) — optional</label>
                <input
                  id="parking-amount"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={parkingAmount}
                  onChange={(event) => setParkingAmount(event.target.value)}
                  placeholder="0"
                />
                <span className="form-hint">
                  Fare is required. Enter 0 if no fare was collected. Toll and
                  parking can be left blank.
                </span>
                <button type="submit" disabled={fareBusy || !fareAmount.trim()}>
                  {fareBusy ? 'Saving fare…' : 'Save fare and continue'}
                </button>
              </form>
            )}

            {activeShift.driverState === 'going-to-pickup' && (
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
            )}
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
            Starting and ending shifts, and recording trip transitions, works
            without internet. Your active state is restored when you reopen the
            app.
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

import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { calculateFuelQuantity } from '../../domain/fuel/FuelEntry'
import type { FuelLocationSnapshot } from '../../domain/fuel/FuelEntry'
import { driverOperations } from '../../app/driverOperations'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'

function toLocalDateTimeValue(value: Date): string {
  const local = new Date(value.getTime() - value.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

function captureLocation(): Promise<FuelLocationSnapshot | null> {
  if (!('geolocation' in navigator)) return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      navigator.geolocation.getCurrentPosition(
        (position) =>
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: Number.isFinite(position.coords.accuracy)
              ? position.coords.accuracy
              : null,
            capturedAt: new Date(position.timestamp).toISOString(),
          }),
        () => resolve(null),
        { enableHighAccuracy: true, maximumAge: 30_000, timeout: 4_000 },
      )
    } catch {
      resolve(null)
    }
  })
}

function formatAmount(value: number): string {
  return value.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export function FuelShortcut() {
  const [open, setOpen] = useState(false)
  const [amountPaid, setAmountPaid] = useState('')
  const [pricePerKg, setPricePerKg] = useState('')
  const [locationSnapshot, setLocationSnapshot] =
    useState<FuelLocationSnapshot | null>(null)
  const locationCaptureSequence = useRef(0)
  const [odometerKm, setOdometerKm] = useState('')
  const [partialTankFill, setPartialTankFill] = useState(false)
  const [latestOdometerKm, setLatestOdometerKm] = useState<number | null>(null)
  const [activeShiftStartedAt, setActiveShiftStartedAt] = useState<
    string | null
  >(null)
  const [activeShiftStartOdometerKm, setActiveShiftStartOdometerKm] = useState<
    number | null
  >(null)
  const [eventAtLocal, setEventAtLocal] = useState(() =>
    toLocalDateTimeValue(new Date()),
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const amount = Number(amountPaid)
  const unitPrice = Number(pricePerKg)
  const quantity = amountPaid.trim() && pricePerKg.trim() && Number.isFinite(amount) && Number.isFinite(unitPrice) && amount > 0 && unitPrice > 0
    ? calculateFuelQuantity(amount, unitPrice)
    : null

  const openFuelForm = useCallback(async () => {
    setMessage('')
    setEventAtLocal(toLocalDateTimeValue(new Date()))
    setLocationSnapshot(null)
    const captureSequence = ++locationCaptureSequence.current
    void captureLocation().then((snapshot) => {
      if (captureSequence === locationCaptureSequence.current) {
        setLocationSnapshot(snapshot)
      }
    })
    setOpen(true)
    void nativeOverlay.minimize()
    try {
      const [latest, activeShift] = await Promise.all([
        driverOperations.getLatestFuelEntry(),
        driverOperations.getActiveShift(),
      ])
      setLatestOdometerKm(latest?.odometerKm ?? null)
      setActiveShiftStartedAt(activeShift?.startedAt ?? null)
      setActiveShiftStartOdometerKm(activeShift?.startOdometerKm ?? null)
    } catch {
      setMessage(
        'Could not load the previous fuel reference. You can still enter a new reading.',
      )
      setLatestOdometerKm(null)
      setActiveShiftStartedAt(null)
      setActiveShiftStartOdometerKm(null)
    }
  }, [])

  useEffect(() => {
    const openFromOverlay = () => {
      void openFuelForm()
    }
    window.addEventListener('sam-travels:open-fuel-entry', openFromOverlay)
    return () => {
      window.removeEventListener('sam-travels:open-fuel-entry', openFromOverlay)
    }
  }, [openFuelForm])

  function clearFuelDraft() {
    locationCaptureSequence.current += 1
    setAmountPaid('')
    setPricePerKg('')
    setLocationSnapshot(null)
    setOdometerKm('')
    setPartialTankFill(false)
    setEventAtLocal(toLocalDateTimeValue(new Date()))
    setMessage('')
  }

  async function closeFuelForm() {
    if (busy) return
    setOpen(false)
    clearFuelDraft()
    await nativeOverlay.restoreSwipeBarAfterFormSubmit()
  }

  async function submitFuel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage('')
    const now = new Date().toISOString()
    try {
      const eventTime = new Date(eventAtLocal)
      if (!Number.isFinite(eventTime.getTime())) {
        setMessage('Choose a valid refuelling date and time.')
        return
      }
      const result = await driverOperations.recordFuel(
        {
          amountPaid: Number(amountPaid),
          pricePerKg: Number(pricePerKg),
          odometerKm: Number(odometerKm),
          partialTankFill,
          location: locationSnapshot,
        },
        eventTime.toISOString(),
        now,
      )
      if (!result.ok) {
        const messages: Record<typeof result.reason, string> = {
          'invalid-fuel-amount': 'Enter a refill amount greater than zero.',
          'invalid-fuel-price': 'Enter a price per kg greater than zero.',
          'invalid-fuel-odometer': 'Enter a valid odometer reading.',
          'fuel-odometer-before-previous-entry':
            'The odometer cannot be lower than the previous recorded reading.',
          'invalid-fuel-event-time': 'The fuel event time is invalid.',
          'invalid-fuel-recorded-time': 'The recording time is invalid.',
          'fuel-recorded-before-event':
            'The recording time cannot precede the fuel event.',
          'fuel-event-before-active-shift':
            'Fuel event time cannot be before the current shift started.',
          'invalid-fuel-location':
            'The GPS snapshot is invalid. Try saving again.',
        }
        setMessage(messages[result.reason])
        return
      }
      clearFuelDraft()
      setOpen(false)
      await nativeOverlay.restoreSwipeBarAfterFormSubmit()
    } catch {
      setMessage(
        'Fuel was not confirmed as saved. Your entry is still here; check local storage and try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        className="fuel-shortcut-button"
        type="button"
        onClick={() => void openFuelForm()}
        aria-haspopup="dialog"
      >
        Fuel
      </button>

      {open && (
        <div className="fuel-form-backdrop">
          <section
            className="fuel-form-surface"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fuel-entry-title"
          >
            <div className="fuel-form-heading">
              <div>
                <p className="eyebrow">LOCAL FUEL RECORD</p>
                <h2 id="fuel-entry-title">Add CNG refill</h2>
              </div>
              <button
                className="fuel-close-button"
                type="button"
                onClick={() => void closeFuelForm()}
                disabled={busy}
                aria-label="Close fuel entry"
              >
                ×
              </button>
            </div>

            {latestOdometerKm !== null && (
              <p className="fuel-reference">
                Previous fuel odometer:{' '}
                {latestOdometerKm.toLocaleString('en-IN')} km
              </p>
            )}
            {activeShiftStartedAt && (
              <p className="fuel-reference">
                Current shift started{' '}
                {new Date(activeShiftStartedAt).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
                {activeShiftStartOdometerKm !== null &&
                  ` · Start odometer ${activeShiftStartOdometerKm.toLocaleString('en-IN')} km`}
              </p>
            )}

            <form className="fuel-entry-form" onSubmit={submitFuel}>
              <label htmlFor="fuel-odometer">Current odometer (km)</label>
              <input
                id="fuel-odometer"
                type="number"
                inputMode="numeric"
                min="0"
                step="1"
                required
                value={odometerKm}
                onChange={(event) => setOdometerKm(event.target.value)}
                placeholder="Enter actual dashboard reading"
              />

              <label htmlFor="fuel-price">Price per kg (₹)</label>
              <input
                id="fuel-price"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required
                value={pricePerKg}
                onChange={(event) => setPricePerKg(event.target.value)}
                placeholder="e.g. 78.50"
              />

              <label htmlFor="fuel-amount">Refill amount (₹)</label>
              <input
                id="fuel-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required
                value={amountPaid}
                onChange={(event) => setAmountPaid(event.target.value)}
                placeholder="Enter amount paid"
              />

              <label htmlFor="fuel-quantity">Calculated quantity (kg)</label>
              <input
                id="fuel-quantity"
                type="text"
                inputMode="none"
                readOnly
                value={quantity === null ? '' : quantity.toFixed(3)}
                placeholder="Calculated automatically"
              />

              <label htmlFor="fuel-event-at">Refuelled at</label>
              <input
                id="fuel-event-at"
                type="datetime-local"
                required
                value={eventAtLocal}
                onChange={(event) => setEventAtLocal(event.target.value)}
              />

              <label
                className="fuel-partial-toggle"
                htmlFor="fuel-partial-fill"
              >
                <input
                  id="fuel-partial-fill"
                  type="checkbox"
                  checked={partialTankFill}
                  onChange={(event) => setPartialTankFill(event.target.checked)}
                />
                <span>
                  <strong>Partial tank fill</strong>
                  <small>
                    Do not treat this refill as a full-tank mileage boundary.
                  </small>
                </span>
              </label>

              {message && (
                <p className="fuel-form-message" role="status">
                  {message}
                </p>
              )}

              <div className="fuel-form-actions">
                <button
                  className="fuel-save-button"
                  type="submit"
                  disabled={
                    busy ||
                    !amountPaid.trim() ||
                    !pricePerKg.trim() ||
                    !odometerKm.trim()
                  }
                >
                  {busy ? 'Saving fuel…' : 'Save fuel entry'}
                </button>
                <button
                  className="fuel-cancel-button"
                  type="button"
                  onClick={() => void closeFuelForm()}
                  disabled={busy}
                >
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </>
  )
}

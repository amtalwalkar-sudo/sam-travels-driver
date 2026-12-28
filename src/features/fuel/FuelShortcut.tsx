import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { FuelEntryForm } from './FuelEntryForm'
import { calculateFuelQuantity } from '../../domain/fuel/FuelEntry'
import {
  formatBusinessDateTimeInput,
  formatBusinessTimestamp,
  parseBusinessDateTimeInput,
} from '../../domain/shared/BusinessTime'
import { driverOperations } from '../../app/driverOperations'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'
import { captureLocationSnapshot } from '../../infrastructure/platform/LocationSnapshot'

export function FuelShortcut() {
  const [open, setOpen] = useState(false)
  const [amountPaid, setAmountPaid] = useState('')
  const [pricePerKg, setPricePerKg] = useState('')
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
    formatBusinessDateTimeInput(),
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  const amount = Number(amountPaid)
  const unitPrice = Number(pricePerKg)
  const quantity =
    amountPaid.trim() &&
    pricePerKg.trim() &&
    Number.isFinite(amount) &&
    Number.isFinite(unitPrice) &&
    amount > 0 &&
    unitPrice > 0
      ? calculateFuelQuantity(amount, unitPrice)
      : null

  const openFuelForm = useCallback(async () => {
    setMessage('')
    setEventAtLocal(formatBusinessDateTimeInput())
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
    setAmountPaid('')
    setPricePerKg('')
    setOdometerKm('')
    setPartialTankFill(false)
    setEventAtLocal(formatBusinessDateTimeInput())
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
    const now = formatBusinessTimestamp()
    try {
      const eventTime = parseBusinessDateTimeInput(eventAtLocal)
      if (!eventTime || !Number.isFinite(eventTime.getTime())) {
        setMessage('Choose a valid refuelling date and time.')
        return
      }
      // Capture at the save action, not when the form was opened. GPS is
      // best-effort and resolves to null after a short timeout or any failure.
      const location = await captureLocationSnapshot()
      const result = await driverOperations.recordFuel(
        {
          amountPaid: Number(amountPaid),
          pricePerKg: Number(pricePerKg),
          odometerKm: Number(odometerKm),
          partialTankFill,
          location,
        },
        formatBusinessTimestamp(eventTime),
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
    <FuelEntryForm
      open={open}
      amountPaid={amountPaid}
      pricePerKg={pricePerKg}
      odometerKm={odometerKm}
      partialTankFill={partialTankFill}
      latestOdometerKm={latestOdometerKm}
      activeShiftStartedAt={activeShiftStartedAt}
      activeShiftStartOdometerKm={activeShiftStartOdometerKm}
      eventAtLocal={eventAtLocal}
      busy={busy}
      message={message}
      quantity={quantity}
      onOpenFuelForm={() => void openFuelForm()}
      onCloseFuelForm={() => void closeFuelForm()}
      onSubmitFuel={submitFuel}
      onAmountPaidChange={setAmountPaid}
      onPricePerKgChange={setPricePerKg}
      onOdometerKmChange={setOdometerKm}
      onPartialTankFillChange={setPartialTankFill}
      onEventAtLocalChange={setEventAtLocal}
    />
  )
}

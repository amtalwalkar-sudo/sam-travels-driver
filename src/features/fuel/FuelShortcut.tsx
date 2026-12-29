import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { FuelEntryForm } from './FuelEntryForm'
import { calculateFuelQuantity } from '../../domain/fuel/FuelEntry'
import { createEntityId } from '../../domain/shared/EntityId'
import { createOperationId } from '../../application/shared/OperationId'
import {
  formatBusinessDateTimeInput,
  formatBusinessTimestamp,
  parseBusinessDateTimeInput,
} from '../../domain/shared/BusinessTime'
import { driverOperations } from '../../app/driverOperations'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'
import { captureLocationSnapshot } from '../../infrastructure/platform/LocationSnapshot'
import { requestAddressEnrichment } from '../../app/addressEnrichment'
import {
  clearPendingFuelWrite,
  loadPendingFuelWrite,
  savePendingFuelWrite,
  type PendingFuelWrite,
  type PendingFuelWriteLoadResult,
} from './FuelWriteAttemptStore'

function restorePendingFuelWrite(): PendingFuelWriteLoadResult {
  try {
    return typeof window === 'undefined'
      ? { status: 'none' }
      : loadPendingFuelWrite(window.localStorage)
  } catch {
    return { status: 'invalid' }
  }
}

function removeStoredPendingFuelWrite() {
  try {
    if (typeof window !== 'undefined') {
      clearPendingFuelWrite(window.localStorage)
    }
  } catch {
    // A stale copy is safe: replaying the same operation ID is idempotent.
  }
}

export function FuelShortcut() {
  const [pendingFuelWriteLoad] = useState(restorePendingFuelWrite)
  const [pendingFuelWrite, setPendingFuelWrite] =
    useState<PendingFuelWrite | null>(
      pendingFuelWriteLoad.status === 'pending'
        ? pendingFuelWriteLoad.attempt
        : null,
    )
  const [pendingFuelWriteRecoveryBlocked] = useState(
    pendingFuelWriteLoad.status === 'invalid',
  )
  const pendingFuelWriteRef = useRef<PendingFuelWrite | null>(pendingFuelWrite)
  const [open, setOpen] = useState(pendingFuelWriteLoad.status !== 'none')
  const [amountPaid, setAmountPaid] = useState(() =>
    pendingFuelWrite ? String(pendingFuelWrite.submission.amountPaid) : '',
  )
  const [pricePerKg, setPricePerKg] = useState(() =>
    pendingFuelWrite ? String(pendingFuelWrite.submission.pricePerKg) : '',
  )
  const [odometerKm, setOdometerKm] = useState(() =>
    pendingFuelWrite ? String(pendingFuelWrite.submission.odometerKm) : '',
  )
  const [partialTankFill, setPartialTankFill] = useState(
    pendingFuelWrite?.submission.partialTankFill ?? false,
  )
  const [latestOdometerKm, setLatestOdometerKm] = useState<number | null>(null)
  const [activeShiftStartedAt, setActiveShiftStartedAt] = useState<
    string | null
  >(null)
  const [activeShiftStartOdometerKm, setActiveShiftStartOdometerKm] = useState<
    number | null
  >(null)
  const [eventAtLocal, setEventAtLocal] = useState(() =>
    pendingFuelWrite
      ? formatBusinessDateTimeInput(new Date(pendingFuelWrite.eventAt))
      : formatBusinessDateTimeInput(),
  )
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(() => {
    if (pendingFuelWriteLoad.status === 'invalid') {
      return 'A previous fuel save could not be recovered safely. New fuel writes are blocked to avoid a duplicate.'
    }
    return pendingFuelWrite
      ? 'A previous fuel save is waiting to be confirmed. Retry the same save to avoid a duplicate.'
      : ''
  })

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
    if (
      pendingFuelWriteRecoveryBlocked ||
      pendingFuelWriteRef.current !== null
    ) {
      setOpen(true)
      void nativeOverlay.minimize()
      return
    }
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
  }, [pendingFuelWriteRecoveryBlocked])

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
    removeStoredPendingFuelWrite()
    pendingFuelWriteRef.current = null
    setPendingFuelWrite(null)
    setAmountPaid('')
    setPricePerKg('')
    setOdometerKm('')
    setPartialTankFill(false)
    setEventAtLocal(formatBusinessDateTimeInput())
    setMessage('')
  }

  async function closeFuelForm() {
    if (
      busy ||
      pendingFuelWriteRecoveryBlocked ||
      pendingFuelWriteRef.current !== null
    ) {
      return
    }
    setOpen(false)
    clearFuelDraft()
    await nativeOverlay.restoreSwipeBarAfterFormSubmit()
  }

  async function submitFuel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (pendingFuelWriteRecoveryBlocked) {
      setMessage(
        'A previous fuel save could not be recovered safely. No new fuel write was submitted to avoid a duplicate. Keep app data intact and contact support.',
      )
      return
    }
    setBusy(true)
    setMessage('')
    try {
      let attempt = pendingFuelWriteRef.current
      if (!attempt) {
        const now = formatBusinessTimestamp()
        const eventTime = parseBusinessDateTimeInput(eventAtLocal)
        if (!eventTime || !Number.isFinite(eventTime.getTime())) {
          setMessage('Choose a valid refuelling date and time.')
          return
        }
        // Capture once per logical write. If the bridge reports an uncertain
        // result, retry the exact payload and operation identity; do not take
        // a new GPS point or generate a new receipt key.
        const location = await captureLocationSnapshot()
        attempt = {
          submission: {
            amountPaid: Number(amountPaid),
            pricePerKg: Number(pricePerKg),
            odometerKm: Number(odometerKm),
            partialTankFill,
            location,
          },
          eventAt: formatBusinessTimestamp(eventTime),
          recordedAt: now,
          identity: {
            entryId: createEntityId(),
            operationId: createOperationId(),
          },
        }
        try {
          if (typeof window === 'undefined') {
            throw new Error('Fuel retry storage is unavailable')
          }
          savePendingFuelWrite(attempt, window.localStorage)
        } catch {
          setMessage(
            'Fuel was not submitted because its safe retry details could not be stored. Please try again.',
          )
          return
        }
        pendingFuelWriteRef.current = attempt
        setPendingFuelWrite(attempt)
      }

      const result = await driverOperations.recordFuel(
        attempt.submission,
        attempt.eventAt,
        attempt.recordedAt,
        attempt.identity,
      )
      if (!result.ok) {
        removeStoredPendingFuelWrite()
        pendingFuelWriteRef.current = null
        setPendingFuelWrite(null)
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
      if (attempt.submission.location) requestAddressEnrichment()
      clearFuelDraft()
      setOpen(false)
      try {
        await nativeOverlay.restoreSwipeBarAfterFormSubmit()
      } catch {
        setMessage(
          'Fuel was saved locally. The floating driver bar could not be restored.',
        )
      }
    } catch {
      // A bridge failure can occur after SQLite committed. Keep the exact
      // entry ID, operation ID, timestamps and GPS payload locked for replay.
      setMessage(
        'The save result is uncertain. Your entry is retained in this form; retry the unchanged save to confirm it safely.',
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
      locked={pendingFuelWrite !== null || pendingFuelWriteRecoveryBlocked}
      recoveryBlocked={pendingFuelWriteRecoveryBlocked}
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

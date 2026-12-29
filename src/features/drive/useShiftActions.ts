import { useState } from 'react'
import type { FormEvent } from 'react'
import { Capacitor } from '@capacitor/core'
import type { Shift } from '../../domain/shift/Shift'
import { driverOperations } from '../../app/driverOperations'
import { captureLocationSnapshot } from '../../infrastructure/platform/LocationSnapshot'
import { formatBusinessTimestamp } from '../../domain/shared/BusinessTime'
import { requestAddressEnrichment } from '../../app/addressEnrichment'

interface Options {
  setActiveShift: (shift: Shift | null) => void
  setPreviousShift: (shift: Shift | null) => void
  setOdometer: (value: string) => void
  setOdometerConfirmed: (value: boolean) => void
  setEndOdometer: (value: string) => void
  setMessage: (message: string) => void
  startOverlayForActiveShift: () => Promise<void>
  stopOverlayAfterShiftEnd: () => Promise<void>
}

export function useShiftActions(options: Options) {
  const [saving, setSaving] = useState(false)
  const [ending, setEnding] = useState(false)

  async function startShift(
    event: FormEvent<HTMLFormElement>,
    odometer: string,
  ) {
    event.preventDefault()
    options.setMessage('')
    setSaving(true)
    try {
      const startedAt = formatBusinessTimestamp()
      const startLocation = await captureLocationSnapshot().catch(() => null)
      const result = await driverOperations.startShift(
        startedAt,
        Number(odometer),
        startLocation,
      )
      if (result.ok) {
        if (startLocation) requestAddressEnrichment()
        options.setActiveShift(result.shift)
        options.setPreviousShift(null)
        options.setEndOdometer('')
        options.setMessage('Shift saved on this device.')
        try {
          await options.startOverlayForActiveShift()
        } catch {
          options.setMessage(
            'Shift saved on this device, but the floating overlay could not start.',
          )
        }
      } else if (result.reason === 'shift-already-active') {
        options.setMessage('A shift is already active.')
      } else if (result.reason === 'invalid-start-odometer') {
        options.setMessage('Enter a valid non-negative odometer reading.')
      } else if (result.reason === 'start-odometer-before-previous-close') {
        options.setMessage(
          'Starting odometer cannot be lower than the previous shift closing reading.',
        )
      } else {
        options.setMessage('The start time is invalid.')
      }
    } catch {
      options.setMessage(
        'The shift could not be saved. Your existing data has been preserved.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function endShift(
    event: FormEvent<HTMLFormElement>,
    endOdometer: string,
  ) {
    event.preventDefault()
    options.setMessage('')
    setEnding(true)
    try {
      const endedAt = formatBusinessTimestamp()
      const endLocation = await captureLocationSnapshot().catch(() => null)
      const result = await driverOperations.endShift(
        endedAt,
        Number(endOdometer),
        endLocation,
      )
      if (!result.ok) {
        if (result.reason === 'shift-not-active')
          options.setMessage('There is no active shift to end.')
        else if (result.reason === 'end-odometer-before-start')
          options.setMessage(
            'Closing odometer cannot be lower than the starting odometer.',
          )
        else if (result.reason === 'end-before-start')
          options.setMessage(
            'The shift end time cannot be before its start time.',
          )
        else if (result.reason === 'trip-in-progress')
          options.setMessage('End the passenger trip before ending the shift.')
        else if (
          result.reason === 'shift-end-failed-after-pickup-cancellation'
        ) {
          options.setActiveShift(result.shift)
          options.setMessage(
            'The unfinished pickup was recorded as a zero-fee driver cancellation. The shift remains active in Idle; retry End Shift.',
          )
        } else if (result.reason === 'pickup-in-progress')
          options.setMessage(
            'Resolve the pickup at the current location before ending the shift.',
          )
        else if (result.reason === 'fare-pending')
          options.setMessage('Submit the pending fare before ending the shift.')
        else {
          options.setMessage('Enter a valid closing odometer reading.')
        }
        return
      }
      if (endLocation) requestAddressEnrichment()
      options.setActiveShift(null)
      options.setPreviousShift(result.shift)
      options.setOdometer(String(result.shift.endOdometerKm))
      options.setOdometerConfirmed(false)
      options.setEndOdometer('')
      options.setMessage('Shift ended and saved on this device.')
      if (Capacitor.isNativePlatform()) {
        try {
          await options.stopOverlayAfterShiftEnd()
        } catch {
          options.setMessage(
            'Shift ended and saved, but the floating overlay could not close automatically.',
          )
        }
      }
    } catch {
      options.setMessage(
        'The shift could not be ended. Your existing data has been preserved.',
      )
    } finally {
      setEnding(false)
    }
  }

  return { saving, ending, startShift, endShift }
}

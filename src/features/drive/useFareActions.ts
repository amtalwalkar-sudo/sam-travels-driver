import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { driverOperations } from '../../app/driverOperations'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'

interface Options {
  setActiveShift: (shift: Shift | null) => void
  setPendingFareTrip: (trip: Trip | null) => void
  setMessage: (message: string) => void
}

function persistenceErrorMessage(error: unknown): string {
  if (!(error instanceof Error) || !error.message.trim()) {
    return 'The local database did not confirm the fare save.'
  }
  return error.message.replace(/\\s+/g, ' ').trim().slice(0, 160)
}

export function useFareActions(options: Options) {
  const [fareAmount, setFareAmount] = useState('')
  const [tollAmount, setTollAmount] = useState('')
  const [parkingAmount, setParkingAmount] = useState('')
  const [fareBusy, setFareBusy] = useState(false)

  async function submitFare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!fareAmount.trim()) return
    options.setMessage('')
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
        options.setMessage(
          result.reason === 'fare-not-pending'
            ? 'There is no fare waiting to be submitted.'
            : result.reason === 'trip-not-found'
              ? 'The trip record could not be found. Your data is unchanged.'
              : result.reason === 'fare-time-before-trip-end'
                ? 'The fare time is earlier than the trip end. Check your device clock.'
                : 'Please check the fare, toll and parking amounts.',
        )
        return
      }
      options.setActiveShift(result.shift)
      options.setPendingFareTrip(null)
      setFareAmount('')
      setTollAmount('')
      setParkingAmount('')
      await nativeOverlay.restoreSwipeBarAfterFormSubmit()
      options.setMessage(
        'Fare saved on this device. Ready for the next pickup.',
      )
    } catch (error) {
      options.setMessage(
        `Fare save failed: ${persistenceErrorMessage(error)}. Your trip remains pending; your entries have been kept.`,
      )
    } finally {
      setFareBusy(false)
    }
  }

  return {
    fareAmount,
    setFareAmount,
    tollAmount,
    setTollAmount,
    parkingAmount,
    setParkingAmount,
    fareBusy,
    submitFare,
  }
}

import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { driverOperations } from '../../app/driverOperations'

interface Options {
  setActiveShift: (shift: Shift | null) => void
  setPendingFareTrip: (trip: Trip | null) => void
  setMessage: (message: string) => void
}

export function useFareActions(options: Options) {
  const [fareAmount, setFareAmount] = useState('')
  const [tollAmount, setTollAmount] = useState('')
  const [parkingAmount, setParkingAmount] = useState('')
  const [fareBusy, setFareBusy] = useState(false)

  async function submitFare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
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
              : 'Please check the fare, toll and parking amounts.',
        )
        return
      }
      options.setActiveShift(result.shift)
      options.setPendingFareTrip(null)
      setFareAmount('')
      setTollAmount('')
      setParkingAmount('')
      options.setMessage(
        'Fare saved on this device. Ready for the next pickup.',
      )
    } catch {
      options.setMessage(
        'Fare could not be saved. The trip remains safely pending; retry when ready.',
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

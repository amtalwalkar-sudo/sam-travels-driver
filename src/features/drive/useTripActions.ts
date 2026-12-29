import { useState } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { driverOperations } from '../../app/driverOperations'
import { captureLocationSnapshot } from '../../infrastructure/platform/LocationSnapshot'
import { formatBusinessTimestamp } from '../../domain/shared/BusinessTime'
import { requestAddressEnrichment } from '../../app/addressEnrichment'

interface Options {
  setActiveShift: (shift: Shift | null) => void
  setPendingFareTrip: (trip: Trip | null) => void
  setMessage: (message: string) => void
}

export function useTripActions(options: Options) {
  const [tripBusy, setTripBusy] = useState(false)

  async function startPickupLeg() {
    options.setMessage('')
    setTripBusy(true)
    try {
      const location = await captureLocationSnapshot()
      const result = await driverOperations.startPickupLeg(
        formatBusinessTimestamp(),
        location,
      )
      if (result.ok) {
        if (location) requestAddressEnrichment()
        options.setActiveShift(result.shift)
        options.setMessage('Pickup leg started.')
      } else if (result.reason === 'shift-not-active') {
        options.setMessage('Start a shift before going to pickup.')
      } else {
        options.setMessage('Go to Pickup is only available while Idle.')
      }
    } catch {
      options.setMessage(
        'The pickup leg could not be saved. Your shift remains unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  async function arriveAtPickup() {
    options.setMessage('')
    setTripBusy(true)
    try {
      const arrivedAt = formatBusinessTimestamp()
      const location = await captureLocationSnapshot().catch(() => null)
      const result = await driverOperations.arriveAtPickup(arrivedAt, location)
      if (result.ok) {
        if (location) requestAddressEnrichment()
        options.setActiveShift(result.shift)
        options.setMessage(
          'Arrived at pickup. Start the trip when the passenger boards.',
        )
      } else if (result.reason === 'shift-not-active') {
        options.setMessage('There is no active shift.')
      } else {
        options.setMessage(
          'Arrival can only be recorded while Going to Pickup.',
        )
      }
    } catch {
      options.setMessage(
        'Arrival could not be saved. Your current state is unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  async function startTrip() {
    options.setMessage('')
    setTripBusy(true)
    try {
      const location = await captureLocationSnapshot()
      const result = await driverOperations.startTrip(
        formatBusinessTimestamp(),
        location,
      )
      if (result.ok) {
        if (location) requestAddressEnrichment()
        options.setActiveShift(result.shift)
        options.setMessage('Passenger trip started.')
      } else if (result.reason === 'shift-not-active') {
        options.setMessage('Start a shift before starting a passenger trip.')
      } else if (result.reason === 'trip-already-active') {
        options.setMessage('A passenger trip is already active.')
      } else if (result.reason === 'fare-pending') {
        options.setMessage(
          'Submit the previous fare before starting another trip.',
        )
      } else if (result.reason === 'event-before-state') {
        options.setMessage(
          'The trip start time is earlier than the current pickup leg.',
        )
      } else if (result.reason === 'invalid-event-time') {
        options.setMessage('The trip start time is invalid.')
      } else {
        options.setMessage('Start the ride only while At Pickup.')
      }
    } catch {
      options.setMessage(
        'The trip could not be saved. Your shift remains unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  async function endTrip() {
    options.setMessage('')
    setTripBusy(true)
    try {
      const location = await captureLocationSnapshot()
      const result = await driverOperations.endTrip(
        formatBusinessTimestamp(),
        location,
      )
      if (result.ok) {
        if (location) requestAddressEnrichment()
        options.setActiveShift(result.shift)
        options.setPendingFareTrip(result.trip)
        options.setMessage('Trip ended. Fare entry is now required.')
      } else if (result.reason === 'shift-not-active') {
        options.setMessage('There is no active shift.')
      } else if (result.reason === 'no-active-trip') {
        options.setMessage('There is no passenger trip to end.')
      } else if (result.reason === 'trip-not-found') {
        options.setMessage('The active trip record could not be found.')
      } else if (result.reason === 'end-before-start') {
        options.setMessage('Trip end time cannot be before passenger boarding.')
      } else {
        options.setMessage(
          'The trip could not be ended with the supplied time.',
        )
      }
    } catch {
      options.setMessage(
        'The trip could not be saved. Your current state is unchanged.',
      )
    } finally {
      setTripBusy(false)
    }
  }

  return { tripBusy, startPickupLeg, arriveAtPickup, startTrip, endTrip }
}

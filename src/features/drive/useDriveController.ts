import { Capacitor } from '@capacitor/core'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'
import { driverOperations } from '../../app/driverOperations'

export function formatDuration(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
}

export function useDriveController() {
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
            if (mounted)
              setMessage('The previous closing odometer could not be loaded.')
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
        if (mounted)
          setMessage('Local storage unavailable; existing data is unchanged.')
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
      } else if (result.reason === 'shift-already-active')
        setMessage('A shift is already active.')
      else if (result.reason === 'invalid-start-odometer')
        setMessage('Enter a valid non-negative odometer reading.')
      else setMessage('The start time is invalid.')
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
        if (result.reason === 'shift-not-active')
          setMessage('There is no active shift to end.')
        else if (result.reason === 'end-odometer-before-start')
          setMessage(
            'Closing odometer cannot be lower than the starting odometer.',
          )
        else if (result.reason === 'end-before-start')
          setMessage('The shift end time cannot be before its start time.')
        else if (result.reason === 'trip-in-progress')
          setMessage('End the passenger trip before ending the shift.')
        else if (result.reason === 'fare-pending')
          setMessage('Submit the pending fare before ending the shift.')
        else setMessage('Enter a valid closing odometer reading.')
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
      } else if (result.reason === 'shift-not-active')
        setMessage('Start a shift before starting a passenger trip.')
      else if (result.reason === 'trip-already-active')
        setMessage('A passenger trip is already active.')
      else if (result.reason === 'fare-pending')
        setMessage('Submit the previous fare before starting another trip.')
      else if (result.reason === 'event-before-state')
        setMessage(
          'The trip start time is earlier than the current pickup leg.',
        )
      else if (result.reason === 'invalid-event-time')
        setMessage('The trip start time is invalid.')
      else setMessage('The driver is not in Going to Pickup.')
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
      } else if (result.reason === 'shift-not-active')
        setMessage('There is no active shift.')
      else if (result.reason === 'no-active-trip')
        setMessage('There is no passenger trip to end.')
      else if (result.reason === 'trip-not-found')
        setMessage('The active trip record could not be found.')
      else if (result.reason === 'end-before-start')
        setMessage('Trip end time cannot be before passenger boarding.')
      else setMessage('The trip could not be ended with the supplied time.')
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

  return {
    activeShift,
    pendingFareTrip,
    fareAmount,
    setFareAmount,
    tollAmount,
    setTollAmount,
    parkingAmount,
    setParkingAmount,
    fareBusy,
    previousShift,
    odometer,
    setOdometer,
    odometerConfirmed,
    setOdometerConfirmed,
    endOdometer,
    setEndOdometer,
    loading,
    saving,
    ending,
    tripBusy,
    message,
    overlaySupported,
    overlayPermission,
    overlayRunning,
    overlayBusy,
    needsPreviousConfirmation,
    stateTimer: formatDuration(stateElapsedSeconds),
    handleStartShift,
    handleEndShift,
    handleStartTrip,
    handleEndTrip,
    handleSubmitFare,
    handleOverlayControl,
  }
}

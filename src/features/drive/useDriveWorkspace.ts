import { useEffect, useState } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { driverOperations } from '../../app/driverOperations'

export function useDriveWorkspace() {
  const [activeShift, setActiveShift] = useState<Shift | null>(null)
  const [pendingFareTrip, setPendingFareTrip] = useState<Trip | null>(null)
  const [previousShift, setPreviousShift] = useState<Shift | null>(null)
  const [odometer, setOdometer] = useState('')
  const [odometerConfirmed, setOdometerConfirmed] = useState(false)
  const [endOdometer, setEndOdometer] = useState('')
  const [loading, setLoading] = useState(true)
  const [workspaceRestored, setWorkspaceRestored] = useState(false)
  const [message, setMessage] = useState('')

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
        if (mounted) setWorkspaceRestored(true)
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

  return {
    activeShift,
    setActiveShift,
    pendingFareTrip,
    setPendingFareTrip,
    previousShift,
    setPreviousShift,
    odometer,
    setOdometer,
    odometerConfirmed,
    setOdometerConfirmed,
    endOdometer,
    setEndOdometer,
    loading,
    workspaceRestored,
    message,
    setMessage,
  }
}

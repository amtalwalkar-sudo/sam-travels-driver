import { useEffect, useState } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { driverOperations } from '../../app/driverOperations'
import { restoreDriveWorkspace } from './restoreDriveWorkspace'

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
    void restoreDriveWorkspace(
      driverOperations,
      {
        setActiveShift,
        setPendingFareTrip,
        setPreviousShift,
        setOdometer,
        setOdometerConfirmed,
        setWorkspaceRestored,
        setMessage,
        setLoading,
      },
      () => mounted,
    )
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

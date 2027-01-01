import { useEffect, useRef, useState } from 'react'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { useDriverRuntime } from '../../runtime/DriverRuntimeContext'
import { restoreDriveWorkspace } from './restoreDriveWorkspace'

export function shouldRefreshDriveWorkspace(
  activeShift: Shift | null,
  visibilityState: DocumentVisibilityState,
  screenActive = true,
): boolean {
  return (
    screenActive &&
    activeShift !== null &&
    visibilityState === 'visible'
  )
}

export function useDriveWorkspace({
  screenActive = true,
}: { screenActive?: boolean } = {}) {
  const { operations } = useDriverRuntime()
  const [activeShift, setActiveShift] = useState<Shift | null>(null)
  const activeShiftRef = useRef<Shift | null>(null)
  activeShiftRef.current = activeShift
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
    let refreshGeneration = 0
    const restore = () => {
      const generation = ++refreshGeneration
      void restoreDriveWorkspace(
        operations,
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
        () => mounted && generation === refreshGeneration,
      )
    }

    restore()
    // The floating service may change the shared SQLite state while this
    // WebView is backgrounded. Re-read through the same engine on return.
    const refreshWhenForegrounded = () => {
      if (document.visibilityState === 'visible') restore()
    }
    window.addEventListener('focus', refreshWhenForegrounded)
    document.addEventListener('visibilitychange', refreshWhenForegrounded)
    // Keep the bounded visible-active poll: the overlay runs in its own
    // WebView, so a cross-surface notification could be missed while the main
    // Activity is backgrounded or recreated. Startup and focus/visibility
    // reconciliation plus this same-SQLite read avoid stale state without a
    // second event-delivery subsystem.
    const refreshTimer = screenActive
      ? window.setInterval(() => {
          // The overlay can only change workflow state during an active shift.
          // Avoid restoring the setup screen every second: that would repeatedly
          // overwrite a driver's edited next-shift starting odometer.
          if (
            shouldRefreshDriveWorkspace(
              activeShiftRef.current,
              document.visibilityState,
              screenActive,
            )
          ) {
            restore()
          }
        }, 1000)
      : undefined

    return () => {
      mounted = false
      if (refreshTimer !== undefined) window.clearInterval(refreshTimer)
      window.removeEventListener('focus', refreshWhenForegrounded)
      document.removeEventListener('visibilitychange', refreshWhenForegrounded)
    }
  // Reconcile immediately when Drive becomes the selected screen. While
  // another feature is selected, keep startup/focus/visibility recovery but
  // suspend the one-second poll; the native overlay continues independently.
  }, [operations, screenActive])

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

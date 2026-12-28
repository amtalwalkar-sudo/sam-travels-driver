import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import {
  addDriverStateChangeListener,
} from '../../infrastructure/persistence/native/NativeDriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import { driverOperations } from '../../app/driverOperations'
import { restoreDriveWorkspace } from './restoreDriveWorkspace'

export function shouldRefreshDriveWorkspace(
  activeShift: Shift | null,
  visibilityState: DocumentVisibilityState,
): boolean {
  return activeShift !== null && visibilityState === 'visible'
}

export function shouldReconcileDriveWorkspaceOnNativeEvent(
  source: string | undefined,
  visibilityState: DocumentVisibilityState,
): boolean {
  return source === 'overlay' && visibilityState === 'visible'
}

export function useDriveWorkspace() {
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
    let nativeStateListener: PluginListenerHandle | null = null
    const restore = () => {
      const generation = ++refreshGeneration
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
        () => mounted && generation === refreshGeneration,
      )
    }

    restore()
    if (Capacitor.isNativePlatform()) {
      void addDriverStateChangeListener((event) => {
        // Events are wake-up signals only. Always re-read authoritative
        // SQLite state; never apply stale or out-of-order event payloads.
        if (
          shouldReconcileDriveWorkspaceOnNativeEvent(
            event.source,
            document.visibilityState,
          )
        ) {
          restore()
        }
      })
        .then((handle) => {
          if (!mounted) {
            void handle.remove()
            return
          }
          nativeStateListener = handle
        })
        .catch(() => {
          // Foreground reconciliation and bounded polling remain fallbacks.
        })
    }
    // The floating service may change the shared SQLite state while this
    // WebView is backgrounded. Re-read through the same engine on return.
    const refreshWhenForegrounded = () => {
      if (document.visibilityState === 'visible') restore()
    }
    window.addEventListener('focus', refreshWhenForegrounded)
    document.addEventListener('visibilitychange', refreshWhenForegrounded)
    // The Android overlay writes directly through the same SQLite-backed
    // operations engine while this WebView can remain visible underneath it.
    // Focus/visibility events do not fire when a floating overlay changes
    // state, so reconcile the workspace periodically while the PWA is visible.
    const refreshTimer = window.setInterval(() => {
      // The overlay can only change workflow state during an active shift.
      // Avoid restoring the setup screen every second: that would repeatedly
      // overwrite a driver's edited next-shift starting odometer.
      if (
        shouldRefreshDriveWorkspace(
          activeShiftRef.current,
          document.visibilityState,
        )
      ) {
        restore()
      }
    }, 1000)

    return () => {
      mounted = false
      if (nativeStateListener) void nativeStateListener.remove()
      window.clearInterval(refreshTimer)
      window.removeEventListener('focus', refreshWhenForegrounded)
      document.removeEventListener('visibilitychange', refreshWhenForegrounded)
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

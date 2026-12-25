import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import type { Shift } from '../../domain/shift/Shift'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'

interface Options {
  activeShift: Shift | null
  loading: boolean
  workspaceRestored: boolean
  setMessage: (message: string) => void
}

export function useDriveOverlay({
  activeShift,
  loading,
  workspaceRestored,
  setMessage,
}: Options) {
  const [overlaySupported, setOverlaySupported] = useState(false)
  const [overlayPermission, setOverlayPermission] = useState(false)
  const [overlayRunning, setOverlayRunning] = useState(false)
  const [overlayBusy, setOverlayBusy] = useState(false)
  const initialSyncStarted = useRef(false)

  useEffect(() => {
    if (
      loading ||
      !workspaceRestored ||
      !Capacitor.isNativePlatform() ||
      initialSyncStarted.current
    ) {
      return
    }
    initialSyncStarted.current = true
    let mounted = true

    async function synchronizeOverlay() {
      try {
        const status = await nativeOverlay.getStatus()
        if (!mounted) return
        setOverlaySupported(status.supported)
        setOverlayPermission(status.permissionGranted)
        setOverlayRunning(status.running)

        if (activeShift && status.permissionGranted && !status.running) {
          await nativeOverlay.start()
          if (mounted) setOverlayRunning(true)
        } else if (!activeShift && status.running) {
          await nativeOverlay.stop()
          if (mounted) setOverlayRunning(false)
        }
      } catch {
        if (mounted) {
          setMessage('Local storage unavailable; existing data is unchanged.')
        }
      }
    }

    void synchronizeOverlay()
    return () => {
      mounted = false
    }
  }, [activeShift, loading, workspaceRestored])

  async function startForActiveShift() {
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

  async function enableOverlay(activeShiftNow: Shift | null) {
    setOverlayBusy(true)
    setMessage('')
    try {
      let permissionGranted = overlayPermission
      if (!permissionGranted) {
        const result = await nativeOverlay.requestPermission()
        permissionGranted = result.permissionGranted
        setOverlayPermission(permissionGranted)
      }
      if (permissionGranted && activeShiftNow) {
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

  async function stopAfterShiftEnd() {
    if (!Capacitor.isNativePlatform()) return
    try {
      await nativeOverlay.stop()
      setOverlayRunning(false)
    } catch {
      setMessage(
        'Shift ended and saved. The floating bar may need to be closed manually.',
      )
    }
  }

  return {
    overlaySupported,
    overlayPermission,
    overlayRunning,
    overlayBusy,
    startForActiveShift,
    enableOverlay,
    stopAfterShiftEnd,
  }
}

import { useEffect, useRef } from 'react'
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

        if (activeShift && status.permissionGranted && !status.running) {
          await nativeOverlay.start()
        } else if (!activeShift && status.running) {
          await nativeOverlay.stop()
        }
      } catch {
        if (mounted) {
          setMessage('The floating driver bar could not be synchronized. Your shift data is safe.')
        }
      }
    }

    void synchronizeOverlay()
    return () => {
      mounted = false
    }
  }, [activeShift, loading, workspaceRestored, setMessage])

  async function startForActiveShift() {
    if (!Capacitor.isNativePlatform()) return
    try {
      const status = await nativeOverlay.getStatus()
      if (status.permissionGranted) {
        await nativeOverlay.start()
        setMessage('Shift saved locally. The floating driver bar is active.')
      } else {
        setMessage(
          'Shift saved locally. The floating bar permission was not granted; you can continue without it.',
        )
      }
    } catch {
      setMessage(
        'Shift saved locally, but the floating bar could not start. Your shift is safe.',
      )
    }
  }

  async function stopAfterShiftEnd() {
    if (!Capacitor.isNativePlatform()) return
    try {
      await nativeOverlay.stop()
    } catch {
      setMessage(
        'Shift ended and saved. The floating bar may need to be closed manually.',
      )
    }
  }

  return {
    startForActiveShift,
    stopAfterShiftEnd,
  }
}

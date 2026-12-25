import { useCallback, useEffect, useRef } from 'react'
import { Capacitor } from '@capacitor/core'
import type { Shift } from '../../domain/shift/Shift'
import { nativeOverlay } from '../../infrastructure/platform/OverlayControl'
import { getOverlayLifecycleAction } from './overlayLifecycle'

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
  const generation = useRef(0)
  const syncQueue = useRef<Promise<void>>(Promise.resolve())
  const hasActiveShift = activeShift !== null

  const synchronize = useCallback(() => {
    if (loading || !workspaceRestored || !Capacitor.isNativePlatform()) {
      return
    }

    const currentGeneration = ++generation.current
    const task = syncQueue.current.then(async () => {
      if (currentGeneration !== generation.current) return
      try {
        const status = await nativeOverlay.getStatus()
        if (
          currentGeneration !== generation.current ||
          !status.supported
        ) {
          return
        }

        const action = getOverlayLifecycleAction({
          hasActiveShift,
          permissionGranted: status.permissionGranted,
          running: status.running,
          supported: status.supported,
        })

        if (action === 'start') {
          await nativeOverlay.start()
        } else if (action === 'stop') {
          await nativeOverlay.stop()
        }
      } catch {
        if (currentGeneration === generation.current) {
          setMessage(
            'The floating driver bar could not be synchronized. Your shift data is safe.',
          )
        }
      }
    })
    syncQueue.current = task.catch(() => undefined)
    return task
  }, [hasActiveShift, loading, workspaceRestored, setMessage])

  useEffect(() => {
    void synchronize()
  }, [synchronize])

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return

    const synchronizeWhenForegrounded = () => {
      if (document.visibilityState === 'visible') void synchronize()
    }

    window.addEventListener('focus', synchronizeWhenForegrounded)
    document.addEventListener('visibilitychange', synchronizeWhenForegrounded)
    return () => {
      window.removeEventListener('focus', synchronizeWhenForegrounded)
      document.removeEventListener(
        'visibilitychange',
        synchronizeWhenForegrounded,
      )
    }
  }, [synchronize])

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

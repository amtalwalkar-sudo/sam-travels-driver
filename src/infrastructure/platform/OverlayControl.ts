import { Capacitor, registerPlugin } from '@capacitor/core'

interface OverlayStatus {
  supported: boolean
  permissionGranted: boolean
  running: boolean
}

interface OverlayControlPlugin {
  getStatus(): Promise<OverlayStatus>
  requestPermission(): Promise<{ permissionGranted: boolean }>
  start(): Promise<{ started: boolean }>
  stop(): Promise<{ stopped: boolean }>
  expand(): Promise<{ expanded: boolean }>
  minimize(): Promise<{ minimized: boolean }>
  consumePendingAction(): Promise<{ action: string | null }>
}

const overlayControl = registerPlugin<OverlayControlPlugin>('OverlayControl')

export const nativeOverlay = {
  getStatus: () => overlayControl.getStatus(),
  requestPermission: () => overlayControl.requestPermission(),
  start: () => overlayControl.start(),
  stop: () => overlayControl.stop(),
  consumePendingAction: () => overlayControl.consumePendingAction(),
  minimize: async () => {
    if (!Capacitor.isNativePlatform()) return
    try {
      await overlayControl.minimize()
    } catch {
      // The shared PWA form remains usable if overlay minimisation fails.
    }
  },
  restoreSwipeBarAfterFormSubmit: async () => {
    if (!Capacitor.isNativePlatform()) return
    try {
      await overlayControl.expand()
    } catch {
      // Overlay presentation must never change the result of a committed save.
    }
  },
}

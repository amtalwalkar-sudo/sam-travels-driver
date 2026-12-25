import { registerPlugin } from '@capacitor/core'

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
  consumePendingAction(): Promise<{ action: string | null }>
}

const overlayControl = registerPlugin<OverlayControlPlugin>('OverlayControl')

export const nativeOverlay = {
  getStatus: () => overlayControl.getStatus(),
  requestPermission: () => overlayControl.requestPermission(),
  start: () => overlayControl.start(),
  stop: () => overlayControl.stop(),
  consumePendingAction: () => overlayControl.consumePendingAction(),
}

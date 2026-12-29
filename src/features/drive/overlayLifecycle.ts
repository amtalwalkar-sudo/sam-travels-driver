interface OverlayLifecycleState {
  hasActiveShift: boolean
  permissionGranted: boolean
  running: boolean
  supported: boolean
}

export type OverlayLifecycleAction = 'start' | 'stop' | 'none'

/**
 * Keep the native companion aligned with durable shift state.
 * Permission is optional; an active shift must never be blocked by it.
 */
export function getOverlayLifecycleAction(
  state: OverlayLifecycleState,
): OverlayLifecycleAction {
  if (!state.supported) return 'none'

  const shouldRun = state.hasActiveShift && state.permissionGranted
  if (shouldRun && !state.running) return 'start'
  if (!shouldRun && state.running) return 'stop'
  return 'none'
}

import { useEffect } from 'react'
import { useDriveClock } from './useDriveClock'
import { useDriveWorkspace } from './useDriveWorkspace'
import { useDriveOverlay } from './useDriveOverlay'
import { useShiftActions } from './useShiftActions'
import { useTripActions } from './useTripActions'
import { useFareActions } from './useFareActions'
import { useCancellationActions } from './useCancellationActions'
import { useDriverRuntime } from '../../runtime/DriverRuntimeContext'

export function useDriveController({
  screenActive = true,
}: { screenActive?: boolean } = {}) {
  const runtime = useDriverRuntime()
  const workspace = useDriveWorkspace()
  const stateTimer = useDriveClock(
    workspace.activeShift?.stateEnteredAt,
    screenActive,
  )
  const overlay = useDriveOverlay({
    activeShift: workspace.activeShift,
    loading: workspace.loading,
    workspaceRestored: workspace.workspaceRestored,
    setMessage: workspace.setMessage,
  })
  const shifts = useShiftActions({
    setActiveShift: workspace.setActiveShift,
    setPreviousShift: workspace.setPreviousShift,
    setOdometer: workspace.setOdometer,
    setOdometerConfirmed: workspace.setOdometerConfirmed,
    setEndOdometer: workspace.setEndOdometer,
    setMessage: workspace.setMessage,
    startOverlayForActiveShift: overlay.startForActiveShift,
    stopOverlayAfterShiftEnd: overlay.stopAfterShiftEnd,
  })
  const trips = useTripActions({
    setActiveShift: workspace.setActiveShift,
    setPendingFareTrip: workspace.setPendingFareTrip,
    setMessage: workspace.setMessage,
  })
  const restoreSwipeBarAfterFormSubmit = () =>
    runtime.overlay.restoreSwipeBarAfterFormSubmit()

  const cancellations = useCancellationActions({
    activeShift: workspace.activeShift,
    setActiveShift: workspace.setActiveShift,
    setMessage: workspace.setMessage,
    restoreSwipeBarAfterFormSubmit,
  })
  const fares = useFareActions({
    activeShift: workspace.activeShift,
    pendingFareTrip: workspace.pendingFareTrip,
    setActiveShift: workspace.setActiveShift,
    setPendingFareTrip: workspace.setPendingFareTrip,
    setMessage: workspace.setMessage,
    restoreSwipeBarAfterFormSubmit,
  })

  useEffect(() => {
    if (!workspace.activeShift) return
    let mounted = true
    const consumeOverlayAction = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const result = await runtime.overlay.consumePendingAction()
        if (!mounted) return
        if (result.action === 'go-to-pickup') {
          if (workspace.activeShift?.driverState === 'idle') {
            await trips.startPickupLeg()
          }
        } else if (result.action === 'start-trip') {
          if (workspace.activeShift?.driverState === 'at-pickup') {
            await trips.startTrip()
          }
        } else if (result.action === 'end-trip') {
          if (workspace.activeShift?.driverState === 'passenger-onboard') {
            await trips.endTrip()
          }
        } else if (result.action === 'cancel-pickup') {
          if (workspace.activeShift?.driverState === 'at-pickup') {
            cancellations.openCancellationForm()
          }
        }
      } catch {
        // Overlay handoff is optional outside the native Android app.
      }
    }
    void consumeOverlayAction()
    window.addEventListener('focus', consumeOverlayAction)
    document.addEventListener('visibilitychange', consumeOverlayAction)
    return () => {
      mounted = false
      window.removeEventListener('focus', consumeOverlayAction)
      document.removeEventListener('visibilitychange', consumeOverlayAction)
    }
    // Handlers come from the current render; state changes rebind listeners.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace.activeShift?.id, workspace.activeShift?.driverState, runtime])

  const previousOdometer = workspace.previousShift?.endOdometerKm
  const needsPreviousConfirmation =
    previousOdometer !== null &&
    previousOdometer !== undefined &&
    !workspace.odometerConfirmed

  return {
    ...workspace,
    ...overlay,
    ...shifts,
    ...trips,
    ...fares,
    ...cancellations,
    needsPreviousConfirmation,
    handleStartOdometerChange: (value: string) => {
      workspace.setOdometer(value)
      workspace.setOdometerConfirmed(false)
    },
    stateTimer,
    handleStartShift: (event: Parameters<typeof shifts.startShift>[0]) =>
      shifts.startShift(event, workspace.odometer),
    handleEndShift: (event: Parameters<typeof shifts.endShift>[0]) =>
      shifts.endShift(event, workspace.endOdometer),
    handleStartPickupLeg: trips.startPickupLeg,
    handleArriveAtPickup: trips.arriveAtPickup,
    handleStartTrip: trips.startTrip,
    handleEndTrip: trips.endTrip,
    handleSubmitFare: fares.submitFare,
    handleSubmitCancellation: cancellations.submitCancellation,
  }
}

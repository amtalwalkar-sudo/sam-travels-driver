import { useDriveClock } from './useDriveClock'
import { useDriveWorkspace } from './useDriveWorkspace'
import { useDriveOverlay } from './useDriveOverlay'
import { useShiftActions } from './useShiftActions'
import { useTripActions } from './useTripActions'
import { useFareActions } from './useFareActions'
import { useCancellationActions } from './useCancellationActions'

export function useDriveController() {
  const workspace = useDriveWorkspace()
  const stateTimer = useDriveClock(workspace.activeShift?.stateEnteredAt)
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
  const cancellations = useCancellationActions({
    activeShift: workspace.activeShift,
    setActiveShift: workspace.setActiveShift,
    setMessage: workspace.setMessage,
  })
  const fares = useFareActions({
    setActiveShift: workspace.setActiveShift,
    setPendingFareTrip: workspace.setPendingFareTrip,
    setMessage: workspace.setMessage,
  })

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
    handleArriveAtPickup: trips.arriveAtPickup,
    handleStartTrip: trips.startTrip,
    handleEndTrip: trips.endTrip,
    handleSubmitFare: fares.submitFare,
    handleSubmitCancellation: cancellations.submitCancellation,
    handleOverlayControl: () => overlay.enableOverlay(workspace.activeShift),
  }
}

import type { DriverOperationsEngine } from '../../application/driver-operations/DriverOperationsEngine'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'

type WorkspaceOperations = Pick<
  DriverOperationsEngine,
  'getActiveShift' | 'getActiveTrip' | 'getLatestCompletedShift'
>

interface WorkspaceStateSink {
  setActiveShift: (shift: Shift | null) => void
  setPendingFareTrip: (trip: Trip | null) => void
  setPreviousShift: (shift: Shift | null) => void
  setOdometer: (value: string) => void
  setOdometerConfirmed: (value: boolean) => void
  setWorkspaceRestored: (value: boolean) => void
  setMessage: (message: string) => void
  setLoading: (value: boolean) => void
}

/** Restores the durable driver workspace without mutating its source of truth. */
export async function restoreDriveWorkspace(
  operations: WorkspaceOperations,
  state: WorkspaceStateSink,
  isCurrent: () => boolean = () => true,
): Promise<void> {
  try {
    const shift = await operations.getActiveShift()
    if (!isCurrent()) return
    state.setActiveShift(shift)

    if (shift?.driverState === 'fare-pending') {
      const trip = await operations.getActiveTrip()
      if (!isCurrent()) return
      state.setPendingFareTrip(trip)
    } else {
      state.setPendingFareTrip(null)
    }

    if (!shift) {
      try {
        const previous = await operations.getLatestCompletedShift()
        if (!isCurrent()) return
        state.setPreviousShift(previous)
        if (
          previous?.endOdometerKm !== null &&
          previous?.endOdometerKm !== undefined
        ) {
          state.setOdometer(String(previous.endOdometerKm))
          state.setOdometerConfirmed(false)
        }
      } catch {
        if (isCurrent()) {
          state.setMessage('The previous closing odometer could not be loaded.')
        }
      }
    }
    if (isCurrent()) state.setWorkspaceRestored(true)
  } catch {
    if (isCurrent()) {
      state.setMessage('Local storage unavailable; existing data is unchanged.')
    }
  } finally {
    if (isCurrent()) state.setLoading(false)
  }
}

import type { EntityId } from '../shared/EntityId'
import type { GeoLocationSnapshot } from '../shared/GeoLocation'

export type ShiftStatus = 'active' | 'completed'
export type DriverStateName =
  | 'idle'
  | 'going-to-pickup'
  | 'at-pickup'
  | 'passenger-onboard'
  | 'fare-pending'

export interface Shift {
  readonly id: EntityId
  readonly startedAt: string
  readonly startOdometerKm: number
  readonly endedAt: string | null
  readonly endOdometerKm: number | null
  readonly status: ShiftStatus
  readonly driverState: DriverStateName
  readonly stateEnteredAt: string
  readonly pickupLegStartedAt?: string
  readonly pickupLocation?: GeoLocationSnapshot | null
  readonly pickupArrivalLocation?: GeoLocationSnapshot | null
  readonly startLocation?: GeoLocationSnapshot | null
  readonly endLocation?: GeoLocationSnapshot | null
  readonly activeTripId: EntityId | null
}

export type ShiftStartValidationError =
  | 'invalid-start-time'
  | 'invalid-start-odometer'
  | 'start-odometer-before-previous-close'
  | 'start-before-previous-close'

export type ShiftValidationError =
  | 'invalid-start-time'
  | 'invalid-start-odometer'
  | 'start-odometer-before-previous-close'
  | 'invalid-end-time'
  | 'invalid-end-odometer'
  | 'end-before-start'
  | 'end-odometer-before-start'
  | 'trip-in-progress'
  | 'pickup-in-progress'
  | 'fare-pending'

export function validateShiftStart(
  startedAt: string,
  startOdometerKm: number,
  previousClosingOdometerKm?: number | null,
  previousEndedAt?: string | null,
): ShiftStartValidationError | null {
  const startTime = Date.parse(startedAt)
  if (!Number.isFinite(startTime)) return 'invalid-start-time'
  if (previousEndedAt != null) {
    const previousEndTime = Date.parse(previousEndedAt)
    if (
      !Number.isFinite(previousEndTime) ||
      startTime < previousEndTime
    ) {
      return 'start-before-previous-close'
    }
  }
  if (!Number.isFinite(startOdometerKm) || startOdometerKm < 0) {
    return 'invalid-start-odometer'
  }
  if (
    previousClosingOdometerKm !== null &&
    previousClosingOdometerKm !== undefined &&
    startOdometerKm < previousClosingOdometerKm
  ) {
    return 'start-odometer-before-previous-close'
  }
  return null
}

export function validateShiftEnd(
  shift: Shift,
  endedAt: string,
  endOdometerKm: number,
): ShiftValidationError | null {
  if (shift.status !== 'active') return 'invalid-end-time'
  if (shift.driverState === 'passenger-onboard') return 'trip-in-progress'
  if (shift.driverState === 'fare-pending') return 'fare-pending'
  // A driver may end from either pickup state, but the engine must first
  // preserve the unfinished attempt as an explicit zero-fee driver cancellation.
  if (
    shift.driverState !== 'idle' &&
    shift.driverState !== 'going-to-pickup' &&
    shift.driverState !== 'at-pickup'
  ) {
    return 'pickup-in-progress'
  }
  if (shift.activeTripId) return 'trip-in-progress'
  if (!Number.isFinite(Date.parse(endedAt))) return 'invalid-end-time'
  const endTime = Date.parse(endedAt)
  if (endTime < Date.parse(shift.startedAt)) {
    return 'end-before-start'
  }
  if (endTime < Date.parse(shift.stateEnteredAt)) {
    return 'invalid-end-time'
  }
  if (!Number.isFinite(endOdometerKm) || endOdometerKm < 0) {
    return 'invalid-end-odometer'
  }
  if (endOdometerKm < shift.startOdometerKm) {
    return 'end-odometer-before-start'
  }
  return null
}

import type { EntityId } from '../shared/EntityId'
import type { Shift } from '../shift/Shift'

export type TripStatus = 'in-progress' | 'awaiting-fare' | 'completed'

export interface Trip {
  readonly id: EntityId
  readonly shiftId: EntityId
  readonly pickupLegStartedAt: string
  readonly passengerStartedAt: string
  readonly endedAt: string | null
  readonly status: TripStatus
}

export type TripValidationError =
  | 'shift-not-active'
  | 'not-going-to-pickup'
  | 'invalid-event-time'
  | 'event-before-state'
  | 'trip-not-in-progress'
  | 'end-before-start'

export type TripEndValidationError = Extract<
  TripValidationError,
  'trip-not-in-progress' | 'invalid-event-time' | 'end-before-start'
>

export function validateTripStart(
  shift: Shift,
  passengerStartedAt: string,
): TripValidationError | null {
  if (shift.status !== 'active') return 'shift-not-active'
  if (shift.driverState !== 'going-to-pickup' || shift.activeTripId !== null) {
    return 'not-going-to-pickup'
  }
  if (!Number.isFinite(Date.parse(passengerStartedAt))) {
    return 'invalid-event-time'
  }
  if (Date.parse(passengerStartedAt) < Date.parse(shift.stateEnteredAt)) {
    return 'event-before-state'
  }
  return null
}

export function validateTripEnd(
  trip: Trip,
  endedAt: string,
): TripEndValidationError | null {
  if (trip.status !== 'in-progress') return 'trip-not-in-progress'
  if (!Number.isFinite(Date.parse(endedAt))) return 'invalid-event-time'
  if (Date.parse(endedAt) < Date.parse(trip.passengerStartedAt)) {
    return 'end-before-start'
  }
  return null
}

import type { EntityId } from '../shared/EntityId'
import type { Shift } from '../shift/Shift'
import type { GeoLocationSnapshot } from '../shared/GeoLocation'
import formContract from '../../../contracts/driver-form-contract.json'

export type TripStatus = 'in-progress' | 'awaiting-fare' | 'completed'

export interface Trip {
  readonly id: EntityId
  readonly shiftId: EntityId
  readonly pickupLegStartedAt: string
  /** Actual arrival time, retained when the trip begins. Null for legacy records. */
  readonly pickupArrivedAt?: string | null
  readonly passengerStartedAt: string
  readonly endedAt: string | null
  readonly status: TripStatus
  readonly fareAmount: number | null
  readonly tollAmount: number | null
  readonly parkingAmount: number | null
  readonly fareSubmittedAt: string | null
  readonly locationSnapshots?: {
    readonly pickup: GeoLocationSnapshot | null
    readonly pickupArrived?: GeoLocationSnapshot | null
    readonly rideStarted: GeoLocationSnapshot | null
    readonly rideEnded: GeoLocationSnapshot | null
  } | null
}

export interface FareSubmission {
  readonly fareAmount: number
  readonly tollAmount: number
  readonly parkingAmount: number
}

export type TripValidationError =
  | 'shift-not-active'
  | 'not-at-pickup'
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
  if (shift.driverState !== 'at-pickup' || shift.activeTripId !== null) {
    return 'not-at-pickup'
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

export type FareValidationError =
  | 'trip-not-awaiting-fare'
  | 'invalid-fare-amount'
  | 'invalid-toll-amount'
  | 'invalid-parking-amount'
  | 'invalid-fare-time'
  | 'fare-time-before-trip-end'

export function validateFareSubmission(
  trip: Trip,
  fare: FareSubmission,
  submittedAt: string,
): FareValidationError | null {
  if (trip.status !== 'awaiting-fare') return 'trip-not-awaiting-fare'
  const fareMinimum =
    formContract.fare.fields.find((field) => field.id === 'fare-amount')?.min ??
    0
  const tollMinimum =
    formContract.fare.fields.find((field) => field.id === 'toll-amount')?.min ??
    0
  const parkingMinimum =
    formContract.fare.fields.find((field) => field.id === 'parking-amount')
      ?.min ?? 0
  if (!Number.isFinite(fare.fareAmount) || fare.fareAmount < fareMinimum) {
    return 'invalid-fare-amount'
  }
  if (!Number.isFinite(fare.tollAmount) || fare.tollAmount < tollMinimum) {
    return 'invalid-toll-amount'
  }
  if (
    !Number.isFinite(fare.parkingAmount) ||
    fare.parkingAmount < parkingMinimum
  ) {
    return 'invalid-parking-amount'
  }
  if (!Number.isFinite(Date.parse(submittedAt))) return 'invalid-fare-time'
  if (trip.endedAt && Date.parse(submittedAt) < Date.parse(trip.endedAt)) {
    return 'fare-time-before-trip-end'
  }
  return null
}

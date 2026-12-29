import type { EntityId } from '../shared/EntityId'
import type { Shift } from '../shift/Shift'
import type { GeoLocationSnapshot } from '../shared/GeoLocation'
import formContract from '../../../contracts/driver-form-contract.json'

export type CancellationType = 'driver' | 'passenger'
export interface Cancellation {
  readonly id: EntityId
  readonly shiftId: EntityId
  readonly pickupLegStartedAt: string
  /** Actual arrival time, retained for the cancellation history. */
  readonly pickupArrivedAt?: string | null
  readonly cancellationType: CancellationType
  readonly feeAmount: number
  readonly eventAt: string
  readonly recordedAt: string
  readonly location?: GeoLocationSnapshot | null
  /** Snapshot captured when the pickup leg began; owned by this cancellation after transfer. */
  readonly pickupLocation?: GeoLocationSnapshot | null
  readonly pickupArrivalLocation?: GeoLocationSnapshot | null
}
export interface CancellationSubmission {
  readonly cancellationType: CancellationType
  readonly feeAmount: number
}
export type CancellationValidationError =
  | 'shift-not-active'
  | 'not-at-pickup'
  | 'invalid-cancellation-type'
  | 'invalid-cancellation-fee'
  | 'invalid-cancellation-time'
  | 'cancellation-before-pickup-leg'
  | 'invalid-recorded-time'
  | 'recorded-before-cancellation'
export function validateCancellation(
  shift: Shift,
  submission: CancellationSubmission,
  eventAt: string,
  recordedAt: string,
): CancellationValidationError | null {
  if (shift.status !== 'active') return 'shift-not-active'
  if (shift.driverState !== 'at-pickup' || shift.activeTripId !== null)
    return 'not-at-pickup'
  if (
    submission.cancellationType !== 'driver' &&
    submission.cancellationType !== 'passenger'
  )
    return 'invalid-cancellation-type'
  const feeMinimum = formContract.cancellation.fee.min
  if (
    !Number.isFinite(submission.feeAmount) ||
    submission.feeAmount < feeMinimum
  ) {
    return 'invalid-cancellation-fee'
  }
  const eventTime = Date.parse(eventAt)
  if (!Number.isFinite(eventTime)) return 'invalid-cancellation-time'
  if (eventTime < Date.parse(shift.stateEnteredAt))
    return 'cancellation-before-pickup-leg'
  const recordedTime = Date.parse(recordedAt)
  if (!Number.isFinite(recordedTime)) return 'invalid-recorded-time'
  if (recordedTime < eventTime) return 'recorded-before-cancellation'
  return null
}

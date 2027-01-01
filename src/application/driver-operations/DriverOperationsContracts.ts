import type {
  FuelEntry,
  FuelValidationError,
} from '../../domain/fuel/FuelEntry'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import type {
  OperationalCorrection,
  CorrectionValidationError,
} from '../../domain/corrections/Correction'
import type { Cancellation } from '../../domain/trip/Cancellation'
import type { EntityId } from '../../domain/shared/EntityId'
import type { OperationId } from '../shared/OperationId'

export type StartShiftResult =
  | { ok: true; shift: Shift; outcome: 'started' }
  | {
      ok: false
      reason:
        | 'shift-already-active'
        | 'invalid-start-time'
        | 'invalid-start-odometer'
        | 'start-odometer-before-previous-close'
        | 'start-before-previous-close'
    }

export type EndShiftResult =
  | { ok: true; shift: Shift; outcome: 'ended' }
  | {
      ok: false
      reason:
        | import('../../domain/shift/Shift').ShiftValidationError
        | 'shift-not-active'
    }
  | {
      ok: false
      reason: 'shift-end-failed-after-pickup-cancellation'
      shift: Shift
    }

export type StartPickupLegResult =
  | { ok: true; shift: Shift; outcome: 'started' }
  | {
      ok: false
      reason:
        | 'shift-not-active'
        | 'not-idle'
        | 'invalid-event-time'
        | 'event-before-shift'
    }

export type ArriveAtPickupResult =
  | { ok: true; shift: Shift; outcome: 'arrived' }
  | {
      ok: false
      reason:
        | 'shift-not-active'
        | 'not-going-to-pickup'
        | 'invalid-event-time'
        | 'event-before-state'
    }

export type StartTripResult =
  | { ok: true; shift: Shift; trip: Trip; outcome: 'started' }
  | {
      ok: false
      reason:
        | import('../../domain/trip/Trip').TripValidationError
        | 'trip-already-active'
        | 'fare-pending'
    }

export type SubmitFareResult =
  | { ok: true; shift: Shift; trip: Trip; outcome: 'submitted' }
  | {
      ok: false
      reason:
        | 'shift-not-active'
        | 'fare-not-pending'
        | 'trip-not-found'
        | 'trip-not-awaiting-fare'
        | 'invalid-fare-amount'
        | 'invalid-toll-amount'
        | 'invalid-parking-amount'
        | 'invalid-fare-time'
        | 'fare-time-before-trip-end'
    }

export type SubmitCancellationResult =
  | {
      ok: true
      shift: Shift
      cancellation: Cancellation
      outcome: 'submitted'
    }
  | {
      ok: false
      reason:
        | 'shift-not-active'
        | 'not-at-pickup'
        | 'invalid-cancellation-type'
        | 'invalid-cancellation-fee'
        | 'invalid-cancellation-time'
        | 'cancellation-before-pickup-leg'
        | 'invalid-recorded-time'
        | 'recorded-before-cancellation'
    }

export interface FuelOperationIdentity {
  readonly entryId: EntityId
  readonly operationId: OperationId
}

export type RecordFuelResult =
  | { ok: true; entry: FuelEntry; outcome: 'recorded' }
  | { ok: false; reason: FuelValidationError }

export type CorrectionSubmission = Omit<
  OperationalCorrection,
  'id' | 'recordedAt'
>

export type RecordCorrectionResult =
  | {
      ok: true
      correction: OperationalCorrection
      outcome: 'recorded'
    }
  | {
      ok: false
      reason: CorrectionValidationError | 'correction-persistence-failed'
    }

export type EndTripResult =
  | { ok: true; shift: Shift; trip: Trip; outcome: 'ended' }
  | {
      ok: false
      reason:
        | 'shift-not-active'
        | 'no-active-trip'
        | 'trip-not-found'
        | 'invalid-event-time'
        | 'end-before-start'
        | 'trip-not-in-progress'
    }

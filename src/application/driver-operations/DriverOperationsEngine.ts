import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { FuelEntry, FuelValidationError } from '../../domain/fuel/FuelEntry'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import type { OperationalCorrection } from '../../domain/corrections/Correction'
import type { TimelineSource } from '../../domain/timeline/Timeline'
import type { Cancellation } from '../../domain/trip/Cancellation'
import type { EntityId } from '../../domain/shared/EntityId'
import type { OperationId } from '../shared/OperationId'
import type { CorrectionValidationError } from '../../domain/corrections/Correction'
import { DriverOperationsReadModel } from './DriverOperationsReadModel'
import { DriverCorrectionUseCase } from './DriverCorrectionUseCase'
import { DriverFuelUseCase } from './DriverFuelUseCase'
import { DriverShiftUseCase } from './DriverShiftUseCase'
import { DriverTripUseCase } from './DriverTripUseCase'

export type {
  StartShiftResult, EndShiftResult, StartPickupLegResult, ArriveAtPickupResult,
  StartTripResult, SubmitFareResult, SubmitCancellationResult, FuelOperationIdentity,
  RecordFuelResult, CorrectionSubmission, RecordCorrectionResult, EndTripResult,
} from './DriverOperationsContracts'

/**
 * Single authoritative application facade shared by PWA and Android overlay.
 * Business rules live in cohesive use cases; this class preserves the stable API.
 */
export class DriverOperationsEngine {
  private readonly reads: DriverOperationsReadModel
  private readonly corrections: DriverCorrectionUseCase
  private readonly fuel: DriverFuelUseCase
  private readonly shifts: DriverShiftUseCase
  private readonly trips: DriverTripUseCase

  constructor(repository: DriverStateRepository) {
    this.reads = new DriverOperationsReadModel(repository)
    this.corrections = new DriverCorrectionUseCase(repository)
    this.fuel = new DriverFuelUseCase(repository)
    this.shifts = new DriverShiftUseCase(repository)
    this.trips = new DriverTripUseCase(repository)
  }

  getActiveShift(...args: Parameters<DriverOperationsReadModel['getActiveShift']>): ReturnType<DriverOperationsReadModel['getActiveShift']> { return this.reads.getActiveShift(...args) }
  getLatestCompletedShift(...args: Parameters<DriverOperationsReadModel['getLatestCompletedShift']>): ReturnType<DriverOperationsReadModel['getLatestCompletedShift']> { return this.reads.getLatestCompletedShift(...args) }
  getLatestFuelEntry(...args: Parameters<DriverOperationsReadModel['getLatestFuelEntry']>): ReturnType<DriverOperationsReadModel['getLatestFuelEntry']> { return this.reads.getLatestFuelEntry(...args) }
  getTimelineCorrections(...args: Parameters<DriverOperationsReadModel['getTimelineCorrections']>): ReturnType<DriverOperationsReadModel['getTimelineCorrections']> { return this.reads.getTimelineCorrections(...args) }
  getTimelineSource(...args: Parameters<DriverOperationsReadModel['getTimelineSource']>): ReturnType<DriverOperationsReadModel['getTimelineSource']> { return this.reads.getTimelineSource(...args) }
  getActiveTrip(...args: Parameters<DriverOperationsReadModel['getActiveTrip']>): ReturnType<DriverOperationsReadModel['getActiveTrip']> { return this.reads.getActiveTrip(...args) }
  recordCorrection(...args: Parameters<DriverCorrectionUseCase['recordCorrection']>): ReturnType<DriverCorrectionUseCase['recordCorrection']> { return this.corrections.recordCorrection(...args) }
  recordFuel(...args: Parameters<DriverFuelUseCase['recordFuel']>): ReturnType<DriverFuelUseCase['recordFuel']> { return this.fuel.recordFuel(...args) }
  startShift(...args: Parameters<DriverShiftUseCase['startShift']>): ReturnType<DriverShiftUseCase['startShift']> { return this.shifts.startShift(...args) }
  startPickupLeg(...args: Parameters<DriverShiftUseCase['startPickupLeg']>): ReturnType<DriverShiftUseCase['startPickupLeg']> { return this.shifts.startPickupLeg(...args) }
  endShift(...args: Parameters<DriverShiftUseCase['endShift']>): ReturnType<DriverShiftUseCase['endShift']> { return this.shifts.endShift(...args) }
  arriveAtPickup(...args: Parameters<DriverShiftUseCase['arriveAtPickup']>): ReturnType<DriverShiftUseCase['arriveAtPickup']> { return this.shifts.arriveAtPickup(...args) }
  startTrip(...args: Parameters<DriverTripUseCase['startTrip']>): ReturnType<DriverTripUseCase['startTrip']> { return this.trips.startTrip(...args) }
  endTrip(...args: Parameters<DriverTripUseCase['endTrip']>): ReturnType<DriverTripUseCase['endTrip']> { return this.trips.endTrip(...args) }
  submitCancellation(...args: Parameters<DriverTripUseCase['submitCancellation']>): ReturnType<DriverTripUseCase['submitCancellation']> { return this.trips.submitCancellation(...args) }
  submitFare(...args: Parameters<DriverTripUseCase['submitFare']>): ReturnType<DriverTripUseCase['submitFare']> { return this.trips.submitFare(...args) }
}

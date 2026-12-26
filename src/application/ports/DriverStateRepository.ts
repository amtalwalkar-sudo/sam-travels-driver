import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import type { Cancellation } from '../../domain/trip/Cancellation'
import type { FuelEntry } from '../../domain/fuel/FuelEntry'
import type { EntityId } from '../../domain/shared/EntityId'
import type { OperationalCorrection } from '../../domain/corrections/Correction'
import type { OperationId } from '../shared/OperationId'
import type { WriteReceipt } from './WriteReceipt'

/**
 * Local source-of-truth contract for driver workflow state.
 * Implementations must make each write atomic and idempotent by operationId.
 */
export interface DriverStateRepository {
  getActiveShift(): Promise<Shift | null>
  getLatestCompletedShift(): Promise<Shift | null>
  getShiftById(id: EntityId): Promise<Shift | null>
  getTripById(id: EntityId): Promise<Trip | null>
  getCancellationById(id: EntityId): Promise<Cancellation | null>
  getAllShifts(): Promise<Shift[]>
  getAllTrips(): Promise<Trip[]>
  getAllCancellations(): Promise<Cancellation[]>
  getAllFuelEntries(): Promise<FuelEntry[]>
  getAllCorrections(): Promise<OperationalCorrection[]>
  getLatestFuelEntry(): Promise<FuelEntry | null>
  saveCorrection(
    correction: OperationalCorrection,
    operationId: OperationId,
  ): Promise<WriteReceipt>
  saveFuelEntry(
    entry: FuelEntry,
    operationId: OperationId,
  ): Promise<WriteReceipt>
  saveShift(shift: Shift, operationId: OperationId): Promise<WriteReceipt>
  saveCancellationTransition(
    shift: Shift,
    cancellation: Cancellation,
    operationId: OperationId,
  ): Promise<WriteReceipt>
  saveTripTransition(
    shift: Shift,
    trip: Trip,
    operationId: OperationId,
  ): Promise<WriteReceipt>
}

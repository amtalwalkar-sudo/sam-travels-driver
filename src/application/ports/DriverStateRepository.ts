import type { Shift } from '../../domain/shift/Shift'
import type { EntityId } from '../../domain/shared/EntityId'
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
  saveShift(shift: Shift, operationId: OperationId): Promise<WriteReceipt>
}

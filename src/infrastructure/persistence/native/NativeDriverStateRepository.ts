import { registerPlugin } from '@capacitor/core'
import type { DriverStateRepository } from '../../../application/ports/DriverStateRepository'
import type { WriteReceipt } from '../../../application/ports/WriteReceipt'
import type { OperationId } from '../../../application/shared/OperationId'
import type { EntityId } from '../../../domain/shared/EntityId'
import type { Shift } from '../../../domain/shift/Shift'
import type { Trip } from '../../../domain/trip/Trip'

interface DriverStatePlugin {
  getActiveShift(): Promise<{ shift: Shift | null }>
  getLatestCompletedShift(): Promise<{ shift: Shift | null }>
  getShiftById(options: { id: string }): Promise<{ shift: Shift | null }>
  getTripById(options: { id: string }): Promise<{ trip: Trip | null }>
  saveShift(options: {
    shift: Shift
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveTripTransition(options: {
    shift: Shift
    trip: Trip
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
}

const driverState = registerPlugin<DriverStatePlugin>('DriverState')

/** Thin TypeScript adapter. Native failures are surfaced; there is no browser fallback. */
export class NativeDriverStateRepository implements DriverStateRepository {
  async getActiveShift(): Promise<Shift | null> {
    const result = await driverState.getActiveShift()
    return result.shift
  }

  async getLatestCompletedShift(): Promise<Shift | null> {
    const result = await driverState.getLatestCompletedShift()
    return result.shift
  }

  async getShiftById(id: EntityId): Promise<Shift | null> {
    const result = await driverState.getShiftById({ id })
    return result.shift
  }

  async getTripById(id: EntityId): Promise<Trip | null> {
    const result = await driverState.getTripById({ id })
    return result.trip
  }

  async saveShift(
    shift: Shift,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const result = await driverState.saveShift({ shift, operationId })
    return result.receipt
  }

  async saveTripTransition(
    shift: Shift,
    trip: Trip,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const result = await driverState.saveTripTransition({
      shift,
      trip,
      operationId,
    })
    return result.receipt
  }
}

import { registerPlugin } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import type { DriverStateRepository } from '../../../application/ports/DriverStateRepository'
import type { WriteReceipt } from '../../../application/ports/WriteReceipt'
import type { OperationId } from '../../../application/shared/OperationId'
import type { EntityId } from '../../../domain/shared/EntityId'
import type { Shift } from '../../../domain/shift/Shift'
import type { Trip } from '../../../domain/trip/Trip'
import type { Cancellation } from '../../../domain/trip/Cancellation'
import type { FuelEntry } from '../../../domain/fuel/FuelEntry'
import type { OperationalCorrection } from '../../../domain/corrections/Correction'

export interface DriverStateChangeEvent {
  entity: string
  source?: string
  shiftId?: string
  driverState?: string
  stateEnteredAt?: string
}

interface DriverStatePlugin {
  addListener(
    eventName: 'driverStateChanged',
    listenerFunc: (event: DriverStateChangeEvent) => void,
  ): Promise<PluginListenerHandle>
  getActiveShift(): Promise<{ shift: Shift | null }>
  getLatestCompletedShift(): Promise<{ shift: Shift | null }>
  getShiftById(options: { id: string }): Promise<{ shift: Shift | null }>
  getTripById(options: { id: string }): Promise<{ trip: Trip | null }>
  getCancellationById(options: {
    id: string
  }): Promise<{ cancellation: Cancellation | null }>
  getAllShifts(): Promise<{ shifts: Shift[] }>
  getAllTrips(): Promise<{ trips: Trip[] }>
  getAllCancellations(): Promise<{ cancellations: Cancellation[] }>
  getAllFuelEntries(): Promise<{ entries: FuelEntry[] }>
  getAllCorrections(): Promise<{ corrections: OperationalCorrection[] }>
  getLatestFuelEntry(): Promise<{ entry: FuelEntry | null }>
  shareDiagnostics(): Promise<void>
  saveCorrection(options: {
    correction: OperationalCorrection
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveFuelEntry(options: {
    entry: FuelEntry
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveShift(options: {
    shift: Shift
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveCancellationTransition(options: {
    shift: Shift
    cancellation: Cancellation
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveTripTransition(options: {
    shift: Shift
    trip: Trip
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
}

const driverState = registerPlugin<DriverStatePlugin>('DriverState')

export function addDriverStateChangeListener(
  listener: (event: DriverStateChangeEvent) => void,
): Promise<PluginListenerHandle> {
  return driverState.addListener('driverStateChanged', listener)
}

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

  async getCancellationById(id: EntityId): Promise<Cancellation | null> {
    return (await driverState.getCancellationById({ id })).cancellation
  }

  async getAllShifts(): Promise<Shift[]> {
    return (await driverState.getAllShifts()).shifts
  }

  async getAllTrips(): Promise<Trip[]> {
    return (await driverState.getAllTrips()).trips
  }

  async getAllCancellations(): Promise<Cancellation[]> {
    return (await driverState.getAllCancellations()).cancellations
  }

  async getAllFuelEntries(): Promise<FuelEntry[]> {
    return (await driverState.getAllFuelEntries()).entries.map((entry) => ({
      ...entry,
      location: entry.location ?? null,
    }))
  }

  async getAllCorrections(): Promise<OperationalCorrection[]> {
    return (await driverState.getAllCorrections()).corrections
  }

  async getLatestFuelEntry(): Promise<FuelEntry | null> {
    return (await driverState.getLatestFuelEntry()).entry
  }

  async saveCorrection(
    correction: OperationalCorrection,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return (await driverState.saveCorrection({ correction, operationId }))
      .receipt
  }

  async saveFuelEntry(
    entry: FuelEntry,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return (await driverState.saveFuelEntry({ entry, operationId })).receipt
  }
  async saveCancellationTransition(
    shift: Shift,
    cancellation: Cancellation,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return (
      await driverState.saveCancellationTransition({
        shift,
        cancellation,
        operationId,
      })
    ).receipt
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

/**
 * Opens Android's native share sheet with a privacy-filtered local diagnostic
 * report.
 */
export async function shareNativeDiagnosticsReport(): Promise<void> {
  await driverState.shareDiagnostics()
}

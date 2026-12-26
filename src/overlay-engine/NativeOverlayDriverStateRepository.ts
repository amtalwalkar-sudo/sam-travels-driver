import type { DriverStateRepository } from '../application/ports/DriverStateRepository'
import type { WriteReceipt } from '../application/ports/WriteReceipt'
import type { OperationId } from '../application/shared/OperationId'
import type { EntityId } from '../domain/shared/EntityId'
import type { Shift } from '../domain/shift/Shift'
import type { Trip } from '../domain/trip/Trip'
import type { Cancellation } from '../domain/trip/Cancellation'
import type { FuelEntry } from '../domain/fuel/FuelEntry'
import type { OperationalCorrection } from '../domain/corrections/Correction'

interface NativeDriverStateBridge {
  getActiveShift(): string
  getLatestCompletedShift(): string
  getShiftById(id: string): string
  getTripById(id: string): string
  getCancellationById(id: string): string
  getAllShifts(): string
  getAllTrips(): string
  getAllCancellations(): string
  getAllFuelEntries(): string
  getAllCorrections(): string
  getLatestFuelEntry(): string
  saveCorrection(correction: string, operationId: string): string
  saveFuelEntry(entry: string, operationId: string): string
  saveShift(shift: string, operationId: string): string
  saveCancellationTransition(
    shift: string,
    cancellation: string,
    operationId: string,
  ): string
  saveTripTransition(shift: string, trip: string, operationId: string): string
}

declare global {
  interface Window {
    NativeDriverState: NativeDriverStateBridge
  }
}

function read<T>(value: string): T {
  return JSON.parse(value) as T
}

function write(value: unknown): string {
  return JSON.stringify(value)
}

/**
 * Headless adapter used only by the floating service's private WebView.
 * It shares the exact same SQLite repository as the visible Capacitor PWA.
 */
export class NativeOverlayDriverStateRepository
  implements DriverStateRepository
{
  async getActiveShift(): Promise<Shift | null> {
    return read<Shift | null>(window.NativeDriverState.getActiveShift())
  }

  async getLatestCompletedShift(): Promise<Shift | null> {
    return read<Shift | null>(
      window.NativeDriverState.getLatestCompletedShift(),
    )
  }

  async getShiftById(id: EntityId): Promise<Shift | null> {
    return read<Shift | null>(window.NativeDriverState.getShiftById(id))
  }

  async getTripById(id: EntityId): Promise<Trip | null> {
    return read<Trip | null>(window.NativeDriverState.getTripById(id))
  }

  async getCancellationById(id: EntityId): Promise<Cancellation | null> {
    return read<Cancellation | null>(
      window.NativeDriverState.getCancellationById(id),
    )
  }

  async getAllShifts(): Promise<Shift[]> {
    return read<Shift[]>(window.NativeDriverState.getAllShifts())
  }

  async getAllTrips(): Promise<Trip[]> {
    return read<Trip[]>(window.NativeDriverState.getAllTrips())
  }

  async getAllCancellations(): Promise<Cancellation[]> {
    return read<Cancellation[]>(
      window.NativeDriverState.getAllCancellations(),
    )
  }

  async getAllFuelEntries(): Promise<FuelEntry[]> {
    return read<FuelEntry[]>(window.NativeDriverState.getAllFuelEntries()).map(
      (entry) => ({ ...entry, location: entry.location ?? null }),
    )
  }

  async getAllCorrections(): Promise<OperationalCorrection[]> {
    return read<OperationalCorrection[]>(
      window.NativeDriverState.getAllCorrections(),
    )
  }

  async getLatestFuelEntry(): Promise<FuelEntry | null> {
    return read<FuelEntry | null>(
      window.NativeDriverState.getLatestFuelEntry(),
    )
  }

  async saveCorrection(
    correction: OperationalCorrection,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return read<WriteReceipt>(
      window.NativeDriverState.saveCorrection(write(correction), operationId),
    )
  }

  async saveFuelEntry(
    entry: FuelEntry,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return read<WriteReceipt>(
      window.NativeDriverState.saveFuelEntry(write(entry), operationId),
    )
  }

  async saveShift(
    shift: Shift,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return read<WriteReceipt>(
      window.NativeDriverState.saveShift(write(shift), operationId),
    )
  }

  async saveCancellationTransition(
    shift: Shift,
    cancellation: Cancellation,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return read<WriteReceipt>(
      window.NativeDriverState.saveCancellationTransition(
        write(shift),
        write(cancellation),
        operationId,
      ),
    )
  }

  async saveTripTransition(
    shift: Shift,
    trip: Trip,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return read<WriteReceipt>(
      window.NativeDriverState.saveTripTransition(
        write(shift),
        write(trip),
        operationId,
      ),
    )
  }
}

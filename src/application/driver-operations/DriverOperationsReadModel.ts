import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import type { FuelEntry } from '../../domain/fuel/FuelEntry'
import type { Trip } from '../../domain/trip/Trip'
import type { OperationalCorrection } from '../../domain/corrections/Correction'
import type { TimelineSource } from '../../domain/timeline/Timeline'

/** Internal cohesive use-case group. The public engine remains the sole application facade. */
export class DriverOperationsReadModel {
  constructor(private readonly repository: DriverStateRepository) {}

  getActiveShift(): Promise<Shift | null> {
    return this.repository.getActiveShift()
  }

  getLatestCompletedShift(): Promise<Shift | null> {
    return this.repository.getLatestCompletedShift()
  }

  getLatestFuelEntry(): Promise<FuelEntry | null> {
    return this.repository.getLatestFuelEntry()
  }

  getTimelineCorrections(): Promise<OperationalCorrection[]> {
    return this.repository.getAllCorrections()
  }

  async getTimelineSource(): Promise<TimelineSource> {
    const [shifts, trips, cancellations, fuelEntries] = await Promise.all([
      this.repository.getAllShifts(),
      this.repository.getAllTrips(),
      this.repository.getAllCancellations(),
      this.repository.getAllFuelEntries(),
    ])
    return { shifts, trips, cancellations, fuelEntries }
  }

  async getActiveTrip(): Promise<Trip | null> {
    const shift = await this.repository.getActiveShift()
    if (!shift?.activeTripId) return null
    return this.repository.getTripById(shift.activeTripId)
  }
}

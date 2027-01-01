import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { FuelEntry, FuelSubmission, FuelValidationError } from '../../domain/fuel/FuelEntry'
import { calculateFuelQuantity, validateFuelSubmission } from '../../domain/fuel/FuelEntry'
import { createEntityId } from '../../domain/shared/EntityId'
import type { EntityId } from '../../domain/shared/EntityId'
import { createOperationId } from '../shared/OperationId'
import type { OperationId } from '../shared/OperationId'
import type { RecordFuelResult, FuelOperationIdentity } from './DriverOperationsContracts'

/** Internal cohesive use-case group. The public engine remains the sole application facade. */
export class DriverFuelUseCase {
  constructor(private readonly repository: DriverStateRepository) {}

  async recordFuel(
    submission: FuelSubmission,
    eventAt: string,
    recordedAt: string,
    identity?: FuelOperationIdentity,
  ): Promise<RecordFuelResult> {
    const [activeShift, latestFuelEntry] = await Promise.all([
      this.repository.getActiveShift(),
      this.repository.getLatestFuelEntry(),
    ])
    const minimumOdometerKm = Math.max(
      latestFuelEntry?.odometerKm ?? 0,
      activeShift?.startOdometerKm ?? 0,
    )
    const validation = validateFuelSubmission(
      submission,
      eventAt,
      recordedAt,
      minimumOdometerKm,
    )
    if (validation) return { ok: false, reason: validation }
    if (
      activeShift &&
      Date.parse(eventAt) < Date.parse(activeShift.startedAt)
    ) {
      return { ok: false, reason: 'fuel-event-before-active-shift' }
    }

    const entry: FuelEntry = {
      id: identity?.entryId ?? createEntityId(),
      shiftId: activeShift?.id ?? null,
      fuelType: 'cng',
      quantityKg: calculateFuelQuantity(
        submission.amountPaid,
        submission.pricePerKg,
      ),
      pricePerKg: submission.pricePerKg,
      totalAmount: submission.amountPaid,
      odometerKm: submission.odometerKm,
      partialTankFill: submission.partialTankFill,
      eventAt,
      recordedAt,
      location: submission.location,
    }
    await this.repository.saveFuelEntry(
      entry,
      identity?.operationId ?? createOperationId(),
    )
    return { ok: true, entry, outcome: 'recorded' }
  }
}

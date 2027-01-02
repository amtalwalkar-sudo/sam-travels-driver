import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type { Shift } from '../../domain/shift/Shift'
import { validateShiftEnd, validateShiftStart } from '../../domain/shift/Shift'
import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'
import type { Cancellation } from '../../domain/trip/Cancellation'
import { createEntityId } from '../../domain/shared/EntityId'
import { createOperationId } from '../shared/OperationId'
import type {
  StartShiftResult,
  EndShiftResult,
  StartPickupLegResult,
  ArriveAtPickupResult,
} from './DriverOperationsContracts'

/** Internal cohesive use-case group. The public engine remains the sole application facade. */
export class DriverShiftUseCase {
  constructor(private readonly repository: DriverStateRepository) {}

  async startShift(
    startedAt: string,
    startOdometerKm: number,
    startLocation: GeoLocationSnapshot | null = null,
  ): Promise<StartShiftResult> {
    const activeShift = await this.repository.getActiveShift()
    if (activeShift) return { ok: false, reason: 'shift-already-active' }

    const previousShift = await this.repository.getLatestCompletedShift()
    const validation = validateShiftStart(
      startedAt,
      startOdometerKm,
      previousShift?.endOdometerKm,
      previousShift?.endedAt,
    )
    if (validation === 'invalid-start-time') {
      return { ok: false, reason: validation }
    }
    if (validation === 'invalid-start-odometer') {
      return { ok: false, reason: validation }
    }
    if (validation === 'start-odometer-before-previous-close') {
      return { ok: false, reason: validation }
    }
    if (validation === 'start-before-previous-close') {
      return { ok: false, reason: validation }
    }

    const shift: Shift = {
      id: createEntityId(),
      startedAt,
      startOdometerKm,
      endedAt: null,
      endOdometerKm: null,
      status: 'active',
      driverState: 'idle',
      stateEnteredAt: startedAt,
      pickupLegStartedAt: startedAt,
      startLocation,
      activeTripId: null,
    }
    await this.repository.saveShift(shift, createOperationId())
    return { ok: true, shift, outcome: 'started' }
  }

  async startPickupLeg(
    startedAt: string,
    pickupLocation: GeoLocationSnapshot | null = null,
  ): Promise<StartPickupLegResult> {
    const activeShift = await this.repository.getActiveShift()
    if (!activeShift) return { ok: false, reason: 'shift-not-active' }
    if (
      activeShift.driverState !== 'idle' ||
      activeShift.activeTripId !== null
    ) {
      return { ok: false, reason: 'not-idle' }
    }
    const eventTime = Date.parse(startedAt)
    if (!Number.isFinite(eventTime)) {
      return { ok: false, reason: 'invalid-event-time' }
    }
    if (eventTime < Date.parse(activeShift.startedAt)) {
      return { ok: false, reason: 'event-before-shift' }
    }
    const updatedShift: Shift = {
      ...activeShift,
      driverState: 'going-to-pickup',
      stateEnteredAt: startedAt,
      pickupLegStartedAt: startedAt,
      pickupLocation,
      pickupArrivalLocation: null,
    }
    await this.repository.saveShift(updatedShift, createOperationId())
    return { ok: true, shift: updatedShift, outcome: 'started' }
  }

  async endShift(
    endedAt: string,
    endOdometerKm: number,
    endLocation: GeoLocationSnapshot | null = null,
  ): Promise<EndShiftResult> {
    const activeShift = await this.repository.getActiveShift()
    if (!activeShift) return { ok: false, reason: 'shift-not-active' }

    const validation = validateShiftEnd(activeShift, endedAt, endOdometerKm)
    if (validation) return { ok: false, reason: validation }

    let shiftToComplete = activeShift
    const closingUnfinishedPickup =
      activeShift.driverState === 'going-to-pickup' ||
      activeShift.driverState === 'at-pickup'
    if (closingUnfinishedPickup) {
      const pickupLegStartedAt =
        activeShift.pickupLegStartedAt ?? activeShift.stateEnteredAt
      const cancelledShift: Shift = {
        ...activeShift,
        driverState: 'idle',
        stateEnteredAt: endedAt,
        pickupLegStartedAt: endedAt,
        pickupLocation: null,
        pickupArrivalLocation: null,
        endLocation,
        activeTripId: null,
      }
      const cancellation: Cancellation = {
        id: createEntityId(),
        shiftId: activeShift.id,
        pickupLegStartedAt,
        pickupArrivedAt:
          activeShift.driverState === 'at-pickup'
            ? activeShift.stateEnteredAt
            : null,
        cancellationType: 'driver',
        feeAmount: 0,
        eventAt: endedAt,
        recordedAt: endedAt,
        // The end-of-shift capture belongs to shift.endLocation; do not
        // persist the same capture a second time on the cancellation.
        location: null,
        pickupLocation: activeShift.pickupLocation ?? null,
        pickupArrivalLocation: activeShift.pickupArrivalLocation ?? null,
      }
      // Commit the unfinished pickup's history before ending the shift. If
      // the subsequent shift-end write fails, the shift remains safely Idle
      // and a retry will not create a second cancellation.
      await this.repository.saveCancellationTransition(
        cancelledShift,
        cancellation,
        createOperationId(),
      )
      shiftToComplete = cancelledShift
    }

    const completedShift: Shift = {
      ...shiftToComplete,
      endedAt,
      endOdometerKm,
      endLocation,
      status: 'completed',
    }
    try {
      await this.repository.saveShift(completedShift, createOperationId())
    } catch (error) {
      // A bridge can fail after SQLite commits. Reconcile by the stable shift
      // ID before telling the driver to retry or leaving the UI in an old state.
      try {
        const persistedShift = await this.repository.getShiftById(
          completedShift.id,
        )
        if (persistedShift?.status === 'completed') {
          return { ok: true, shift: persistedShift, outcome: 'ended' }
        }
      } catch {
        // Preserve the original write failure; workspace reconciliation is a
        // fallback if the read path is also temporarily unavailable.
      }
      if (closingUnfinishedPickup) {
        return {
          ok: false,
          reason: 'shift-end-failed-after-pickup-cancellation',
          shift: shiftToComplete,
        }
      }
      throw error
    }
    return { ok: true, shift: completedShift, outcome: 'ended' }
  }

  async arriveAtPickup(
    arrivedAt: string,
    pickupArrivalLocation: GeoLocationSnapshot | null = null,
  ): Promise<ArriveAtPickupResult> {
    const activeShift = await this.repository.getActiveShift()
    if (!activeShift) return { ok: false, reason: 'shift-not-active' }
    if (
      activeShift.driverState !== 'going-to-pickup' ||
      activeShift.activeTripId !== null
    ) {
      return { ok: false, reason: 'not-going-to-pickup' }
    }
    const arrivedTime = Date.parse(arrivedAt)
    if (!Number.isFinite(arrivedTime)) {
      return { ok: false, reason: 'invalid-event-time' }
    }
    if (arrivedTime < Date.parse(activeShift.stateEnteredAt)) {
      return { ok: false, reason: 'event-before-state' }
    }
    const updatedShift: Shift = {
      ...activeShift,
      driverState: 'at-pickup',
      stateEnteredAt: arrivedAt,
      pickupLegStartedAt:
        activeShift.pickupLegStartedAt ?? activeShift.stateEnteredAt,
      pickupArrivalLocation,
    }
    await this.repository.saveShift(updatedShift, createOperationId())
    return { ok: true, shift: updatedShift, outcome: 'arrived' }
  }
}

import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type {
  Cancellation,
  CancellationSubmission,
} from '../../domain/trip/Cancellation'
import { validateCancellation } from '../../domain/trip/Cancellation'
import type {
  FuelEntry,
  FuelSubmission,
  FuelValidationError,
} from '../../domain/fuel/FuelEntry'
import {
  calculateFuelQuantity,
  validateFuelSubmission,
} from '../../domain/fuel/FuelEntry'
import type { Shift, ShiftValidationError } from '../../domain/shift/Shift'
import { validateShiftEnd, validateShiftStart } from '../../domain/shift/Shift'
import { createEntityId } from '../../domain/shared/EntityId'
import type { EntityId } from '../../domain/shared/EntityId'
import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'
import type {
  FareSubmission,
  Trip,
  TripValidationError,
} from '../../domain/trip/Trip'
import {
  validateFareSubmission,
  validateTripEnd,
  validateTripStart,
} from '../../domain/trip/Trip'
import { createOperationId } from '../shared/OperationId'
import type { OperationId } from '../shared/OperationId'
import type { TimelineSource } from '../../domain/timeline/Timeline'
import type {
  OperationalCorrection,
  CorrectionValidationError,
} from '../../domain/corrections/Correction'
import {
  applyCorrections,
  validateCorrection,
} from '../../domain/corrections/Correction'

export type StartShiftResult =
  | { ok: true; shift: Shift; outcome: 'started' }
  | {
      ok: false
      reason:
        | 'shift-already-active'
        | 'invalid-start-time'
        | 'invalid-start-odometer'
        | 'start-odometer-before-previous-close'
    }

export type EndShiftResult =
  | { ok: true; shift: Shift; outcome: 'ended' }
  | {
      ok: false
      reason: ShiftValidationError | 'shift-not-active'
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
      reason: TripValidationError | 'trip-already-active' | 'fare-pending'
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
  | { ok: true; shift: Shift; cancellation: Cancellation; outcome: 'submitted' }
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

/**
 * Central authority for driver operational workflows.
 * Interfaces call this engine; they do not implement operational rules or
 * write to storage.
 */
export class DriverOperationsEngine {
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

  async recordCorrection(
    submission: CorrectionSubmission,
    recordedAt: string,
  ): Promise<RecordCorrectionResult> {
    const correction: OperationalCorrection = {
      ...submission,
      id: createEntityId(),
      recordedAt,
    }
    const validation = validateCorrection(correction)
    if (validation) return { ok: false, reason: validation }

    try {
      const [source, existingCorrections] = await Promise.all([
        this.getTimelineSource(),
        this.repository.getAllCorrections(),
      ])
      const latestForField = existingCorrections
        .filter(
          (item) =>
            item.targetType === correction.targetType &&
            item.targetId === correction.targetId &&
            item.field === correction.field,
        )
        .sort(
          (left, right) =>
            Date.parse(right.recordedAt) - Date.parse(left.recordedAt),
        )[0]
      if (
        latestForField &&
        Date.parse(correction.recordedAt) <=
          Date.parse(latestForField.recordedAt)
      ) {
        return { ok: false, reason: 'invalid-correction-time' }
      }
      applyCorrections(source, [...existingCorrections, correction])
      await this.repository.saveCorrection(correction, createOperationId())
      return { ok: true, correction, outcome: 'recorded' }
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      const knownErrors: CorrectionValidationError[] = [
        'correction-reason-required',
        'correction-reason-too-long',
        'correction-recorded-before-target',
        'invalid-correction-time',
        'invalid-correction-value',
        'correction-field-not-supported',
        'correction-target-not-found',
        'correction-stale-value',
      ]
      if (knownErrors.includes(reason as CorrectionValidationError)) {
        return { ok: false, reason: reason as CorrectionValidationError }
      }
      return { ok: false, reason: 'correction-persistence-failed' }
    }
  }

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

  async getActiveTrip(): Promise<Trip | null> {
    const shift = await this.repository.getActiveShift()
    if (!shift?.activeTripId) return null
    return this.repository.getTripById(shift.activeTripId)
  }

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

  async startTrip(
    passengerStartedAt: string,
    rideStartedLocation: GeoLocationSnapshot | null = null,
  ): Promise<StartTripResult> {
    const activeShift = await this.repository.getActiveShift()
    if (!activeShift) return { ok: false, reason: 'shift-not-active' }
    if (activeShift.driverState === 'passenger-onboard') {
      return { ok: false, reason: 'trip-already-active' }
    }
    if (activeShift.driverState === 'fare-pending') {
      return { ok: false, reason: 'fare-pending' }
    }

    const validation = validateTripStart(activeShift, passengerStartedAt)
    if (validation) return { ok: false, reason: validation }

    const trip: Trip = {
      id: createEntityId(),
      shiftId: activeShift.id,
      pickupLegStartedAt:
        activeShift.pickupLegStartedAt ?? activeShift.stateEnteredAt,
      pickupArrivedAt:
        activeShift.driverState === 'at-pickup'
          ? activeShift.stateEnteredAt
          : null,
      passengerStartedAt,
      endedAt: null,
      status: 'in-progress',
      fareAmount: null,
      tollAmount: null,
      parkingAmount: null,
      fareSubmittedAt: null,
      locationSnapshots: {
        pickup: activeShift.pickupLocation ?? null,
        pickupArrived: activeShift.pickupArrivalLocation ?? null,
        rideStarted: rideStartedLocation,
        rideEnded: null,
      },
    }
    // Ownership of pickup snapshots moves from the live shift to the trip
    // record in this same atomic transition. A capture is persisted once.
    const updatedShift: Shift = {
      ...activeShift,
      driverState: 'passenger-onboard',
      stateEnteredAt: passengerStartedAt,
      pickupLegStartedAt:
        activeShift.pickupLegStartedAt ?? activeShift.stateEnteredAt,
      pickupLocation: null,
      pickupArrivalLocation: null,
      activeTripId: trip.id,
    }
    await this.repository.saveTripTransition(
      updatedShift,
      trip,
      createOperationId(),
    )
    return { ok: true, shift: updatedShift, trip, outcome: 'started' }
  }

  async endTrip(
    endedAt: string,
    rideEndedLocation: GeoLocationSnapshot | null = null,
  ): Promise<EndTripResult> {
    const activeShift = await this.repository.getActiveShift()
    if (!activeShift) return { ok: false, reason: 'shift-not-active' }
    if (
      activeShift.driverState !== 'passenger-onboard' ||
      !activeShift.activeTripId
    ) {
      return { ok: false, reason: 'no-active-trip' }
    }

    const activeTrip = await this.repository.getTripById(
      activeShift.activeTripId,
    )
    if (!activeTrip) return { ok: false, reason: 'trip-not-found' }

    const validation = validateTripEnd(activeTrip, endedAt)
    if (validation) return { ok: false, reason: validation }

    const endedTrip: Trip = {
      ...activeTrip,
      endedAt,
      status: 'awaiting-fare',
      locationSnapshots: {
        pickup:
          activeTrip.locationSnapshots?.pickup ??
          activeShift.pickupLocation ??
          null,
        pickupArrived:
          activeTrip.locationSnapshots?.pickupArrived ??
          activeShift.pickupArrivalLocation ??
          null,
        rideStarted: activeTrip.locationSnapshots?.rideStarted ?? null,
        rideEnded: rideEndedLocation,
      },
    }
    const updatedShift: Shift = {
      ...activeShift,
      driverState: 'fare-pending',
      stateEnteredAt: endedAt,
      activeTripId: activeTrip.id,
    }
    await this.repository.saveTripTransition(
      updatedShift,
      endedTrip,
      createOperationId(),
    )
    return { ok: true, shift: updatedShift, trip: endedTrip, outcome: 'ended' }
  }
  async submitCancellation(
    submission: CancellationSubmission,
    eventAt: string,
    recordedAt: string,
    location: GeoLocationSnapshot | null = null,
  ): Promise<SubmitCancellationResult> {
    const activeShift = await this.repository.getActiveShift()
    if (!activeShift) return { ok: false, reason: 'shift-not-active' }
    const validation = validateCancellation(
      activeShift,
      submission,
      eventAt,
      recordedAt,
    )
    if (validation) return { ok: false, reason: validation }
    const cancellation: Cancellation = {
      id: createEntityId(),
      shiftId: activeShift.id,
      pickupLegStartedAt:
        activeShift.pickupLegStartedAt ?? activeShift.stateEnteredAt,
      pickupArrivedAt:
        activeShift.driverState === 'at-pickup'
          ? activeShift.stateEnteredAt
          : null,
      cancellationType: submission.cancellationType,
      feeAmount: submission.feeAmount,
      eventAt,
      recordedAt,
      location,
      pickupLocation: activeShift.pickupLocation ?? null,
      pickupArrivalLocation: activeShift.pickupArrivalLocation ?? null,
    }
    const updatedShift: Shift = {
      ...activeShift,
      driverState: 'idle',
      stateEnteredAt: recordedAt,
      pickupLocation: null,
      pickupArrivalLocation: null,
      pickupLegStartedAt: recordedAt,
      activeTripId: null,
    }
    await this.repository.saveCancellationTransition(
      updatedShift,
      cancellation,
      createOperationId(),
    )
    return { ok: true, shift: updatedShift, cancellation, outcome: 'submitted' }
  }

  async submitFare(
    fare: FareSubmission,
    submittedAt: string,
  ): Promise<SubmitFareResult> {
    const activeShift = await this.repository.getActiveShift()
    if (!activeShift) return { ok: false, reason: 'shift-not-active' }
    if (
      activeShift.driverState !== 'fare-pending' ||
      !activeShift.activeTripId
    ) {
      return { ok: false, reason: 'fare-not-pending' }
    }

    const pendingTrip = await this.repository.getTripById(
      activeShift.activeTripId,
    )
    if (!pendingTrip) return { ok: false, reason: 'trip-not-found' }
    const validation = validateFareSubmission(pendingTrip, fare, submittedAt)
    if (validation) return { ok: false, reason: validation }

    const completedTrip: Trip = {
      ...pendingTrip,
      status: 'completed',
      fareAmount: fare.fareAmount,
      tollAmount: fare.tollAmount,
      parkingAmount: fare.parkingAmount,
      fareSubmittedAt: submittedAt,
    }
    const updatedShift: Shift = {
      ...activeShift,
      driverState: 'idle',
      stateEnteredAt: submittedAt,
      pickupLegStartedAt: submittedAt,
      activeTripId: null,
    }
    await this.repository.saveTripTransition(
      updatedShift,
      completedTrip,
      createOperationId(),
    )
    return {
      ok: true,
      shift: updatedShift,
      trip: completedTrip,
      outcome: 'submitted',
    }
  }
}

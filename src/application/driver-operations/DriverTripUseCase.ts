import type { DriverStateRepository } from '../ports/DriverStateRepository'
import type {
  Cancellation,
  CancellationSubmission,
} from '../../domain/trip/Cancellation'
import { validateCancellation } from '../../domain/trip/Cancellation'
import type { Shift } from '../../domain/shift/Shift'
import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'
import type {
  FareSubmission,
  Trip,
} from '../../domain/trip/Trip'
import {
  validateFareSubmission,
  validateTripEnd,
  validateTripStart,
} from '../../domain/trip/Trip'
import { createEntityId } from '../../domain/shared/EntityId'
import { createOperationId } from '../shared/OperationId'
import type {
  StartTripResult,
  EndTripResult,
  SubmitCancellationResult,
  SubmitFareResult,
} from './DriverOperationsContracts'

/** Internal cohesive use-case group. The public engine remains the sole application facade. */
export class DriverTripUseCase {
  constructor(private readonly repository: DriverStateRepository) {}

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

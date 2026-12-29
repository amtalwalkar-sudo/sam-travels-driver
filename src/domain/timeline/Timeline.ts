import type { Cancellation } from '../trip/Cancellation'
import type { Shift } from '../shift/Shift'
import type { FuelEntry } from '../fuel/FuelEntry'
import type { Trip } from '../trip/Trip'
import type { GeoLocationSnapshot } from '../shared/GeoLocation'
import {
  applyCorrections,
  correctionAuditEntries,
} from '../corrections/Correction'
import type { OperationalCorrection } from '../corrections/Correction'

export type TimelineEventType =
  | 'shift-started'
  | 'shift-ended'
  | 'pickup-leg-started'
  | 'pickup-arrived'
  | 'trip-started'
  | 'trip-ended'
  | 'fare-submitted'
  | 'cancellation'
  | 'fuel'
  | 'correction'

export interface TimelineEntry {
  readonly id: string
  readonly type: TimelineEventType
  readonly eventAt: string
  /**
   * Null where the original record did not retain a separate commit timestamp.
   */
  readonly recordedAt: string | null
  readonly shiftId: string | null
  readonly title: string
  readonly detail: string
  readonly amount: number | null
  readonly location?: GeoLocationSnapshot | null
}

export interface TimelineSource {
  readonly shifts: readonly Shift[]
  readonly trips: readonly Trip[]
  readonly cancellations: readonly Cancellation[]
  readonly fuelEntries: readonly FuelEntry[]
}

export function buildTimeline(
  source: TimelineSource,
  corrections: readonly OperationalCorrection[] = [],
): TimelineEntry[] {
  const effectiveSource = corrections.length
    ? applyCorrections(source, corrections)
    : source
  const entries: TimelineEntry[] = []

  for (const shift of effectiveSource.shifts) {
    entries.push({
      id: `shift-started:${shift.id}`,
      type: 'shift-started',
      eventAt: shift.startedAt,
      recordedAt: null,
      shiftId: shift.id,
      title: 'Shift started',
      detail: `Starting odometer: ${shift.startOdometerKm.toLocaleString()} km`,
      amount: null,
      location: shift.startLocation,
    })
    if (shift.endedAt) {
      entries.push({
        id: `shift-ended:${shift.id}`,
        type: 'shift-ended',
        eventAt: shift.endedAt,
        recordedAt: null,
        shiftId: shift.id,
        title: 'Shift ended',
        detail: `Closing odometer: ${shift.endOdometerKm?.toLocaleString() ?? '—'} km`,
        amount: null,
        location: shift.endLocation,
      })
    }
  }

  for (const trip of effectiveSource.trips) {
    entries.push({
      id: `pickup-leg-started:${trip.id}`,
      type: 'pickup-leg-started',
      eventAt: trip.pickupLegStartedAt,
      recordedAt: null,
      shiftId: trip.shiftId,
      title: 'Pickup leg started',
      detail: 'Started travelling to the pickup',
      amount: null,
      location: trip.locationSnapshots?.pickup ?? null,
    })
    if (trip.pickupArrivedAt) {
      entries.push({
        id: `pickup-arrived:${trip.id}`,
        type: 'pickup-arrived',
        eventAt: trip.pickupArrivedAt,
        recordedAt: null,
        shiftId: trip.shiftId,
        title: 'Arrived at pickup',
        detail: 'Pickup waiting period started',
        amount: null,
        location: trip.locationSnapshots?.pickupArrived ?? null,
      })
    }
    entries.push({
      id: `trip-started:${trip.id}`,
      type: 'trip-started',
      eventAt: trip.passengerStartedAt,
      recordedAt: null,
      shiftId: trip.shiftId,
      title: 'Passenger trip started',
      detail: 'Passenger onboard',
      amount: null,
      location: trip.locationSnapshots?.rideStarted ?? null,
    })
    if (trip.endedAt) {
      entries.push({
        id: `trip-ended:${trip.id}`,
        type: 'trip-ended',
        eventAt: trip.endedAt,
        recordedAt: null,
        shiftId: trip.shiftId,
        title: 'Passenger trip ended',
        detail: 'Fare entry became pending',
        amount: null,
        location: trip.locationSnapshots?.rideEnded ?? null,
      })
    }
    if (trip.fareSubmittedAt) {
      entries.push({
        id: `fare-submitted:${trip.id}`,
        type: 'fare-submitted',
        eventAt: trip.fareSubmittedAt,
        recordedAt: null,
        shiftId: trip.shiftId,
        title: 'Fare recorded',
        detail: [
          `Fare ₹${(trip.fareAmount ?? 0).toFixed(2)}`,
          `Toll ₹${(trip.tollAmount ?? 0).toFixed(2)}`,
          `Parking ₹${(trip.parkingAmount ?? 0).toFixed(2)}`,
        ].join(' · '),
        amount: trip.fareAmount ?? 0,
      })
    }
  }

  for (const cancellation of effectiveSource.cancellations) {
    entries.push({
      id: `pickup-leg-started:cancellation:${cancellation.id}`,
      type: 'pickup-leg-started',
      eventAt: cancellation.pickupLegStartedAt,
      recordedAt: null,
      shiftId: cancellation.shiftId,
      title: 'Pickup leg started',
      detail: 'Started travelling to the pickup',
      amount: null,
      // The shift fallback preserves legacy records created before pickup
      // snapshot ownership was transferred to trip/cancellation records.
      location:
        cancellation.pickupLocation ??
        effectiveSource.shifts.find(
          (shift) => shift.id === cancellation.shiftId,
        )?.pickupLocation ??
        null,
    })
    if (cancellation.pickupArrivedAt) {
      entries.push({
        id: `pickup-arrived:cancellation:${cancellation.id}`,
        type: 'pickup-arrived',
        eventAt: cancellation.pickupArrivedAt,
        recordedAt: null,
        shiftId: cancellation.shiftId,
        title: 'Arrived at pickup',
        detail: 'Pickup waiting period started',
        amount: null,
        location: cancellation.pickupArrivalLocation,
      })
    }
    entries.push({
      id: `cancellation:${cancellation.id}`,
      type: 'cancellation',
      eventAt: cancellation.eventAt,
      recordedAt: cancellation.recordedAt,
      shiftId: cancellation.shiftId,
      title: `${
        cancellation.cancellationType === 'driver' ? 'Driver' : 'Passenger'
      } cancellation`,
      detail: `Cancellation fee ₹${cancellation.feeAmount.toFixed(2)}`,
      amount: cancellation.feeAmount,
      location: cancellation.location,
    })
  }

  for (const fuel of effectiveSource.fuelEntries) {
    entries.push({
      id: `fuel:${fuel.id}`,
      type: 'fuel',
      eventAt: fuel.eventAt,
      recordedAt: fuel.recordedAt,
      shiftId: fuel.shiftId,
      title: 'CNG refill',
      detail: [
        `${fuel.quantityKg.toFixed(3)} kg`,
        `₹${fuel.pricePerKg.toFixed(2)}/kg`,
        fuel.partialTankFill ? 'Partial tank fill' : 'Full tank fill',
        `Odometer ${fuel.odometerKm.toLocaleString()} km`,
      ]
        .filter(Boolean)
        .join(' · '),
      amount: fuel.totalAmount,
      location: fuel.location,
    })
  }

  entries.push(...correctionAuditEntries(corrections))

  return entries.sort((left, right) => {
    const eventOrder = Date.parse(right.eventAt) - Date.parse(left.eventAt)
    return eventOrder || left.id.localeCompare(right.id)
  })
}

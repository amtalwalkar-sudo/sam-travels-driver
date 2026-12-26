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
}

export interface TimelineSource {
  readonly shifts: readonly Shift[]
  readonly trips: readonly Trip[]
  readonly cancellations: readonly Cancellation[]
  readonly fuelEntries: readonly FuelEntry[]
}

function locationDetail(
  location: GeoLocationSnapshot | null | undefined,
): string {
  if (!location) return 'GPS snapshot unavailable'
  const coordinates = `GPS ${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`
  const accuracy =
    location.accuracyMeters === null
      ? ''
      : ` (±${Math.round(location.accuracyMeters)} m)`
  return `${coordinates}${accuracy} · captured ${location.capturedAt}`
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
      detail: [
        `Starting odometer: ${shift.startOdometerKm.toLocaleString()} km`,
        locationDetail(shift.startLocation),
      ].join(' · '),
      amount: null,
    })
    if (shift.endedAt) {
      entries.push({
        id: `shift-ended:${shift.id}`,
        type: 'shift-ended',
        eventAt: shift.endedAt,
        recordedAt: null,
        shiftId: shift.id,
        title: 'Shift ended',
        detail: [
          `Closing odometer: ${shift.endOdometerKm?.toLocaleString() ?? '—'} km`,
          locationDetail(shift.endLocation),
        ].join(' · '),
        amount: null,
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
      detail: [
        'Started travelling to the pickup',
        locationDetail(trip.locationSnapshots?.pickup),
      ]
        .filter(Boolean)
        .join(' · '),
      amount: null,
    })
    if (trip.pickupArrivedAt) {
      entries.push({
        id: `pickup-arrived:${trip.id}`,
        type: 'pickup-arrived',
        eventAt: trip.pickupArrivedAt,
        recordedAt: null,
        shiftId: trip.shiftId,
        title: 'Arrived at pickup',
        detail: [
          'Pickup waiting period started',
          locationDetail(trip.locationSnapshots?.pickupArrived),
        ].join(' · '),
        amount: null,
      })
    }
    entries.push({
      id: `trip-started:${trip.id}`,
      type: 'trip-started',
      eventAt: trip.passengerStartedAt,
      recordedAt: null,
      shiftId: trip.shiftId,
      title: 'Passenger trip started',
      detail: [
        'Passenger onboard',
        locationDetail(trip.locationSnapshots?.rideStarted),
      ]
        .filter(Boolean)
        .join(' · '),
      amount: null,
    })
    if (trip.endedAt) {
      entries.push({
        id: `trip-ended:${trip.id}`,
        type: 'trip-ended',
        eventAt: trip.endedAt,
        recordedAt: null,
        shiftId: trip.shiftId,
        title: 'Passenger trip ended',
        detail: [
          'Fare entry became pending',
          locationDetail(trip.locationSnapshots?.rideEnded),
        ]
          .filter(Boolean)
          .join(' · '),
        amount: null,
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
    })
    if (cancellation.pickupArrivedAt) {
      entries.push({
        id: `pickup-arrived:cancellation:${cancellation.id}`,
        type: 'pickup-arrived',
        eventAt: cancellation.pickupArrivedAt,
        recordedAt: null,
        shiftId: cancellation.shiftId,
        title: 'Arrived at pickup',
        detail: [
          'Pickup waiting period started',
          locationDetail(cancellation.pickupArrivalLocation),
        ].join(' · '),
        amount: null,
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
      detail: [
        `Cancellation fee ₹${cancellation.feeAmount.toFixed(2)}`,
        locationDetail(cancellation.location),
      ]
        .filter(Boolean)
        .join(' · '),
      amount: cancellation.feeAmount,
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
        locationDetail(fuel.location),
      ]
        .filter(Boolean)
        .join(' · '),
      amount: fuel.totalAmount,
    })
  }

  entries.push(...correctionAuditEntries(corrections))

  return entries.sort((left, right) => {
    const eventOrder = Date.parse(right.eventAt) - Date.parse(left.eventAt)
    return eventOrder || left.id.localeCompare(right.id)
  })
}

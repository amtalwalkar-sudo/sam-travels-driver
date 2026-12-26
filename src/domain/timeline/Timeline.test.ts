import { describe, expect, it } from 'vitest'
import type { FuelEntry } from '../fuel/FuelEntry'
import type { Shift } from '../shift/Shift'
import type { Cancellation } from '../trip/Cancellation'
import type { Trip } from '../trip/Trip'
import { buildTimeline } from './Timeline'

const shift: Shift = {
  id: 'shift-1' as Shift['id'],
  startedAt: '2026-12-26T05:00:00.000Z',
  startOdometerKm: 1200,
  endedAt: '2026-12-26T10:00:00.000Z',
  endOdometerKm: 1320,
  status: 'completed',
  driverState: 'going-to-pickup',
  stateEnteredAt: '2026-12-26T10:00:00.000Z',
  pickupLegStartedAt: '2026-12-26T09:00:00.000Z',
  startLocation: {
    latitude: 19.05,
    longitude: 72.85,
    accuracyMeters: 20,
    capturedAt: '2026-12-26T05:00:01.000Z',
  },
  endLocation: {
    latitude: 19.11,
    longitude: 72.91,
    accuracyMeters: 18,
    capturedAt: '2026-12-26T10:00:01.000Z',
  },
  activeTripId: null,
}

const trip: Trip = {
  id: 'trip-1' as Trip['id'],
  shiftId: shift.id,
  pickupLegStartedAt: '2026-12-26T06:00:00.000Z',
  pickupArrivedAt: '2026-12-26T06:05:00.000Z',
  passengerStartedAt: '2026-12-26T06:10:00.000Z',
  endedAt: '2026-12-26T06:40:00.000Z',
  status: 'completed',
  fareAmount: 250,
  tollAmount: 20,
  parkingAmount: 0,
  fareSubmittedAt: '2026-12-26T06:41:00.000Z',
  locationSnapshots: {
    pickup: {
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      capturedAt: '2026-12-26T06:00:00.000Z',
    },
    pickupArrived: {
      latitude: 19.077,
      longitude: 72.878,
      accuracyMeters: 9,
      capturedAt: '2026-12-26T06:05:00.000Z',
    },
    rideStarted: {
      latitude: 19.08,
      longitude: 72.88,
      accuracyMeters: 10,
      capturedAt: '2026-12-26T06:10:00.000Z',
    },
    rideEnded: {
      latitude: 19.09,
      longitude: 72.89,
      accuracyMeters: 14,
      capturedAt: '2026-12-26T06:40:00.000Z',
    },
  },
}

const cancellation: Cancellation = {
  id: 'cancel-1' as Cancellation['id'],
  shiftId: shift.id,
  pickupLegStartedAt: '2026-12-26T07:00:00.000Z',
  pickupArrivedAt: '2026-12-26T07:03:00.000Z',
  cancellationType: 'passenger',
  feeAmount: 15,
  eventAt: '2026-12-26T07:05:00.000Z',
  recordedAt: '2026-12-26T07:05:03.000Z',
  pickupArrivalLocation: {
    latitude: 19.071,
    longitude: 72.871,
    accuracyMeters: 11,
    capturedAt: '2026-12-26T07:03:00.000Z',
  },
  location: {
    latitude: 19.07,
    longitude: 72.87,
    accuracyMeters: 15,
    capturedAt: '2026-12-26T07:05:00.000Z',
  },
}

const fuel: FuelEntry = {
  id: 'fuel-1' as FuelEntry['id'],
  shiftId: shift.id,
  fuelType: 'cng',
  quantityKg: 5.125,
  pricePerKg: 78,
  totalAmount: 399.75,
  odometerKm: 1280,
  partialTankFill: true,
  eventAt: '2026-12-26T08:00:00.000Z',
  recordedAt: '2026-12-26T08:00:04.000Z',
  location: null,
}

describe('buildTimeline', () => {
  it('projects records in event-time order without inventing record times', () => {
    const entries = buildTimeline({
      shifts: [shift],
      trips: [trip],
      cancellations: [cancellation],
      fuelEntries: [fuel],
    })

    expect(entries.map((entry) => entry.type)).toEqual([
      'shift-ended',
      'fuel',
      'cancellation',
      'pickup-arrived',
      'pickup-leg-started',
      'fare-submitted',
      'trip-ended',
      'trip-started',
      'pickup-arrived',
      'pickup-leg-started',
      'shift-started',
    ])
    expect(entries.find((entry) => entry.type === 'fuel')).toMatchObject({
      eventAt: fuel.eventAt,
      recordedAt: fuel.recordedAt,
      detail: expect.stringContaining('Partial tank fill'),
    })
    expect(entries.find((entry) => entry.type === 'fuel')?.detail).toContain(
      'GPS snapshot unavailable',
    )

    const fuelWithLocation = {
      ...fuel,
      location: {
        latitude: 19.076,
        longitude: 72.8777,
        accuracyMeters: 12,
        capturedAt: '2026-12-26T08:00:02.000Z',
      },
    }
    const locatedFuel = buildTimeline({
      shifts: [shift],
      trips: [],
      cancellations: [],
      fuelEntries: [fuelWithLocation],
    }).find((entry) => entry.type === 'fuel')
    expect(locatedFuel?.detail).toContain('captured 2026-12-26T08:00:02.000Z')
    expect(
      entries.find((entry) => entry.id === 'pickup-leg-started:trip-1')?.detail,
    ).toContain('GPS 19.07600, 72.87770')
    expect(
      entries.find((entry) => entry.id === 'pickup-leg-started:trip-1')?.detail,
    ).toContain('captured 2026-12-26T06:00:00.000Z')
    expect(
      entries.find((entry) => entry.id === 'pickup-arrived:trip-1')?.detail,
    ).toContain('captured 2026-12-26T06:05:00.000Z')
    expect(
      entries.find((entry) => entry.type === 'shift-started')?.detail,
    ).toContain('captured 2026-12-26T05:00:01.000Z')
    expect(
      entries.find((entry) => entry.type === 'shift-ended')?.detail,
    ).toContain('captured 2026-12-26T10:00:01.000Z')
    const cancellationArrival = entries.find(
      (entry) => entry.id === 'pickup-arrived:cancellation:cancel-1',
    )
    expect(cancellationArrival?.detail).toContain(
      'captured 2026-12-26T07:03:00.000Z',
    )
    expect(
      entries.find((entry) => entry.type === 'trip-started')?.detail,
    ).toContain('GPS 19.08000, 72.88000')
    expect(
      entries.find((entry) => entry.type === 'trip-ended')?.detail,
    ).toContain('GPS 19.09000, 72.89000')
    expect(
      entries.find((entry) => entry.type === 'cancellation')?.detail,
    ).toContain('GPS 19.07000, 72.87000')
    expect(
      entries.find((entry) => entry.type === 'shift-started')?.recordedAt,
    ).toBeNull()
  })
})

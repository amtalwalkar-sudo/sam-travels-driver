import { describe, expect, it } from 'vitest'
import type { FuelEntry } from '../fuel/FuelEntry'
import type { Shift } from '../shift/Shift'
import type { Cancellation } from '../trip/Cancellation'
import type { Trip } from '../trip/Trip'
import type { OperationalCorrection } from '../corrections/Correction'
import { buildTimeline, timelineToCsv } from './Timeline'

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
  it(
    'projects operational records in event-time order without inventing record times',
    () => {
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
      expect(
        entries.find((entry) => entry.type === 'shift-started')?.recordedAt,
      ).toBeNull()
    },
  )

  it(
    'shows corrected effective values and a separate correction audit event',
    () => {
      const correction: OperationalCorrection = {
        id: 'correction-1' as never,
        targetType: 'trip',
        targetId: trip.id,
        field: 'fareAmount',
        previousValue: 250,
        correctedValue: 300,
        reason: 'Receipt verified',
        recordedAt: '2026-12-26T06:45:00.000Z',
      }
      const entries = buildTimeline(
        {
          shifts: [],
          trips: [trip],
          cancellations: [],
          fuelEntries: [],
        },
        [correction],
      )
      expect(
        entries.find((entry) => entry.type === 'fare-submitted')?.detail,
      ).toContain('Fare ₹300.00')
      expect(
        entries.find((entry) => entry.type === 'correction')?.detail,
      ).toContain('Receipt verified')
      expect(trip.fareAmount).toBe(250)
    },
  )

  it('exports readable CSV with separate event and record timestamps', () => {
    const entries = buildTimeline({
      shifts: [],
      trips: [],
      cancellations: [cancellation],
      fuelEntries: [fuel],
    })
    const csv = timelineToCsv(entries)
    expect(csv).toContain('"Event date/time","Record saved at"')
    expect(csv).toContain(
      '"2026-12-26T08:00:00.000Z","2026-12-26T08:00:04.000Z"',
    )
    expect(csv).toContain('"CNG refill"')
    expect(csv).toContain('Partial tank fill')
  })

  it('returns an empty export with a header when there is no history', () => {
    expect(timelineToCsv([]).split('\r\n')).toHaveLength(1)
  })
})

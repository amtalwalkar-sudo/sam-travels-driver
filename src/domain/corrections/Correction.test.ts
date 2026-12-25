import { describe, expect, it } from 'vitest'
import type { FuelEntry } from '../fuel/FuelEntry'
import type { OperationalCorrection } from './Correction'
import type { Trip } from '../trip/Trip'
import { applyCorrections, validateCorrection } from './Correction'

const trip: Trip = {
  id: 'trip-1' as never,
  shiftId: 'shift-1' as never,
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

const fuel: FuelEntry = {
  id: 'fuel-1' as never,
  shiftId: null,
  fuelType: 'cng',
  quantityKg: 5,
  pricePerKg: 80,
  totalAmount: 400,
  odometerKm: 1280,
  partialTankFill: false,
  eventAt: '2026-12-26T08:00:00.000Z',
  recordedAt: '2026-12-26T08:00:04.000Z',
  location: null,
}

function correction(
  overrides: Partial<OperationalCorrection> = {},
): OperationalCorrection {
  return {
    id: 'correction-1' as never,
    targetType: 'trip' as const,
    targetId: trip.id,
    field: 'fareAmount' as const,
    previousValue: 250,
    correctedValue: 275,
    reason: 'Corrected from the receipt',
    recordedAt: '2026-12-26T09:00:00.000Z',
    ...overrides,
  }
}

describe('operational corrections', () => {
  it('requires a reason and a valid non-negative value', () => {
    expect(validateCorrection(correction({ reason: '  ' }))).toBe(
      'correction-reason-required',
    )
    expect(validateCorrection(correction({ correctedValue: -1 }))).toBe(
      'invalid-correction-value',
    )
  })

  it('applies sequential corrections without mutating the source record', () => {
    const source = {
      shifts: [],
      trips: [trip],
      cancellations: [],
      fuelEntries: [],
    }
    const result = applyCorrections(source, [
      correction({ id: 'c1' as never, correctedValue: 275 }),
      correction({
        id: 'c2' as never,
        previousValue: 275,
        correctedValue: 300,
        recordedAt: '2026-12-26T09:01:00.000Z',
      }),
    ])
    expect(trip.fareAmount).toBe(250)
    expect(result.trips[0].fareAmount).toBe(300)
  })

  it(
    'rejects stale previous values instead of overwriting a newer correction',
    () => {
      expect(() =>
        applyCorrections(
          { shifts: [], trips: [trip], cancellations: [], fuelEntries: [] },
          [correction({ previousValue: 200 })],
        ),
      ).toThrow('correction-stale-value')
    },
  )

  it(
    'recalculates CNG quantity when price or paid amount is corrected',
    () => {
      const result = applyCorrections(
        { shifts: [], trips: [], cancellations: [], fuelEntries: [fuel] },
        [
          correction({
            targetType: 'fuel',
            targetId: fuel.id,
            field: 'totalAmount',
            previousValue: 400,
            correctedValue: 440,
          }),
        ],
      )
      expect(result.fuelEntries[0].totalAmount).toBe(440)
      expect(result.fuelEntries[0].quantityKg).toBe(5.5)
      expect(fuel.totalAmount).toBe(400)
    },
  )
})

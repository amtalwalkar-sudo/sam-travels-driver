import { describe, expect, it } from 'vitest'
import {
  calculateFuelQuantity,
  calculateFullToFullMileageIntervals,
  validateFuelSubmission,
} from './FuelEntry'

const validSubmission = {
  amountPaid: 665.13,
  location: null,
  pricePerKg: 78.25,
  odometerKm: 12500,
  partialTankFill: false,
}

describe('fuel entry domain rules', () => {
  it('calculates CNG quantity from the amount paid and price per kg', () => {
    expect(calculateFuelQuantity(665.13, 78.25)).toBe(8.5)
  })

  it('rounds calculated quantity to the nearest 0.001 kg', () => {
    expect(calculateFuelQuantity(1, 3)).toBe(0.333)
    expect(calculateFuelQuantity(2, 3)).toBe(0.667)
  })

  it('accepts a valid background GPS snapshot', () => {
    expect(
      validateFuelSubmission(
        {
          ...validSubmission,
          location: {
            latitude: 19.076,
            longitude: 72.8777,
            accuracyMeters: 12,
            capturedAt: '2026-12-26T10:00:00.000Z',
          },
        },
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
      ),
    ).toBeNull()
  })

  it('rejects invalid GPS coordinates without requiring location to exist', () => {
    expect(
      validateFuelSubmission(
        {
          ...validSubmission,
          location: {
            latitude: 91,
            longitude: 72,
            accuracyMeters: null,
            capturedAt: '2026-12-26T10:00:00.000Z',
          },
        },
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
      ),
    ).toBe('invalid-fuel-location')
  })

  it('accepts a valid full CNG refill', () => {
    expect(
      validateFuelSubmission(
        validSubmission,
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
        12400,
      ),
    ).toBeNull()
  })

  it('accepts partial fills as valid fuel records', () => {
    expect(
      validateFuelSubmission(
        { ...validSubmission, partialTankFill: true },
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
      ),
    ).toBeNull()
  })

  it('rejects non-positive amount and price', () => {
    expect(
      validateFuelSubmission(
        { ...validSubmission, amountPaid: 0 },
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
      ),
    ).toBe('invalid-fuel-amount')
    expect(
      validateFuelSubmission(
        { ...validSubmission, pricePerKg: -1 },
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
      ),
    ).toBe('invalid-fuel-price')
  })

  it('rejects odometer readings below the previous fuel record', () => {
    expect(
      validateFuelSubmission(
        { ...validSubmission, odometerKm: 12499 },
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
        12500,
      ),
    ).toBe('fuel-odometer-before-previous-entry')
  })

  it('accumulates partial refills without treating them as full-tank boundaries', () => {
    const entries = [
      {
        id: 'full-1' as never,
        shiftId: null,
        fuelType: 'cng' as const,
        quantityKg: 10,
        pricePerKg: 78,
        totalAmount: 780,
        odometerKm: 1000,
        partialTankFill: false,
        eventAt: '2026-12-26T08:00:00.000Z',
        recordedAt: '2026-12-26T08:00:01.000Z',
        location: null,
      },
      {
        id: 'partial-1' as never,
        shiftId: null,
        fuelType: 'cng' as const,
        quantityKg: 4,
        pricePerKg: 78,
        totalAmount: 312,
        odometerKm: 1050,
        partialTankFill: true,
        eventAt: '2026-12-26T09:00:00.000Z',
        recordedAt: '2026-12-26T09:00:01.000Z',
        location: null,
      },
      {
        id: 'partial-2' as never,
        shiftId: null,
        fuelType: 'cng' as const,
        quantityKg: 3,
        pricePerKg: 78,
        totalAmount: 234,
        odometerKm: 1100,
        partialTankFill: true,
        eventAt: '2026-12-26T10:00:00.000Z',
        recordedAt: '2026-12-26T10:00:01.000Z',
        location: null,
      },
      {
        id: 'full-2' as never,
        shiftId: null,
        fuelType: 'cng' as const,
        quantityKg: 8,
        pricePerKg: 78,
        totalAmount: 624,
        odometerKm: 1200,
        partialTankFill: false,
        eventAt: '2026-12-26T11:00:00.000Z',
        recordedAt: '2026-12-26T11:00:01.000Z',
        location: null,
      },
    ]

    expect(calculateFullToFullMileageIntervals(entries)).toMatchObject([
      {
        startFuelEntryId: 'full-1',
        endFuelEntryId: 'full-2',
        distanceKm: 200,
        fuelKg: 15,
        kilometresPerKg: 200 / 15,
      },
    ])
  })

  it('requires valid timestamps and recording after the event', () => {
    expect(
      validateFuelSubmission(
        validSubmission,
        'bad',
        '2026-12-26T10:00:01.000Z',
      ),
    ).toBe('invalid-fuel-event-time')
    expect(
      validateFuelSubmission(
        validSubmission,
        '2026-12-26T10:00:01.000Z',
        '2026-12-26T10:00:00.000Z',
      ),
    ).toBe('fuel-recorded-before-event')
  })
})

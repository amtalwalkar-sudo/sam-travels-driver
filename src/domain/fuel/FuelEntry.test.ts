import { describe, expect, it } from 'vitest'
import {
  calculateFuelTotal,
  validateFuelSubmission,
} from './FuelEntry'

const validSubmission = {
  quantityKg: 8.5,
  pricePerKg: 78.25,
  odometerKm: 12500,
  partialTankFill: false,
}

describe('fuel entry domain rules', () => {
  it('calculates a two-decimal total from quantity and unit price', () => {
    expect(calculateFuelTotal(8.5, 78.25)).toBe(665.13)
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

  it('rejects non-positive quantity and price', () => {
    expect(
      validateFuelSubmission(
        { ...validSubmission, quantityKg: 0 },
        '2026-12-26T10:00:00.000Z',
        '2026-12-26T10:00:01.000Z',
      ),
    ).toBe('invalid-fuel-quantity')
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

  it('requires valid timestamps and recording after the event', () => {
    expect(
      validateFuelSubmission(validSubmission, 'bad', '2026-12-26T10:00:01.000Z'),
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

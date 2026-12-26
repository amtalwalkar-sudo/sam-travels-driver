import { describe, expect, it } from 'vitest'
import { entityIdFrom } from '../shared/EntityId'
import { validateShiftEnd, validateShiftStart, type Shift } from './Shift'

function activeShift(overrides: Partial<Shift> = {}): Shift {
  return {
    id: entityIdFrom('shift-1'),
    startedAt: '2026-12-25T04:00:00.000Z',
    startOdometerKm: 12000,
    endedAt: null,
    endOdometerKm: null,
    status: 'active',
    driverState: 'idle',
    stateEnteredAt: '2026-12-25T04:00:00.000Z',
    activeTripId: null,
    ...overrides,
  }
}

describe('shift validation', () => {
  it('accepts a valid shift start', () => {
    expect(validateShiftStart('2026-12-25T04:00:00.000Z', 12000)).toBeNull()
  })

  it('rejects a starting odometer below the previous shift closing reading', () => {
    expect(validateShiftStart('2026-12-26T04:00:00.000Z', 11999, 12000)).toBe(
      'start-odometer-before-previous-close',
    )
  })

  it('accepts a starting odometer equal to the previous closing reading', () => {
    expect(
      validateShiftStart('2026-12-26T04:00:00.000Z', 12000, 12000),
    ).toBeNull()
  })

  it('rejects a negative start odometer', () => {
    expect(validateShiftStart('2026-12-25T04:00:00.000Z', -1)).toBe(
      'invalid-start-odometer',
    )
  })

  it('rejects an end odometer below the start reading', () => {
    expect(
      validateShiftEnd(activeShift(), '2026-12-25T12:00:00.000Z', 11999),
    ).toBe('end-odometer-before-start')
  })

  it('rejects an end time before the shift start', () => {
    expect(
      validateShiftEnd(activeShift(), '2026-12-25T03:00:00.000Z', 12010),
    ).toBe('end-before-start')
  })

  it('does not allow a shift to end while a passenger trip is active', () => {
    expect(
      validateShiftEnd(
        activeShift({
          driverState: 'passenger-onboard',
          activeTripId: entityIdFrom('trip-1'),
        }),
        '2026-12-25T12:00:00.000Z',
        12100,
      ),
    ).toBe('trip-in-progress')
  })

  it('does not allow a shift to end while waiting at pickup', () => {
    expect(
      validateShiftEnd(
        activeShift({
          driverState: 'at-pickup',
        }),
        '2026-12-25T12:00:00.000Z',
        12100,
      ),
    ).toBe('pickup-in-progress')
  })

  it(
    'allows shift closure at pickup only with explicit cancellation confirmation',
    () => {
      const atPickup = activeShift({
        driverState: 'at-pickup',
        stateEnteredAt: '2026-12-25T08:05:00.000Z',
        pickupLegStartedAt: '2026-12-25T08:00:00.000Z',
      })
      expect(
        validateShiftEnd(atPickup, '2026-12-25T12:00:00.000Z', 12100),
      ).toBe('pickup-in-progress')
      expect(
        validateShiftEnd(
          atPickup,
          '2026-12-25T12:00:00.000Z',
          12100,
          true,
        ),
      ).toBeNull()
    },
  )

  it(
    'requires explicit confirmation to close an unfinished pickup when ending a shift',
    () => {
      const goingToPickup = activeShift({
        driverState: 'going-to-pickup',
        pickupLegStartedAt: '2026-12-25T08:00:00.000Z',
      })
      expect(
        validateShiftEnd(goingToPickup, '2026-12-25T12:00:00.000Z', 12100),
      ).toBe('pickup-in-progress')
      expect(
        validateShiftEnd(
          goingToPickup,
          '2026-12-25T12:00:00.000Z',
          12100,
          true,
        ),
      ).toBeNull()
    },
  )

  it('does not allow a shift to end while fare entry is pending', () => {
    expect(
      validateShiftEnd(
        activeShift({
          driverState: 'fare-pending',
          activeTripId: entityIdFrom('trip-1'),
        }),
        '2026-12-25T12:00:00.000Z',
        12100,
      ),
    ).toBe('fare-pending')
  })
})

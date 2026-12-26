import { describe, expect, it } from 'vitest'
import { entityIdFrom } from '../shared/EntityId'
import type { Shift } from '../shift/Shift'
import { validateTripEnd, validateTripStart, type Trip } from './Trip'

const shift: Shift = {
  id: entityIdFrom('shift-1'),
  startedAt: '2026-12-25T04:00:00.000Z',
  startOdometerKm: 12000,
  endedAt: null,
  endOdometerKm: null,
  status: 'active',
  driverState: 'at-pickup',
  stateEnteredAt: '2026-12-25T04:50:00.000Z',
  pickupLegStartedAt: '2026-12-25T04:00:00.000Z',
  activeTripId: null,
}

const trip: Trip = {
  id: entityIdFrom('trip-1'),
  shiftId: shift.id,
  pickupLegStartedAt: shift.pickupLegStartedAt ?? shift.stateEnteredAt,
  passengerStartedAt: '2026-12-25T05:00:00.000Z',
  endedAt: null,
  status: 'in-progress',
  fareAmount: null,
  tollAmount: null,
  parkingAmount: null,
  fareSubmittedAt: null,
}

describe('trip validation', () => {
  it('accepts a passenger trip starting after arrival at pickup', () => {
    expect(validateTripStart(shift, '2026-12-25T05:00:00.000Z')).toBeNull()
  })

  it('rejects starting a trip before arrival at pickup', () => {
    expect(validateTripStart(shift, '2026-12-25T04:40:00.000Z')).toBe(
      'event-before-state',
    )
  })

  it('rejects starting a trip while Idle', () => {
    expect(
      validateTripStart(
        { ...shift, driverState: 'idle' },
        '2026-12-25T05:00:00.000Z',
      ),
    ).toBe('not-at-pickup')
  })

  it('rejects starting a trip before the driver records arrival at pickup', () => {
    expect(
      validateTripStart(
        {
          ...shift,
          driverState: 'going-to-pickup',
          stateEnteredAt: '2026-12-25T04:00:00.000Z',
        },
        '2026-12-25T04:20:00.000Z',
      ),
    ).toBe('not-at-pickup')
  })

  it('accepts a valid trip end', () => {
    expect(validateTripEnd(trip, '2026-12-25T06:00:00.000Z')).toBeNull()
  })

  it('rejects a trip end before passenger boarding', () => {
    expect(validateTripEnd(trip, '2026-12-25T04:59:00.000Z')).toBe(
      'end-before-start',
    )
  })
})

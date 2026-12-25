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
  driverState: 'going-to-pickup',
  stateEnteredAt: '2026-12-25T04:00:00.000Z',
  activeTripId: null,
}

const trip: Trip = {
  id: entityIdFrom('trip-1'),
  shiftId: shift.id,
  pickupLegStartedAt: shift.stateEnteredAt,
  passengerStartedAt: '2026-12-25T05:00:00.000Z',
  endedAt: null,
  status: 'in-progress',
  fareAmount: null,
  tollAmount: null,
  parkingAmount: null,
  fareSubmittedAt: null,
}

describe('trip validation', () => {
  it('accepts a passenger trip starting after the pickup journey begins', () => {
    expect(validateTripStart(shift, '2026-12-25T05:00:00.000Z')).toBeNull()
  })

  it('rejects starting a trip before the current pickup leg', () => {
    expect(validateTripStart(shift, '2026-12-25T03:00:00.000Z')).toBe(
      'event-before-state',
    )
  })

  it('rejects starting a trip outside Going to Pickup', () => {
    expect(
      validateTripStart(
        { ...shift, driverState: 'passenger-onboard' },
        '2026-12-25T05:00:00.000Z',
      ),
    ).toBe('not-going-to-pickup')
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

import { describe, expect, it } from 'vitest'
import { entityIdFrom } from '../../domain/shared/EntityId'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import {
  clearFareDraft,
  fareDraftKey,
  readFareDraft,
  writeFareDraft,
} from './fareDraft'

const shiftId = entityIdFrom('shift-1')
const tripId = entityIdFrom('trip-1')

const shift: Shift = {
  id: shiftId,
  startedAt: '2026-12-27T04:00:00.000Z',
  startOdometerKm: 12000,
  endedAt: null,
  endOdometerKm: null,
  status: 'active',
  driverState: 'fare-pending',
  stateEnteredAt: '2026-12-27T05:00:00.000Z',
  pickupLegStartedAt: '2026-12-27T04:30:00.000Z',
  activeTripId: tripId,
}

const trip: Trip = {
  id: tripId,
  shiftId,
  pickupLegStartedAt: shift.pickupLegStartedAt ?? shift.stateEnteredAt,
  passengerStartedAt: '2026-12-27T04:40:00.000Z',
  endedAt: '2026-12-27T05:00:00.000Z',
  status: 'awaiting-fare',
  fareAmount: null,
  tollAmount: null,
  parkingAmount: null,
  fareSubmittedAt: null,
}

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  }
}

describe('fare draft persistence', () => {
  it('scopes a draft to the active fare-pending trip', () => {
    expect(fareDraftKey(shift, trip)).toBe(
      'sam-travels:fare-draft:shift-1:trip-1',
    )

    const inactiveShift: Shift = { ...shift, driverState: 'idle' }
    const anotherTrip: Trip = { ...trip, id: entityIdFrom('trip-2') }
    expect(fareDraftKey(inactiveShift, trip)).toBeNull()
    expect(fareDraftKey(shift, anotherTrip)).toBeNull()
  })

  it('round-trips fare fields and clears after a successful save', () => {
    const storage = memoryStorage()
    const key = fareDraftKey(shift, trip)!
    const draft = {
      fareAmount: '0',
      tollAmount: '25',
      parkingAmount: '10',
    }

    expect(writeFareDraft(storage, key, draft)).toBe(true)
    expect(readFareDraft(storage, key)).toEqual(draft)
    clearFareDraft(storage, key)
    expect(readFareDraft(storage, key)).toEqual({
      fareAmount: '',
      tollAmount: '',
      parkingAmount: '',
    })
  })

  it('does not invent values for malformed stored drafts', () => {
    const storage = memoryStorage()
    const key = fareDraftKey(shift, trip)!
    const malformedDraft = JSON.stringify({
      fareAmount: 0,
      tollAmount: '5',
    })
    storage.setItem(key, malformedDraft)

    expect(readFareDraft(storage, key)).toEqual({
      fareAmount: '',
      tollAmount: '5',
      parkingAmount: '',
    })
  })
})

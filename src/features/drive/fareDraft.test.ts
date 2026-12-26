import { describe, expect, it } from 'vitest'
import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'
import {
  clearFareDraft,
  fareDraftKey,
  readFareDraft,
  writeFareDraft,
} from './fareDraft'

const shift = {
  id: 'shift-1',
  status: 'active',
  driverState: 'fare-pending',
  activeTripId: 'trip-1',
} as unknown as Shift

const trip = { id: 'trip-1' } as unknown as Trip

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
    const inactiveShift = { ...shift, driverState: 'idle' } as Shift
    const anotherTrip = { id: 'another-trip' } as unknown as Trip
    expect(fareDraftKey(inactiveShift, trip)).toBeNull()
    expect(fareDraftKey(shift, anotherTrip)).toBeNull()
  })

  it('round-trips fare fields and clears after a successful save', () => {
    const storage = memoryStorage()
    const key = fareDraftKey(shift, trip)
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
    const key = fareDraftKey(shift, trip)
    storage.setItem(key!, JSON.stringify({ fareAmount: 0, tollAmount: '5' }))

    expect(readFareDraft(storage, key)).toEqual({
      fareAmount: '',
      tollAmount: '5',
      parkingAmount: '',
    })
  })
})

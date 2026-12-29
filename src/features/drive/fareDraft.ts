import type { Shift } from '../../domain/shift/Shift'
import type { Trip } from '../../domain/trip/Trip'

export interface FareDraft {
  fareAmount: string
  tollAmount: string
  parkingAmount: string
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function fareDraftKey(
  shift: Shift | null,
  trip: Trip | null,
): string | null {
  if (
    !shift ||
    shift.status !== 'active' ||
    shift.driverState !== 'fare-pending' ||
    !shift.activeTripId ||
    !trip ||
    trip.id !== shift.activeTripId
  ) {
    return null
  }
  return `sam-travels:fare-draft:${shift.id}:${trip.id}`
}

export function readFareDraft(
  storage: DraftStorage | null,
  key: string | null,
): FareDraft {
  const empty: FareDraft = {
    fareAmount: '',
    tollAmount: '',
    parkingAmount: '',
  }
  if (!storage || !key) return empty
  try {
    const value = storage.getItem(key)
    if (!value) return empty
    const parsed = JSON.parse(value) as Partial<FareDraft>
    return {
      fareAmount:
        typeof parsed.fareAmount === 'string' ? parsed.fareAmount : '',
      tollAmount:
        typeof parsed.tollAmount === 'string' ? parsed.tollAmount : '',
      parkingAmount:
        typeof parsed.parkingAmount === 'string' ? parsed.parkingAmount : '',
    }
  } catch {
    return empty
  }
}

export function writeFareDraft(
  storage: DraftStorage | null,
  key: string | null,
  draft: FareDraft,
): boolean {
  if (!storage || !key) return false
  try {
    if (!draft.fareAmount && !draft.tollAmount && !draft.parkingAmount) {
      storage.removeItem(key)
    } else {
      storage.setItem(key, JSON.stringify(draft))
    }
    return true
  } catch {
    return false
  }
}

export function clearFareDraft(
  storage: DraftStorage | null,
  key: string | null,
): void {
  if (!storage || !key) return
  try {
    storage.removeItem(key)
  } catch {
    // A committed fare remains authoritative.
  }
}

export function getFareDraftStorage(): DraftStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

import type { Shift } from '../../domain/shift/Shift'
import type { CancellationType } from '../../domain/trip/Cancellation'

export interface CancellationDraft {
  cancellationType: CancellationType | ''
  feeAmount: string
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function cancellationDraftKey(shift: Shift | null): string | null {
  if (
    !shift ||
    shift.status !== 'active' ||
    shift.driverState !== 'at-pickup'
  ) {
    return null
  }
  return `sam-travels:cancellation-draft:${shift.id}:${shift.pickupLegStartedAt ?? shift.stateEnteredAt}`
}

export function readCancellationDraft(
  storage: DraftStorage | null,
  key: string | null,
): CancellationDraft {
  const empty: CancellationDraft = { cancellationType: '', feeAmount: '' }
  if (!storage || !key) return empty
  try {
    const value = storage.getItem(key)
    if (!value) return empty
    const parsed = JSON.parse(value) as Partial<CancellationDraft>
    return {
      cancellationType:
        parsed.cancellationType === 'driver' ||
        parsed.cancellationType === 'passenger'
          ? parsed.cancellationType
          : '',
      feeAmount: typeof parsed.feeAmount === 'string' ? parsed.feeAmount : '',
    }
  } catch {
    return empty
  }
}

export function writeCancellationDraft(
  storage: DraftStorage | null,
  key: string | null,
  draft: CancellationDraft,
): boolean {
  if (!storage || !key) return false
  try {
    if (!draft.cancellationType && !draft.feeAmount) {
      storage.removeItem(key)
    } else {
      storage.setItem(key, JSON.stringify(draft))
    }
    return true
  } catch {
    return false
  }
}

export function clearCancellationDraft(
  storage: DraftStorage | null,
  key: string | null,
): void {
  if (!storage || !key) return
  try {
    storage.removeItem(key)
  } catch {
    // A committed cancellation remains authoritative.
  }
}

export function getCancellationDraftStorage(): DraftStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

import type { EntityId } from '../shared/EntityId'

export type ShiftStatus = 'active' | 'completed'

export interface Shift {
  readonly id: EntityId
  readonly startedAt: string
  readonly startOdometerKm: number
  readonly endedAt: string | null
  readonly endOdometerKm: number | null
  readonly status: ShiftStatus
}

export type ShiftValidationError =
  | 'invalid-start-time'
  | 'invalid-start-odometer'
  | 'invalid-end-time'
  | 'invalid-end-odometer'
  | 'end-before-start'
  | 'end-odometer-before-start'

export function validateShiftStart(
  startedAt: string,
  startOdometerKm: number,
): ShiftValidationError | null {
  if (!Number.isFinite(Date.parse(startedAt))) return 'invalid-start-time'
  if (!Number.isFinite(startOdometerKm) || startOdometerKm < 0) {
    return 'invalid-start-odometer'
  }
  return null
}

export function validateShiftEnd(
  shift: Shift,
  endedAt: string,
  endOdometerKm: number,
): ShiftValidationError | null {
  if (shift.status !== 'active') return 'invalid-end-time'
  if (!Number.isFinite(Date.parse(endedAt))) return 'invalid-end-time'
  if (Date.parse(endedAt) < Date.parse(shift.startedAt)) {
    return 'end-before-start'
  }
  if (!Number.isFinite(endOdometerKm) || endOdometerKm < 0) {
    return 'invalid-end-odometer'
  }
  if (endOdometerKm < shift.startOdometerKm) {
    return 'end-odometer-before-start'
  }
  return null
}

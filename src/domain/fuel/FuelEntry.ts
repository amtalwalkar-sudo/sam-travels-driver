import type { EntityId } from '../shared/EntityId'

export interface FuelEntry {
  id: EntityId
  shiftId: EntityId | null
  fuelType: 'cng'
  quantityKg: number
  pricePerKg: number
  totalAmount: number
  odometerKm: number
  partialTankFill: boolean
  eventAt: string
  recordedAt: string
}

export interface FuelSubmission {
  quantityKg: number
  pricePerKg: number
  odometerKm: number
  partialTankFill: boolean
}

export type FuelValidationError =
  | 'invalid-fuel-quantity'
  | 'invalid-fuel-price'
  | 'invalid-fuel-odometer'
  | 'fuel-odometer-before-previous-entry'
  | 'invalid-fuel-event-time'
  | 'invalid-fuel-recorded-time'
  | 'fuel-recorded-before-event'
  | 'fuel-event-before-active-shift'

export function calculateFuelTotal(
  quantityKg: number,
  pricePerKg: number,
): number {
  return Math.round((quantityKg * pricePerKg + Number.EPSILON) * 100) / 100
}

export function validateFuelSubmission(
  submission: FuelSubmission,
  eventAt: string,
  recordedAt: string,
  minimumOdometerKm?: number,
): FuelValidationError | null {
  if (!Number.isFinite(submission.quantityKg) || submission.quantityKg <= 0) {
    return 'invalid-fuel-quantity'
  }
  if (!Number.isFinite(submission.pricePerKg) || submission.pricePerKg <= 0) {
    return 'invalid-fuel-price'
  }
  if (!Number.isFinite(submission.odometerKm) || submission.odometerKm < 0) {
    return 'invalid-fuel-odometer'
  }
  if (
    minimumOdometerKm !== undefined &&
    submission.odometerKm < minimumOdometerKm
  ) {
    return 'fuel-odometer-before-previous-entry'
  }
  const eventTime = Date.parse(eventAt)
  if (!Number.isFinite(eventTime)) return 'invalid-fuel-event-time'
  const recordedTime = Date.parse(recordedAt)
  if (!Number.isFinite(recordedTime)) return 'invalid-fuel-recorded-time'
  if (recordedTime < eventTime) return 'fuel-recorded-before-event'
  return null
}

export interface FuelMileageInterval {
  startFuelEntryId: EntityId
  endFuelEntryId: EntityId
  distanceKm: number
  fuelKg: number
  kilometresPerKg: number
}

/**
 * Calculate full-to-full CNG mileage. Partial fills add to the fuel consumed
 * within an interval but never establish a mileage boundary themselves.
 */
export function calculateFullToFullMileageIntervals(
  entries: readonly FuelEntry[],
): FuelMileageInterval[] {
  const ordered = [...entries].sort(
    (left, right) => Date.parse(left.eventAt) - Date.parse(right.eventAt),
  )
  const intervals: FuelMileageInterval[] = []
  let previousFullFill: FuelEntry | null = null
  let fuelSincePreviousFull = 0

  for (const entry of ordered) {
    if (!previousFullFill) {
      if (!entry.partialTankFill) previousFullFill = entry
      continue
    }

    fuelSincePreviousFull += entry.quantityKg
    if (entry.partialTankFill) continue

    const distanceKm = entry.odometerKm - previousFullFill.odometerKm
    if (distanceKm >= 0 && fuelSincePreviousFull > 0) {
      intervals.push({
        startFuelEntryId: previousFullFill.id,
        endFuelEntryId: entry.id,
        distanceKm,
        fuelKg: fuelSincePreviousFull,
        kilometresPerKg: distanceKm / fuelSincePreviousFull,
      })
    }
    previousFullFill = entry
    fuelSincePreviousFull = 0
  }

  return intervals
}

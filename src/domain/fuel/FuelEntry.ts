import type { EntityId } from '../shared/EntityId'

export interface FuelLocationSnapshot {
  latitude: number
  longitude: number
  accuracyMeters: number | null
  capturedAt: string
}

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
  location: FuelLocationSnapshot | null
}

export interface FuelSubmission {
  amountPaid: number
  pricePerKg: number
  odometerKm: number
  partialTankFill: boolean
  location: FuelLocationSnapshot | null
}

export type FuelValidationError =
  | 'invalid-fuel-amount'
  | 'invalid-fuel-price'
  | 'invalid-fuel-odometer'
  | 'fuel-odometer-before-previous-entry'
  | 'invalid-fuel-event-time'
  | 'invalid-fuel-recorded-time'
  | 'fuel-recorded-before-event'
  | 'fuel-event-before-active-shift'
  | 'invalid-fuel-location'

export function calculateFuelQuantity(
  amountPaid: number,
  pricePerKg: number,
): number {
  return Math.round((amountPaid / pricePerKg + Number.EPSILON) * 1000) / 1000
}

export function validateFuelSubmission(
  submission: FuelSubmission,
  eventAt: string,
  recordedAt: string,
  minimumOdometerKm?: number,
): FuelValidationError | null {
  if (!Number.isFinite(submission.amountPaid) || submission.amountPaid <= 0) {
    return 'invalid-fuel-amount'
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
  if (
    submission.location &&
    (!Number.isFinite(submission.location.latitude) ||
      !Number.isFinite(submission.location.longitude) ||
      (submission.location.accuracyMeters !== null &&
        (!Number.isFinite(submission.location.accuracyMeters) ||
          submission.location.accuracyMeters < 0)) ||
      submission.location.latitude < -90 ||
      submission.location.latitude > 90 ||
      submission.location.longitude < -180 ||
      submission.location.longitude > 180 ||
      !Number.isFinite(Date.parse(submission.location.capturedAt)))
  ) {
    return 'invalid-fuel-location'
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

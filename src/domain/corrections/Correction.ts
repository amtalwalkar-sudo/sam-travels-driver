import type { EntityId } from '../shared/EntityId'
import type { FuelEntry } from '../fuel/FuelEntry'
import type { Shift } from '../shift/Shift'
import type { TimelineSource } from '../timeline/Timeline'
import type { Cancellation } from '../trip/Cancellation'
import type { Trip } from '../trip/Trip'

export type CorrectionTargetType = 'trip' | 'cancellation' | 'fuel'
export type CorrectionField =
  | 'fareAmount'
  | 'tollAmount'
  | 'parkingAmount'
  | 'feeAmount'
  | 'pricePerKg'
  | 'totalAmount'
  | 'odometerKm'

export interface OperationalCorrection {
  readonly id: EntityId
  readonly targetType: CorrectionTargetType
  readonly targetId: EntityId
  readonly field: CorrectionField
  readonly previousValue: number
  readonly correctedValue: number
  readonly reason: string
  readonly recordedAt: string
}

export type CorrectionValidationError =
  | 'correction-reason-required'
  | 'correction-reason-too-long'
  | 'correction-recorded-before-target'
  | 'invalid-correction-time'
  | 'invalid-correction-value'
  | 'correction-field-not-supported'
  | 'correction-target-not-found'
  | 'correction-stale-value'

const supportedFields: Record<
  CorrectionTargetType,
  readonly CorrectionField[]
> = {
  trip: ['fareAmount', 'tollAmount', 'parkingAmount'],
  cancellation: ['feeAmount'],
  fuel: ['pricePerKg', 'totalAmount', 'odometerKm'],
}

export function validateCorrection(
  correction: OperationalCorrection,
): CorrectionValidationError | null {
  if (!correction.reason.trim()) return 'correction-reason-required'
  if (correction.reason.length > 500) return 'correction-reason-too-long'
  if (!Number.isFinite(Date.parse(correction.recordedAt))) {
    return 'invalid-correction-time'
  }
  if (!supportedFields[correction.targetType]?.includes(correction.field)) {
    return 'correction-field-not-supported'
  }
  if (
    !Number.isFinite(correction.previousValue) ||
    correction.previousValue < 0 ||
    !Number.isFinite(correction.correctedValue) ||
    correction.correctedValue < 0 ||
    correction.correctedValue === correction.previousValue ||
    (correction.targetType === 'fuel' &&
      correction.field !== 'odometerKm' &&
      correction.correctedValue <= 0)
  ) {
    return 'invalid-correction-value'
  }
  return null
}

/**
 * Apply append-only corrections in recorded order. A stale previousValue or
 * missing target is treated as an integrity error, never silently ignored.
 */
export function applyCorrections(
  source: TimelineSource,
  corrections: readonly OperationalCorrection[],
): TimelineSource {
  const shifts: Shift[] = [...source.shifts]
  const trips: Trip[] = [...source.trips]
  const cancellations: Cancellation[] = [...source.cancellations]
  const fuelEntries: FuelEntry[] = [...source.fuelEntries]

  const ordered = [...corrections].sort(
    (left, right) =>
      Date.parse(left.recordedAt) - Date.parse(right.recordedAt) ||
      left.id.localeCompare(right.id),
  )

  const lastRecordedAtByField = new Map<string, string>()
  for (const correction of ordered) {
    const correctionKey = `${correction.targetType}:${correction.targetId}:${correction.field}`
    const previousCorrectionAt = lastRecordedAtByField.get(correctionKey)
    if (
      previousCorrectionAt &&
      Date.parse(correction.recordedAt) <= Date.parse(previousCorrectionAt)
    ) {
      throw new Error('invalid-correction-time')
    }
    lastRecordedAtByField.set(correctionKey, correction.recordedAt)
    const invalid = validateCorrection(correction)
    if (invalid) throw new Error(invalid)

    if (correction.targetType === 'trip') {
      const index = trips.findIndex((item) => item.id === correction.targetId)
      if (index < 0) throw new Error('correction-target-not-found')
      const target = trips[index]!
      if (
        !target.fareSubmittedAt ||
        Date.parse(correction.recordedAt) < Date.parse(target.fareSubmittedAt)
      ) {
        throw new Error('correction-recorded-before-target')
      }
      const current = target[correction.field as keyof Trip]
      if (typeof current !== 'number' || current !== correction.previousValue) {
        throw new Error('correction-stale-value')
      }
      trips[index] = {
        ...target,
        [correction.field]: correction.correctedValue,
      } as Trip
    } else if (correction.targetType === 'cancellation') {
      const index = cancellations.findIndex(
        (item) => item.id === correction.targetId,
      )
      if (index < 0) throw new Error('correction-target-not-found')
      const target = cancellations[index]!
      if (Date.parse(correction.recordedAt) < Date.parse(target.recordedAt)) {
        throw new Error('correction-recorded-before-target')
      }
      if (target.feeAmount !== correction.previousValue) {
        throw new Error('correction-stale-value')
      }
      cancellations[index] = {
        ...target,
        feeAmount: correction.correctedValue,
      } as Cancellation
    } else {
      const index = fuelEntries.findIndex(
        (item) => item.id === correction.targetId,
      )
      if (index < 0) throw new Error('correction-target-not-found')
      const target = fuelEntries[index]!
      if (Date.parse(correction.recordedAt) < Date.parse(target.recordedAt)) {
        throw new Error('correction-recorded-before-target')
      }
      const current = target[correction.field as keyof FuelEntry]
      if (typeof current !== 'number' || current !== correction.previousValue) {
        throw new Error('correction-stale-value')
      }
      const updated: FuelEntry = {
        ...target,
        [correction.field]: correction.correctedValue,
      } as FuelEntry
      if (
        correction.field === 'pricePerKg' ||
        correction.field === 'totalAmount'
      ) {
        updated.quantityKg =
          Math.round(
            (updated.totalAmount / updated.pricePerKg + Number.EPSILON) * 1000,
          ) / 1000
      }
      fuelEntries[index] = updated
    }
  }

  const orderedFuel = [...fuelEntries].sort(
    (left, right) =>
      Date.parse(left.eventAt) - Date.parse(right.eventAt) ||
      Date.parse(left.recordedAt) - Date.parse(right.recordedAt) ||
      left.id.localeCompare(right.id),
  )
  for (let index = 1; index < orderedFuel.length; index += 1) {
    if (orderedFuel[index]!.odometerKm < orderedFuel[index - 1]!.odometerKm) {
      throw new Error('invalid-correction-value')
    }
  }

  return { shifts, trips, cancellations, fuelEntries }
}

export function correctionAuditEntries(
  corrections: readonly OperationalCorrection[],
): Array<{
  id: string
  type: 'correction'
  eventAt: string
  recordedAt: string
  shiftId: string | null
  title: string
  detail: string
  amount: number | null
}> {
  return corrections.map((correction) => ({
    id: `correction:${correction.id}`,
    type: 'correction' as const,
    eventAt: correction.recordedAt,
    recordedAt: correction.recordedAt,
    shiftId: null,
    title: 'Record corrected',
    detail: [
      `${correction.targetType} ${correction.targetId}: ${correction.field}`,
      `changed from ${correction.previousValue} to`,
      `${correction.correctedValue}.`,
      `Reason: ${correction.reason}`,
    ].join(' '),
    amount: null,
  }))
}

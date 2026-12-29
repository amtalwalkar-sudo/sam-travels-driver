import type { FuelSubmission } from '../../domain/fuel/FuelEntry'
import type { EntityId } from '../../domain/shared/EntityId'
import type { OperationId } from '../../application/shared/OperationId'
import type { FuelOperationIdentity } from '../../application/driver-operations/DriverOperationsEngine'

export type PendingFuelWriteLoadResult =
  | { status: 'none' }
  | { status: 'pending'; attempt: PendingFuelWrite }
  | { status: 'invalid' }

export interface PendingFuelWrite {
  readonly submission: FuelSubmission
  readonly eventAt: string
  readonly recordedAt: string
  readonly identity: FuelOperationIdentity
}

const STORAGE_KEY = 'sam-travels-driver:pending-fuel-write:v1'

type FuelWriteStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPendingFuelWrite(value: unknown): value is PendingFuelWrite {
  if (
    !isRecord(value) ||
    !isRecord(value.submission) ||
    !isRecord(value.identity)
  ) {
    return false
  }
  const submission = value.submission
  const identity = value.identity
  const location = submission.location
  const validLocation =
    location === null ||
    (isRecord(location) &&
      typeof location.latitude === 'number' &&
      Number.isFinite(location.latitude) &&
      location.latitude >= -90 &&
      location.latitude <= 90 &&
      typeof location.longitude === 'number' &&
      Number.isFinite(location.longitude) &&
      location.longitude >= -180 &&
      location.longitude <= 180 &&
      (location.accuracyMeters === null ||
        (typeof location.accuracyMeters === 'number' &&
          Number.isFinite(location.accuracyMeters) &&
          location.accuracyMeters >= 0)) &&
      typeof location.capturedAt === 'string' &&
      Number.isFinite(Date.parse(location.capturedAt)))

  return (
    typeof submission.amountPaid === 'number' &&
    Number.isFinite(submission.amountPaid) &&
    typeof submission.pricePerKg === 'number' &&
    Number.isFinite(submission.pricePerKg) &&
    typeof submission.odometerKm === 'number' &&
    Number.isFinite(submission.odometerKm) &&
    typeof submission.partialTankFill === 'boolean' &&
    validLocation &&
    typeof value.eventAt === 'string' &&
    Number.isFinite(Date.parse(value.eventAt)) &&
    typeof value.recordedAt === 'string' &&
    Number.isFinite(Date.parse(value.recordedAt)) &&
    typeof identity.entryId === 'string' &&
    identity.entryId.length > 0 &&
    typeof identity.operationId === 'string' &&
    identity.operationId.length > 0
  )
}

export function loadPendingFuelWrite(
  storage: FuelWriteStorage,
): PendingFuelWriteLoadResult {
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return { status: 'none' }
    const parsed: unknown = JSON.parse(raw)
    if (!isPendingFuelWrite(parsed)) return { status: 'invalid' }
    return {
      status: 'pending',
      attempt: {
        ...parsed,
        identity: {
          entryId: parsed.identity.entryId as EntityId,
          operationId: parsed.identity.operationId as OperationId,
        },
      },
    }
  } catch {
    return { status: 'invalid' }
  }
}

export function savePendingFuelWrite(
  attempt: PendingFuelWrite,
  storage: FuelWriteStorage,
): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(attempt))
}

export function clearPendingFuelWrite(storage: FuelWriteStorage): void {
  storage.removeItem(STORAGE_KEY)
}

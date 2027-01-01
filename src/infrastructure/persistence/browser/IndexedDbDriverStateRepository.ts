import type { DriverStateRepository } from '../../../application/ports'
import type { LocationEnrichmentRepository } from '../../../application/ports/LocationEnrichmentRepository'
import type { PersistenceFailure } from '../../../application/ports'
import type { WriteReceipt } from '../../../application/ports/WriteReceipt'
import type { OperationId } from '../../../application/shared/OperationId'
import type { EntityId } from '../../../domain/shared/EntityId'
import type { Shift } from '../../../domain/shift/Shift'
import type { Trip } from '../../../domain/trip/Trip'
import type { Cancellation } from '../../../domain/trip/Cancellation'
import type { FuelEntry } from '../../../domain/fuel/FuelEntry'
import type { OperationalCorrection } from '../../../domain/corrections/Correction'
import type {
  GeoLocationAddress,
  GeoLocationSnapshot,
} from '../../../domain/shared/GeoLocation'
import { applyCorrections } from '../../../domain/corrections/Correction'
import type {
  BackupDataset,
  BackupRestoreAdapter,
} from '../../../application/backup'
import { captureBrowserRecoveryState } from '../shared/BrowserRecoveryState'
import { canonicalJson } from '../shared/CanonicalJson'

interface StoredOperation {
  operationId: string
  payload?: string
  payloadSha256?: string
  committedAt: string
}

function canonicalRecords(id: string, records: unknown[]): string {
  const normalized = records.map((record) => {
    if (
      (id === 'recoverable-drafts' || id === 'pending-commands') &&
      record &&
      typeof record === 'object' &&
      typeof (record as { value?: unknown }).value === 'string'
    ) {
      return {
        ...(record as Record<string, unknown>),
        value: JSON.parse((record as { value: string }).value) as unknown,
      }
    }
    return record
  })
  return canonicalJson(
    normalized.sort((a, b) => canonicalJson(a).localeCompare(canonicalJson(b))),
  )
}

function verifyReplacement(
  expected: Record<string, BackupDataset>,
  actual: Record<string, BackupDataset>,
): void {
  const ids = Object.keys(expected).sort()
  if (ids.length !== 8 || Object.keys(actual).length !== ids.length) {
    throw new Error('Restore verification failed: dataset inventory differs.')
  }
  for (const id of ids) {
    const before = expected[id]
    const after = actual[id]
    if (
      !before ||
      !after ||
      before.schemaVersion !== after.schemaVersion ||
      canonicalRecords(id, before.records) !==
        canonicalRecords(id, after.records)
    ) {
      throw new Error(`Restore verification failed for dataset: ${id}`)
    }
  }
}

async function digestPayload(payload: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(payload),
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

// Preserve the existing Production database name and live records.
const DATABASE_NAME =
  import.meta.env.VITE_APP_ENV === 'test'
    ? 'sam-travels-driver-test'
    : 'sam-travels-driver'
const DATABASE_VERSION = 7

/**
 * Browser-local source of truth. No network access is used by this repository.
 */
export class IndexedDbDriverStateRepository
  implements
    DriverStateRepository,
    LocationEnrichmentRepository,
    BackupRestoreAdapter
{
  readonly platform = 'pwa' as const
  private databasePromise: Promise<IDBDatabase> | null = null

  /** Opens and recovers the database before application startup, then releases it. */
  async initialize(): Promise<void> {
    const database = await this.openDatabase()
    database.close()
    this.databasePromise = null
  }

  async capture(
    databaseOverride?: IDBDatabase,
  ): Promise<Record<string, BackupDataset>> {
    const database = databaseOverride ?? (await this.openDatabase())
    const storeNames = [
      'shifts',
      'trips',
      'cancellations',
      'fuelEntries',
      'corrections',
      'operations',
    ] as const
    const transaction = database.transaction([...storeNames], 'readonly')
    const completion = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () =>
        reject(
          transaction.error ??
            new Error('Backup snapshot transaction aborted.'),
        )
      transaction.onerror = () =>
        reject(
          transaction.error ?? new Error('Backup snapshot transaction failed.'),
        )
    })
    const browserRecovery = captureBrowserRecoveryState()
    const [shifts, trips, cancellations, fuelEntries, corrections, operations] =
      await Promise.all([
        requestResult<unknown[]>(transaction.objectStore('shifts').getAll()),
        requestResult<unknown[]>(transaction.objectStore('trips').getAll()),
        requestResult<unknown[]>(
          transaction.objectStore('cancellations').getAll(),
        ),
        requestResult<unknown[]>(
          transaction.objectStore('fuelEntries').getAll(),
        ),
        requestResult<unknown[]>(
          transaction.objectStore('corrections').getAll(),
        ),
        requestResult<unknown[]>(
          transaction.objectStore('operations').getAll(),
        ),
      ])
    await completion
    const operationReceipts = await Promise.all(
      operations.map(async (value) => {
        const operation = value as StoredOperation
        if (
          typeof operation.operationId !== 'string' ||
          (typeof operation.payload !== 'string' &&
            typeof operation.payloadSha256 !== 'string') ||
          typeof operation.committedAt !== 'string'
        ) {
          throw new Error('An idempotency receipt has an invalid shape.')
        }
        return {
          operationId: operation.operationId,
          payloadSha256:
            operation.payloadSha256 ??
            (await digestPayload(operation.payload!)),
          committedAt: operation.committedAt,
        }
      }),
    )
    if (
      browserRecovery.fingerprint !== captureBrowserRecoveryState().fingerprint
    ) {
      throw new Error(
        'Browser drafts or pending work changed during backup snapshot.',
      )
    }

    return {
      shifts: { schemaVersion: 1, records: shifts },
      trips: { schemaVersion: 1, records: trips },
      cancellations: { schemaVersion: 1, records: cancellations },
      'fuel-entries': { schemaVersion: 1, records: fuelEntries },
      corrections: { schemaVersion: 1, records: corrections },
      operations: { schemaVersion: 1, records: operationReceipts },
      'recoverable-drafts': {
        schemaVersion: 1,
        records: browserRecovery.drafts,
      },
      'pending-commands': {
        schemaVersion: 1,
        records: browserRecovery.pendingCommands,
      },
    }
  }

  async replace(datasets: Record<string, BackupDataset>): Promise<void> {
    const database = await this.openDatabase()
    const journalStore = database
      .transaction('restoreJournal', 'readonly')
      .objectStore('restoreJournal')
    const existing = await requestResult<unknown>(journalStore.get('active'))
    if (existing) {
      throw new Error(
        'Recover the previous restore before starting another restore.',
      )
    }

    const safety = await this.capture()
    const journal = database.transaction('restoreJournal', 'readwrite')
    journal.objectStore('restoreJournal').put({
      id: 'active',
      state: 'applying',
      safety,
      incoming: structuredClone(datasets),
      updatedAt: new Date().toISOString(),
    })
    await waitForTransaction(journal, 'Could not persist restore journal.')

    try {
      await this.applyReplacement(datasets, database)
      verifyReplacement(datasets, await this.capture())
      const committed = database.transaction('restoreJournal', 'readwrite')
      committed.objectStore('restoreJournal').put({
        id: 'active',
        state: 'committed',
        safety,
        incoming: structuredClone(datasets),
        updatedAt: new Date().toISOString(),
      })
      await waitForTransaction(committed, 'Could not commit restore journal.')
    } catch (error) {
      try {
        await this.applyReplacement(safety, database)
        const cleanup = database.transaction('restoreJournal', 'readwrite')
        cleanup.objectStore('restoreJournal').delete('active')
        await waitForTransaction(
          cleanup,
          'Could not clear rolled-back restore journal.',
        )
      } catch (rollbackError) {
        const failed = database.transaction('restoreJournal', 'readwrite')
        failed.objectStore('restoreJournal').put({
          id: 'active',
          state: 'recovery-failed',
          safety,
          incoming: structuredClone(datasets),
          updatedAt: new Date().toISOString(),
        })
        await waitForTransaction(
          failed,
          'Could not persist failed recovery state.',
        ).catch(() => undefined)
        const failure = new Error(
          'Restore failed; durable safety recovery also failed.',
        )
        ;(failure as Error & { cause?: unknown }).cause = {
          restoreError: error,
          rollbackError,
        }
        throw failure
      }
      throw error
    }

    // The committed marker is authoritative. If cleanup is interrupted, startup
    // keeps committed data and then deletes the marker.
    const cleanup = database.transaction('restoreJournal', 'readwrite')
    cleanup.objectStore('restoreJournal').delete('active')
    await waitForTransaction(
      cleanup,
      'Could not clear committed restore journal.',
    ).catch(() => undefined)
  }

  private async applyReplacement(
    datasets: Record<string, BackupDataset>,
    database: IDBDatabase,
  ): Promise<void> {
    const storeNames = [
      'shifts',
      'trips',
      'cancellations',
      'fuelEntries',
      'corrections',
      'operations',
    ] as const
    const storage = globalThis.localStorage
    if (!storage) {
      throw new Error('Browser recovery storage is unavailable.')
    }

    const previous = captureBrowserRecoveryState()
    const nextRecovery = new Map<string, string>()
    const addRecoveryRecords = (
      records: unknown[],
      allowed: (key: string) => boolean,
    ) => {
      for (const record of records) {
        if (
          !record ||
          typeof record !== 'object' ||
          typeof (record as { key?: unknown }).key !== 'string' ||
          typeof (record as { value?: unknown }).value !== 'string'
        ) {
          throw new Error('Backup recovery record has an invalid shape.')
        }
        const { key, value } = record as { key: string; value: string }
        if (!allowed(key) || nextRecovery.has(key)) {
          throw new Error(
            'Backup recovery record key is unsupported or duplicated.',
          )
        }
        try {
          JSON.parse(value)
        } catch {
          throw new Error('Backup recovery record contains invalid JSON.')
        }
        nextRecovery.set(key, value)
      }
    }
    addRecoveryRecords(
      datasets['recoverable-drafts']?.records ?? [],
      (key) =>
        key.startsWith('sam-travels:fare-draft:') ||
        key.startsWith('sam-travels:cancellation-draft:'),
    )
    addRecoveryRecords(
      datasets['pending-commands']?.records ?? [],
      (key) => key === 'sam-travels-driver:pending-fuel-write:v1',
    )

    const previousEntries = [...previous.drafts, ...previous.pendingCommands]
    const transaction = database.transaction([...storeNames], 'readwrite')
    const completion = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () =>
        reject(transaction.error ?? new Error('Restore transaction aborted.'))
      transaction.onerror = () =>
        reject(transaction.error ?? new Error('Restore transaction failed.'))
    })

    try {
      const recordsByStore = [
        datasets.shifts!.records,
        datasets.trips!.records,
        datasets.cancellations!.records,
        datasets['fuel-entries']!.records,
        datasets.corrections!.records,
        datasets.operations!.records.map((record) => {
          const value = record as {
            operationId?: unknown
            payloadSha256?: unknown
            committedAt?: unknown
          }
          if (
            typeof value.operationId !== 'string' ||
            typeof value.payloadSha256 !== 'string' ||
            !/^[a-f0-9]{64}$/.test(value.payloadSha256) ||
            typeof value.committedAt !== 'string'
          ) {
            throw new Error('Backup idempotency receipt has an invalid shape.')
          }
          return {
            operationId: value.operationId,
            payloadSha256: value.payloadSha256,
            committedAt: value.committedAt,
          } satisfies StoredOperation
        }),
      ]
      storeNames.forEach((name, index) => {
        const store = transaction.objectStore(name)
        store.clear()
        recordsByStore[index]!.forEach((record) => store.put(record))
      })

      previousEntries.forEach(({ key }) => storage.removeItem(key))
      nextRecovery.forEach((value, key) => storage.setItem(key, value))
      await completion
    } catch (error) {
      try {
        const current = captureBrowserRecoveryState()
        ;[...current.drafts, ...current.pendingCommands].forEach(({ key }) =>
          storage.removeItem(key),
        )
        previousEntries.forEach(({ key, value }) => storage.setItem(key, value))
      } catch {
        // Preserve the original error; the caller reports rollback failure.
      }
      try {
        transaction.abort()
      } catch {
        // The transaction may already have aborted or completed.
      }
      throw error
    }
  }

  async getActiveShift(): Promise<Shift | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('shifts', 'readonly')
      .objectStore('shifts')
      .index('status')
      .get('active')
    const shift = await requestResult<Shift | undefined>(request)
    return shift ? normalizeShift(shift) : null
  }

  async getLatestCompletedShift(): Promise<Shift | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('shifts', 'readonly')
      .objectStore('shifts')
      .index('status')
      .getAll('completed')
    const shifts = (await requestResult<Shift[]>(request)).map(normalizeShift)
    shifts.sort(
      (left, right) =>
        Date.parse(right.endedAt ?? '') - Date.parse(left.endedAt ?? ''),
    )
    return shifts[0] ?? null
  }

  async getShiftById(id: EntityId): Promise<Shift | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('shifts', 'readonly')
      .objectStore('shifts')
      .get(id)
    const shift = await requestResult<Shift | undefined>(request)
    return shift ? normalizeShift(shift) : null
  }

  async getTripById(id: EntityId): Promise<Trip | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('trips', 'readonly')
      .objectStore('trips')
      .get(id)
    return requestResult<Trip | undefined>(request).then((trip) =>
      trip ? normalizeTrip(trip) : null,
    )
  }

  async getCancellationById(id: EntityId): Promise<Cancellation | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('cancellations', 'readonly')
      .objectStore('cancellations')
      .get(id)
    return requestResult<Cancellation | undefined>(request).then((value) =>
      value
        ? {
            ...value,
            pickupArrivedAt: value.pickupArrivedAt ?? null,
            location: value.location ?? null,
          }
        : null,
    )
  }

  async getAllShifts(): Promise<Shift[]> {
    const database = await this.openDatabase()
    const request = database
      .transaction('shifts', 'readonly')
      .objectStore('shifts')
      .getAll()
    return (await requestResult<Shift[]>(request)).map(normalizeShift)
  }

  async getAllTrips(): Promise<Trip[]> {
    const database = await this.openDatabase()
    const request = database
      .transaction('trips', 'readonly')
      .objectStore('trips')
      .getAll()
    return (await requestResult<Trip[]>(request)).map(normalizeTrip)
  }

  async getAllCancellations(): Promise<Cancellation[]> {
    const database = await this.openDatabase()
    const request = database
      .transaction('cancellations', 'readonly')
      .objectStore('cancellations')
      .getAll()
    return (await requestResult<Cancellation[]>(request)).map((value) => ({
      ...value,
      pickupArrivedAt: value.pickupArrivedAt ?? null,
      location: value.location ?? null,
    }))
  }

  async getAllFuelEntries(): Promise<FuelEntry[]> {
    const database = await this.openDatabase()
    const request = database
      .transaction('fuelEntries', 'readonly')
      .objectStore('fuelEntries')
      .getAll()
    const entries = await requestResult<FuelEntry[]>(request)
    return entries.map((entry) => ({
      ...entry,
      location: entry.location ?? null,
    }))
  }

  async getAllCorrections(): Promise<OperationalCorrection[]> {
    const database = await this.openDatabase()
    const request = database
      .transaction('corrections', 'readonly')
      .objectStore('corrections')
      .getAll()
    return requestResult<OperationalCorrection[]>(request)
  }

  async getLatestFuelEntry(): Promise<FuelEntry | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('fuelEntries', 'readonly')
      .objectStore('fuelEntries')
      .index('eventAt')
      .openCursor(null, 'prev')
    return new Promise((resolve, reject) => {
      request.onsuccess = () => {
        const cursor = request.result
        resolve(
          cursor
            ? {
                ...(cursor.value as FuelEntry),
                location: (cursor.value as FuelEntry).location ?? null,
              }
            : null,
        )
      }
      request.onerror = () => {
        reject(
          request.error ?? new Error('Could not read the latest fuel entry.'),
        )
      }
    })
  }

  async saveCorrection(
    correction: OperationalCorrection,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const payload = JSON.stringify(correction)
    const legacyPayloadSha256 = await digestPayload(payload)
    const payloadSha256 = await digestPayload(canonicalJson(correction))
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['corrections', 'operations', 'trips', 'cancellations', 'fuelEntries'],
      'readwrite',
    )
    const corrections = transaction.objectStore('corrections')
    const operations = transaction.objectStore('operations')
    const trips = transaction.objectStore('trips')
    const cancellations = transaction.objectStore('cancellations')
    const fuelEntries = transaction.objectStore('fuelEntries')

    const committedAt = new Date().toISOString()
    let receipt: WriteReceipt | null = null
    let failure: Error | null = null

    const operationRequest = operations.get(operationId)
    operationRequest.onsuccess = () => {
      const prior = operationRequest.result as StoredOperation | undefined
      if (prior) {
        if (
          prior.payloadSha256
            ? prior.payloadSha256 !== payloadSha256 &&
              prior.payloadSha256 !== legacyPayloadSha256
            : prior.payload !== payload
        ) {
          failure = new Error(
            'Operation ID was already used for a different command.',
          )
          transaction.abort()
          return
        }
        receipt = {
          operationId,
          committedAt: prior.committedAt,
          outcome: 'already-committed',
        }
        return
      }

      const existingRequest = corrections.get(correction.id)
      existingRequest.onsuccess = () => {
        if (existingRequest.result) {
          failure = new Error('Correction ID already exists.')
          transaction.abort()
          return
        }

        const tripRequest = trips.getAll()
        const cancellationRequest = cancellations.getAll()
        const fuelRequest = fuelEntries.getAll()
        const correctionRequest = corrections.getAll()
        let completed = 0
        let tripValues: Trip[] = []
        let cancellationValues: Cancellation[] = []
        let fuelValues: FuelEntry[] = []
        let correctionValues: OperationalCorrection[] = []

        const validateAndSave = () => {
          completed += 1
          if (completed !== 4) return
          try {
            const latestForField = correctionValues
              .filter(
                (item) =>
                  item.targetType === correction.targetType &&
                  item.targetId === correction.targetId &&
                  item.field === correction.field,
              )
              .sort(
                (left, right) =>
                  Date.parse(right.recordedAt) - Date.parse(left.recordedAt),
              )[0]
            if (
              latestForField &&
              Date.parse(correction.recordedAt) <=
                Date.parse(latestForField.recordedAt)
            ) {
              throw new Error('invalid-correction-time')
            }
            applyCorrections(
              {
                shifts: [],
                trips: tripValues.map(normalizeTrip),
                cancellations: cancellationValues.map((value) => ({
                  ...value,
                  pickupArrivedAt: value.pickupArrivedAt ?? null,
                })),
                fuelEntries: fuelValues.map((entry) => ({
                  ...entry,
                  location: entry.location ?? null,
                })),
              },
              [...correctionValues, correction],
            )
          } catch (error) {
            failure =
              error instanceof Error
                ? error
                : new Error('Correction validation failed.')
            transaction.abort()
            return
          }

          corrections.add(correction)
          operations.add({
            operationId,
            payloadSha256,
            committedAt,
          } satisfies StoredOperation)
          receipt = { operationId, committedAt, outcome: 'committed' }
        }

        tripRequest.onsuccess = () => {
          tripValues = tripRequest.result as Trip[]
          validateAndSave()
        }
        cancellationRequest.onsuccess = () => {
          cancellationValues = cancellationRequest.result as Cancellation[]
          validateAndSave()
        }
        fuelRequest.onsuccess = () => {
          fuelValues = fuelRequest.result as FuelEntry[]
          validateAndSave()
        }
        correctionRequest.onsuccess = () => {
          correctionValues = correctionRequest.result as OperationalCorrection[]
          validateAndSave()
        }
        for (const request of [
          tripRequest,
          cancellationRequest,
          fuelRequest,
          correctionRequest,
        ]) {
          request.onerror = () => {
            failure =
              request.error ?? new Error('Could not validate the correction.')
            transaction.abort()
          }
        }
      }
    }

    return transactionReceipt(
      transaction,
      () => receipt,
      () => failure,
    )
  }

  async saveFuelEntry(
    entry: FuelEntry,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const payload = JSON.stringify(entry)
    const legacyPayloadSha256 = await digestPayload(payload)
    const payloadSha256 = await digestPayload(canonicalJson(entry))
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['fuelEntries', 'operations', 'shifts'],
      'readwrite',
    )
    const fuelEntries = transaction.objectStore('fuelEntries')
    const operations = transaction.objectStore('operations')
    const shifts = transaction.objectStore('shifts')

    const committedAt = new Date().toISOString()
    let receipt: WriteReceipt | null = null
    let failure: Error | null = null

    const operationRequest = operations.get(operationId)
    operationRequest.onsuccess = () => {
      const prior = operationRequest.result as StoredOperation | undefined
      if (prior) {
        if (
          prior.payloadSha256
            ? prior.payloadSha256 !== payloadSha256 &&
              prior.payloadSha256 !== legacyPayloadSha256
            : prior.payload !== payload
        ) {
          failure = new Error(
            'Operation ID was already used for a different command.',
          )
          transaction.abort()
          return
        }
        receipt = {
          operationId,
          committedAt: prior.committedAt,
          outcome: 'already-committed',
        }
        return
      }

      const latestRequest = fuelEntries.index('eventAt').getAll()
      latestRequest.onsuccess = () => {
        const latest = (latestRequest.result as FuelEntry[]).sort(
          (left, right) => Date.parse(right.eventAt) - Date.parse(left.eventAt),
        )[0]
        const save = (minimumOdometerKm: number) => {
          if (
            !Number.isFinite(entry.odometerKm) ||
            entry.odometerKm < minimumOdometerKm ||
            !Number.isFinite(entry.quantityKg) ||
            entry.quantityKg <= 0 ||
            !Number.isFinite(entry.pricePerKg) ||
            entry.pricePerKg <= 0 ||
            !Number.isFinite(entry.totalAmount) ||
            entry.totalAmount < 0 ||
            entry.fuelType !== 'cng' ||
            typeof entry.partialTankFill !== 'boolean' ||
            !Number.isFinite(Date.parse(entry.eventAt)) ||
            !Number.isFinite(Date.parse(entry.recordedAt)) ||
            Date.parse(entry.recordedAt) < Date.parse(entry.eventAt)
          ) {
            failure = new Error(
              'Fuel entry is invalid or its odometer is older than the previous reading.',
            )
            transaction.abort()
            return
          }
          const existingRequest = fuelEntries.get(entry.id)
          existingRequest.onsuccess = () => {
            if (existingRequest.result) {
              failure = new Error('Fuel entry ID already exists.')
              transaction.abort()
              return
            }
            fuelEntries.add(entry)
            operations.add({
              operationId,
              payloadSha256,
              committedAt,
            } satisfies StoredOperation)
            receipt = { operationId, committedAt, outcome: 'committed' }
          }
        }

        const minimumFromFuel = latest?.odometerKm ?? 0
        if (entry.shiftId === null) {
          save(minimumFromFuel)
          return
        }
        const shiftRequest = shifts.get(entry.shiftId)
        shiftRequest.onsuccess = () => {
          const shift = shiftRequest.result as Shift | undefined
          if (!shift || shift.status !== 'active') {
            failure = new Error(
              'The associated active shift could not be found.',
            )
            transaction.abort()
            return
          }
          if (Date.parse(entry.eventAt) < Date.parse(shift.startedAt)) {
            failure = new Error(
              'Fuel event cannot precede the associated shift.',
            )
            transaction.abort()
            return
          }
          save(Math.max(minimumFromFuel, shift.startOdometerKm))
        }
      }
    }

    return transactionReceipt(
      transaction,
      () => receipt,
      () => failure,
    )
  }

  async saveCancellationTransition(
    shift: Shift,
    cancellation: Cancellation,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const payload = JSON.stringify({ shift, cancellation })
    const legacyPayloadSha256 = await digestPayload(payload)
    const payloadSha256 = await digestPayload(
      canonicalJson({ shift, cancellation }),
    )
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['shifts', 'cancellations', 'operations'],
      'readwrite',
    )
    const shifts = transaction.objectStore('shifts')
    const cancellations = transaction.objectStore('cancellations')
    const operations = transaction.objectStore('operations')

    const committedAt = new Date().toISOString()
    let receipt: WriteReceipt | null = null
    let failure: Error | null = null
    const operationRequest = operations.get(operationId)
    operationRequest.onsuccess = () => {
      const prior = operationRequest.result as StoredOperation | undefined
      if (prior) {
        if (
          prior.payloadSha256
            ? prior.payloadSha256 !== payloadSha256 &&
              prior.payloadSha256 !== legacyPayloadSha256
            : prior.payload !== payload
        ) {
          failure = new Error(
            'Operation ID was already used for a different command.',
          )
          transaction.abort()
          return
        }
        receipt = {
          operationId,
          committedAt: prior.committedAt,
          outcome: 'already-committed',
        }
        return
      }
      const shiftRequest = shifts.get(shift.id)
      shiftRequest.onsuccess = () => {
        const stored = shiftRequest.result as Shift | undefined
        const current = stored ? normalizeShift(stored) : null
        const validPickupArrival = current
          ? current.driverState === 'at-pickup'
            ? cancellation.pickupArrivedAt === current.stateEnteredAt &&
              Date.parse(cancellation.eventAt) >=
                Date.parse(current.stateEnteredAt)
            : current.driverState === 'going-to-pickup' &&
              cancellation.pickupArrivedAt === null &&
              Date.parse(cancellation.eventAt) >=
                Date.parse(current.pickupLegStartedAt ?? current.stateEnteredAt)
          : false
        if (
          !current ||
          current.status !== 'active' ||
          !['going-to-pickup', 'at-pickup'].includes(current.driverState) ||
          current.activeTripId !== null ||
          shift.status !== 'active' ||
          shift.driverState !== 'idle' ||
          shift.activeTripId !== null ||
          shift.pickupLegStartedAt !== cancellation.recordedAt ||
          cancellation.shiftId !== shift.id ||
          cancellation.pickupLegStartedAt !== current.pickupLegStartedAt ||
          !validPickupArrival ||
          shift.stateEnteredAt !== cancellation.recordedAt ||
          !Number.isFinite(Date.parse(cancellation.eventAt)) ||
          !Number.isFinite(Date.parse(cancellation.recordedAt)) ||
          Date.parse(cancellation.recordedAt) <
            Date.parse(cancellation.eventAt) ||
          !Number.isFinite(cancellation.feeAmount) ||
          cancellation.feeAmount < 0 ||
          !['driver', 'passenger'].includes(cancellation.cancellationType)
        ) {
          failure = new Error(
            'The cancellation cannot be saved from the current driver state.',
          )
          transaction.abort()
          return
        }
        const existing = cancellations.get(cancellation.id)
        existing.onsuccess = () => {
          if (existing.result) {
            failure = new Error('Cancellation ID already exists.')
            transaction.abort()
            return
          }
          shifts.put(shift)
          cancellations.add(cancellation)
          operations.add({
            operationId,
            payloadSha256,
            committedAt,
          } satisfies StoredOperation)
          receipt = { operationId, committedAt, outcome: 'committed' }
        }
      }
    }
    return transactionReceipt(
      transaction,
      () => receipt,
      () => failure,
    )
  }

  async saveShift(
    shift: Shift,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const payload = JSON.stringify(shift)
    const legacyPayloadSha256 = await digestPayload(payload)
    const payloadSha256 = await digestPayload(
      canonicalJson(canonicalShiftPayload(shift)),
    )
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['shifts', 'operations'],
      'readwrite',
    )
    const shifts = transaction.objectStore('shifts')
    const operations = transaction.objectStore('operations')

    const committedAt = new Date().toISOString()
    let receipt: WriteReceipt | null = null
    let failure: Error | null = null

    const operationRequest = operations.get(operationId)
    operationRequest.onsuccess = () => {
      const prior = operationRequest.result as StoredOperation | undefined
      if (prior) {
        if (
          prior.payloadSha256
            ? prior.payloadSha256 !== payloadSha256 &&
              prior.payloadSha256 !== legacyPayloadSha256
            : prior.payload !== payload
        ) {
          failure = new Error(
            'Operation ID was already used for a different command.',
          )
          transaction.abort()
          return
        }
        receipt = {
          operationId,
          committedAt: prior.committedAt,
          outcome: 'already-committed',
        }
        return
      }

      const existingRequest = shifts.get(shift.id)
      existingRequest.onsuccess = () => {
        const existing = existingRequest.result as Shift | undefined
        if (shift.status === 'active' && existing) {
          const current = normalizeShift(existing)
          const isPickupLegTransition =
            current.status === 'active' &&
            current.driverState === 'idle' &&
            current.activeTripId === null &&
            shift.driverState === 'going-to-pickup' &&
            shift.activeTripId === null &&
            shift.id === current.id &&
            shift.startedAt === current.startedAt &&
            shift.startOdometerKm === current.startOdometerKm &&
            shift.pickupLegStartedAt === shift.stateEnteredAt &&
            Date.parse(shift.stateEnteredAt) >=
              Date.parse(current.stateEnteredAt)
          const isLegacyArrivalTransition =
            current.status === 'active' &&
            current.driverState === 'going-to-pickup' &&
            current.activeTripId === null &&
            shift.driverState === 'at-pickup' &&
            shift.activeTripId === null &&
            shift.id === current.id &&
            shift.startedAt === current.startedAt &&
            shift.startOdometerKm === current.startOdometerKm &&
            shift.pickupLegStartedAt === current.pickupLegStartedAt &&
            Date.parse(shift.stateEnteredAt) >=
              Date.parse(current.stateEnteredAt)
          if (!isPickupLegTransition && !isLegacyArrivalTransition) {
            failure = new Error(
              'Only a valid pickup workflow transition may update an active shift.',
            )
            transaction.abort()
            return
          }
        }
        if (shift.status === 'completed') {
          const current = existing ? normalizeShift(existing) : null
          if (
            !current ||
            current.status !== 'active' ||
            current.driverState !== 'idle' ||
            current.activeTripId !== null ||
            shift.id !== current.id ||
            shift.startedAt !== current.startedAt ||
            shift.startOdometerKm !== current.startOdometerKm ||
            shift.driverState !== 'idle' ||
            shift.activeTripId !== null
          ) {
            failure = new Error(
              'Only the active shift in Idle can be completed.',
            )
            transaction.abort()
            return
          }
        }

        const activeRequest = shifts.index('status').get('active')
        activeRequest.onsuccess = () => {
          const active = activeRequest.result as Shift | undefined
          if (shift.status === 'active' && active && active.id !== shift.id) {
            failure = new Error('A shift is already active.')
            transaction.abort()
            return
          }
          if (shift.status === 'completed' && active?.id !== shift.id) {
            failure = new Error('The shift is no longer active.')
            transaction.abort()
            return
          }

          shifts.put(shift)
          operations.add({
            operationId,
            payloadSha256,
            committedAt,
          } satisfies StoredOperation)
          receipt = { operationId, committedAt, outcome: 'committed' }
        }
      }
    }

    return transactionReceipt(
      transaction,
      () => receipt,
      () => failure,
    )
  }

  async saveTripTransition(
    shift: Shift,
    trip: Trip,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const payload = JSON.stringify({ shift, trip })
    const legacyPayloadSha256 = await digestPayload(payload)
    const payloadSha256 = await digestPayload(canonicalJson({ shift, trip }))
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['shifts', 'trips', 'operations'],
      'readwrite',
    )
    const shifts = transaction.objectStore('shifts')
    const trips = transaction.objectStore('trips')
    const operations = transaction.objectStore('operations')

    const committedAt = new Date().toISOString()
    let receipt: WriteReceipt | null = null
    let failure: Error | null = null

    const operationRequest = operations.get(operationId)
    operationRequest.onsuccess = () => {
      const prior = operationRequest.result as StoredOperation | undefined
      if (prior) {
        if (
          prior.payloadSha256
            ? prior.payloadSha256 !== payloadSha256 &&
              prior.payloadSha256 !== legacyPayloadSha256
            : prior.payload !== payload
        ) {
          failure = new Error(
            'Operation ID was already used for a different command.',
          )
          transaction.abort()
          return
        }
        receipt = {
          operationId,
          committedAt: prior.committedAt,
          outcome: 'already-committed',
        }
        return
      }

      const shiftRequest = shifts.get(shift.id)
      shiftRequest.onsuccess = () => {
        const storedShift = shiftRequest.result as Shift | undefined
        if (!storedShift || storedShift.status !== 'active') {
          failure = new Error('The active shift could not be found.')
          transaction.abort()
          return
        }
        const currentShift = normalizeShift(storedShift)
        if (shift.status !== 'active' || trip.shiftId !== shift.id) {
          failure = new Error('Trip transitions require the same active shift.')
          transaction.abort()
          return
        }

        const tripRequest = trips.get(trip.id)
        tripRequest.onsuccess = () => {
          const storedTrip = tripRequest.result as Trip | undefined
          if (trip.status === 'in-progress') {
            const validPickupArrival =
              currentShift.driverState === 'at-pickup'
                ? trip.pickupArrivedAt === currentShift.stateEnteredAt
                : currentShift.driverState === 'going-to-pickup' &&
                  trip.pickupArrivedAt === null
            if (
              !['going-to-pickup', 'at-pickup'].includes(
                currentShift.driverState,
              ) ||
              currentShift.activeTripId !== null ||
              currentShift.pickupLegStartedAt !== trip.pickupLegStartedAt ||
              !validPickupArrival ||
              (trip.pickupArrivedAt != null &&
                Date.parse(trip.pickupArrivedAt) >
                  Date.parse(trip.passengerStartedAt)) ||
              shift.driverState !== 'passenger-onboard' ||
              shift.activeTripId !== trip.id ||
              storedTrip
            ) {
              failure = new Error(
                'The trip cannot start from the current state.',
              )
              transaction.abort()
              return
            }
          } else if (trip.status === 'awaiting-fare') {
            if (
              currentShift.driverState !== 'passenger-onboard' ||
              currentShift.activeTripId !== trip.id ||
              shift.driverState !== 'fare-pending' ||
              shift.activeTripId !== trip.id ||
              storedTrip?.status !== 'in-progress'
            ) {
              failure = new Error('The trip cannot end from the current state.')
              transaction.abort()
              return
            }
          } else if (trip.status === 'completed') {
            if (
              currentShift.driverState !== 'fare-pending' ||
              currentShift.activeTripId !== trip.id ||
              shift.driverState !== 'idle' ||
              shift.activeTripId !== null ||
              storedTrip?.status !== 'awaiting-fare' ||
              trip.fareAmount === null ||
              trip.fareAmount === undefined ||
              !Number.isFinite(trip.fareAmount) ||
              trip.fareAmount < 0 ||
              trip.tollAmount === null ||
              trip.tollAmount === undefined ||
              !Number.isFinite(trip.tollAmount) ||
              trip.tollAmount < 0 ||
              trip.parkingAmount === null ||
              trip.parkingAmount === undefined ||
              !Number.isFinite(trip.parkingAmount) ||
              trip.parkingAmount < 0 ||
              !trip.fareSubmittedAt ||
              shift.stateEnteredAt !== trip.fareSubmittedAt ||
              !trip.endedAt ||
              Date.parse(trip.fareSubmittedAt) < Date.parse(trip.endedAt)
            ) {
              failure = new Error(
                'The fare cannot be submitted from the current state.',
              )
              transaction.abort()
              return
            }
          } else {
            failure = new Error('Unsupported trip transition.')
            transaction.abort()
            return
          }

          shifts.put(shift)
          trips.put(trip)
          operations.add({
            operationId,
            payloadSha256,
            committedAt,
          } satisfies StoredOperation)
          receipt = { operationId, committedAt, outcome: 'committed' }
        }
      }
    }

    return transactionReceipt(
      transaction,
      () => receipt,
      () => failure,
    )
  }

  async getPendingLocationSnapshots(
    limit: number,
    excludeSnapshotIds: readonly string[] = [],
  ): Promise<GeoLocationSnapshot[]> {
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['shifts', 'trips', 'cancellations', 'fuelEntries'],
      'readonly',
    )
    const [shifts, trips, cancellations, fuelEntries] = await Promise.all([
      requestResult(transaction.objectStore('shifts').getAll()),
      requestResult(transaction.objectStore('trips').getAll()),
      requestResult(transaction.objectStore('cancellations').getAll()),
      requestResult(transaction.objectStore('fuelEntries').getAll()),
    ])
    const excluded = new Set(excludeSnapshotIds)
    const snapshots: GeoLocationSnapshot[] = []
    const maximum = Math.max(1, Math.min(100, Math.floor(limit)))
    const add = (location: GeoLocationSnapshot | null | undefined) => {
      if (
        snapshots.length >= maximum ||
        !location?.id ||
        location.addressStatus !== 'pending' ||
        excluded.has(location.id)
      ) {
        return
      }
      excluded.add(location.id)
      snapshots.push(location)
    }

    for (const shift of shifts as Shift[]) {
      add(shift.startLocation)
      add(shift.endLocation)
      add(shift.pickupLocation)
      add(shift.pickupArrivalLocation)
    }
    for (const trip of trips as Trip[]) {
      add(trip.locationSnapshots?.pickup)
      add(trip.locationSnapshots?.pickupArrived)
      add(trip.locationSnapshots?.rideStarted)
      add(trip.locationSnapshots?.rideEnded)
    }
    for (const cancellation of cancellations as Cancellation[]) {
      add(cancellation.location)
      add(cancellation.pickupLocation)
      add(cancellation.pickupArrivalLocation)
    }
    for (const fuel of fuelEntries as FuelEntry[]) add(fuel.location)
    return snapshots
  }

  async updateLocationSnapshotAddress(
    snapshotId: string,
    address: GeoLocationAddress,
  ): Promise<boolean> {
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['shifts', 'trips', 'cancellations', 'fuelEntries'],
      'readwrite',
    )
    const shiftsStore = transaction.objectStore('shifts')
    const tripsStore = transaction.objectStore('trips')
    const cancellationsStore = transaction.objectStore('cancellations')
    const fuelStore = transaction.objectStore('fuelEntries')
    let updated = false
    let failure: Error | null = null

    const updateSnapshot = (
      location: GeoLocationSnapshot | null | undefined,
    ): boolean => {
      if (
        !location ||
        location.id !== snapshotId ||
        location.addressStatus !== 'pending'
      ) {
        return false
      }
      location.address = address
      location.addressStatus = 'resolved'
      return true
    }

    transaction.oncomplete = () => resolveResult(updated)
    transaction.onabort = () =>
      rejectResult(
        failure ?? transaction.error ?? new Error('Address update failed.'),
      )
    transaction.onerror = () =>
      rejectResult(transaction.error ?? new Error('Address update failed.'))

    let resolveResult!: (value: boolean) => void
    let rejectResult!: (reason: Error) => void
    const completion = new Promise<boolean>((resolve, reject) => {
      resolveResult = resolve
      rejectResult = reject
    })

    const requests = [
      shiftsStore.getAll(),
      tripsStore.getAll(),
      cancellationsStore.getAll(),
      fuelStore.getAll(),
    ]
    let remaining = requests.length
    const results: unknown[][] = new Array(requests.length)

    requests.forEach((request, index) => {
      request.onsuccess = () => {
        results[index] = request.result as unknown[]
        remaining -= 1
        if (remaining !== 0) return

        for (const value of results[0] as Shift[]) {
          let changed = false
          changed = updateSnapshot(value.startLocation) || changed
          changed = updateSnapshot(value.endLocation) || changed
          changed = updateSnapshot(value.pickupLocation) || changed
          changed = updateSnapshot(value.pickupArrivalLocation) || changed
          if (changed) {
            shiftsStore.put(value)
            updated = true
          }
        }
        for (const value of results[1] as Trip[]) {
          const locations = value.locationSnapshots
          if (!locations) continue
          let changed = false
          changed = updateSnapshot(locations.pickup) || changed
          changed = updateSnapshot(locations.pickupArrived) || changed
          changed = updateSnapshot(locations.rideStarted) || changed
          changed = updateSnapshot(locations.rideEnded) || changed
          if (changed) {
            tripsStore.put(value)
            updated = true
          }
        }
        for (const value of results[2] as Cancellation[]) {
          let changed = false
          changed = updateSnapshot(value.location) || changed
          changed = updateSnapshot(value.pickupLocation) || changed
          changed = updateSnapshot(value.pickupArrivalLocation) || changed
          if (changed) {
            cancellationsStore.put(value)
            updated = true
          }
        }
        for (const value of results[3] as FuelEntry[]) {
          if (updateSnapshot(value.location)) {
            fuelStore.put(value)
            updated = true
          }
        }
      }
      request.onerror = () => {
        failure = request.error ?? new Error('Could not read GPS snapshots.')
        try {
          transaction.abort()
        } catch {
          rejectResult(failure)
        }
      }
    })

    return completion
  }

  async updateLocationSnapshotStatus(
    snapshotId: string,
    status: 'not-found' | 'invalid',
  ): Promise<boolean> {
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['shifts', 'trips', 'cancellations', 'fuelEntries'],
      'readwrite',
    )
    const stores = [
      transaction.objectStore('shifts'),
      transaction.objectStore('trips'),
      transaction.objectStore('cancellations'),
      transaction.objectStore('fuelEntries'),
    ]
    let updated = false
    let failure: Error | null = null
    const completion = new Promise<boolean>((resolve, reject) => {
      transaction.oncomplete = () => resolve(updated)
      transaction.onabort = () =>
        reject(
          failure ??
            transaction.error ??
            new Error('GPS status update failed.'),
        )
      transaction.onerror = () =>
        reject(
          transaction.error ?? new Error('GPS status update failed.'),
        )
    })

    const requests = stores.map((store) => store.getAll())
    const results: unknown[][] = new Array(requests.length)
    let remaining = requests.length
    const setStatus = (location: GeoLocationSnapshot | null | undefined) => {
      if (
        !location ||
        location.id !== snapshotId ||
        location.addressStatus !== 'pending'
      ) {
        return false
      }
      location.addressStatus = status
      return true
    }

    requests.forEach((request, index) => {
      request.onsuccess = () => {
        results[index] = request.result as unknown[]
        remaining -= 1
        if (remaining !== 0) return

        for (const value of results[0] as Shift[]) {
          let changed = false
          changed = setStatus(value.startLocation) || changed
          changed = setStatus(value.endLocation) || changed
          changed = setStatus(value.pickupLocation) || changed
          changed = setStatus(value.pickupArrivalLocation) || changed
          if (changed) {
            stores[0]?.put(value)
            updated = true
          }
        }
        for (const value of results[1] as Trip[]) {
          const locations = value.locationSnapshots
          if (!locations) continue
          let changed = false
          changed = setStatus(locations.pickup) || changed
          changed = setStatus(locations.pickupArrived) || changed
          changed = setStatus(locations.rideStarted) || changed
          changed = setStatus(locations.rideEnded) || changed
          if (changed) {
            stores[1]?.put(value)
            updated = true
          }
        }
        for (const value of results[2] as Cancellation[]) {
          let changed = false
          changed = setStatus(value.location) || changed
          changed = setStatus(value.pickupLocation) || changed
          changed = setStatus(value.pickupArrivalLocation) || changed
          if (changed) {
            stores[2]?.put(value)
            updated = true
          }
        }
        for (const value of results[3] as FuelEntry[]) {
          if (setStatus(value.location)) {
            stores[3]?.put(value)
            updated = true
          }
        }
      }
      request.onerror = () => {
        failure = request.error ?? new Error('Could not read GPS snapshots.')
        try {
          transaction.abort()
        } catch {
          // The transaction has already completed or aborted.
        }
      }
    })

    return completion
  }

  private async recoverPendingRestore(database: IDBDatabase): Promise<void> {
    const read = database.transaction('restoreJournal', 'readonly')
    const journal = await requestResult<
      | {
          id: string
          state: string
          safety: Record<string, BackupDataset>
          incoming: Record<string, BackupDataset>
        }
      | undefined
    >(read.objectStore('restoreJournal').get('active'))
    if (!journal) return

    if (journal.state === 'committed') {
      if (!journal.incoming) {
        throw new Error(
          'Committed restore journal is missing its incoming package.',
        )
      }
      verifyReplacement(journal.incoming, await this.capture(database))
      const cleanup = database.transaction('restoreJournal', 'readwrite')
      cleanup.objectStore('restoreJournal').delete('active')
      await waitForTransaction(
        cleanup,
        'Could not finish committed restore cleanup.',
      )
      return
    }

    if (journal.state !== 'applying' || !journal.safety) {
      throw new Error(
        'Previous restore recovery failed. Driver data remains locked.',
      )
    }

    // Reapplying the same safety package is idempotent. Keep the journal until
    // every dataset and browser recovery record has been restored.
    await this.applyReplacement(journal.safety, database)
    verifyReplacement(journal.safety, await this.capture(database))
    const cleanup = database.transaction('restoreJournal', 'readwrite')
    cleanup.objectStore('restoreJournal').delete('active')
    await waitForTransaction(
      cleanup,
      'Could not clear recovered restore journal.',
    )
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise

    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        const failure: PersistenceFailure = {
          code: 'unavailable',
          message: 'Browser local storage is unavailable in this environment.',
          retryable: false,
        }
        reject(failure)
        return
      }

      let settled = false
      const fail = (error: unknown) => {
        if (settled) return
        settled = true
        reject(error)
      }
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains('shifts')) {
          const shifts = database.createObjectStore('shifts', { keyPath: 'id' })
          shifts.createIndex('status', 'status', { unique: false })
        }
        if (!database.objectStoreNames.contains('operations')) {
          database.createObjectStore('operations', { keyPath: 'operationId' })
        }
        if (!database.objectStoreNames.contains('trips')) {
          database.createObjectStore('trips', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('cancellations')) {
          database.createObjectStore('cancellations', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('corrections')) {
          database.createObjectStore('corrections', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('fuelEntries')) {
          const fuelEntries = database.createObjectStore('fuelEntries', {
            keyPath: 'id',
          })
          fuelEntries.createIndex('eventAt', 'eventAt', { unique: false })
          fuelEntries.createIndex('shiftId', 'shiftId', { unique: false })
        }
        if (!database.objectStoreNames.contains('restoreJournal')) {
          database.createObjectStore('restoreJournal', { keyPath: 'id' })
        }
      }
      request.onsuccess = () => {
        const database = request.result
        if (settled) {
          database.close()
          return
        }
        this.recoverPendingRestore(database).then(
          () => {
            if (settled) {
              database.close()
              return
            }
            settled = true
            resolve(database)
          },
          (error: unknown) => {
            database.close()
            fail(error)
          },
        )
      }
      request.onerror = () =>
        fail(request.error ?? new Error('Could not open local database.'))
      request.onblocked = () =>
        fail(
          new Error('Database upgrade is blocked by another open app window.'),
        )
    })

    const opening = attempt.catch((error: unknown) => {
      if (this.databasePromise === opening) this.databasePromise = null
      throw error
    })
    this.databasePromise = opening
    return opening
  }
}

function normalizeShift(shift: Shift): Shift {
  const stored = shift as Shift & {
    driverState?: Shift['driverState']
    stateEnteredAt?: string
    pickupLegStartedAt?: string
    pickupLocation?: Shift['pickupLocation']
    activeTripId?: Shift['activeTripId']
  }
  return {
    ...stored,
    driverState: stored.driverState ?? 'going-to-pickup',
    stateEnteredAt: stored.stateEnteredAt ?? stored.startedAt,
    pickupLegStartedAt:
      stored.pickupLegStartedAt ?? stored.stateEnteredAt ?? stored.startedAt,
    pickupLocation: stored.pickupLocation ?? null,
    activeTripId: stored.activeTripId ?? null,
  }
}

function canonicalShiftPayload(shift: Shift): Record<string, unknown> {
  const normalized = normalizeShift(shift)
  return {
    id: normalized.id,
    startedAt: normalized.startedAt,
    startOdometerKm: normalized.startOdometerKm,
    endedAt: normalized.endedAt ?? null,
    endOdometerKm: normalized.endOdometerKm ?? null,
    status: normalized.status,
    driverState: normalized.driverState,
    stateEnteredAt: normalized.stateEnteredAt,
    pickupLegStartedAt: normalized.pickupLegStartedAt,
    pickupLocation: normalized.pickupLocation ?? null,
    pickupArrivalLocation: normalized.pickupArrivalLocation ?? null,
    startLocation: normalized.startLocation ?? null,
    endLocation: normalized.endLocation ?? null,
    activeTripId: normalized.activeTripId ?? null,
  }
}

function transactionReceipt(
  transaction: IDBTransaction,
  getReceipt: () => WriteReceipt | null,
  getFailure: () => Error | null,
): Promise<WriteReceipt> {
  return new Promise<WriteReceipt>((resolve, reject) => {
    transaction.oncomplete = () => {
      const receipt = getReceipt()
      if (receipt) {
        resolve(receipt)
      } else {
        reject(new Error('The local transaction completed without a receipt.'))
      }
    }
    transaction.onabort = () => {
      reject(
        getFailure() ??
          transaction.error ??
          new Error('Local transaction failed.'),
      )
    }
    transaction.onerror = () => {
      reject(transaction.error ?? new Error('Local transaction failed.'))
    }
  })
}

function waitForTransaction(
  transaction: IDBTransaction,
  message: string,
): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error(message))
    transaction.onerror = () => reject(transaction.error ?? new Error(message))
  })
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      reject(request.error ?? new Error('Local database request failed.'))
    }
  })
}

function normalizeTrip(trip: Trip): Trip {
  const stored = trip as Trip & {
    fareAmount?: number | null
    tollAmount?: number | null
    parkingAmount?: number | null
    fareSubmittedAt?: string | null
    locationSnapshots?: Trip['locationSnapshots']
  }
  return {
    ...stored,
    fareAmount: stored.fareAmount ?? null,
    tollAmount: stored.tollAmount ?? null,
    parkingAmount: stored.parkingAmount ?? null,
    fareSubmittedAt: stored.fareSubmittedAt ?? null,
    pickupArrivedAt: stored.pickupArrivedAt ?? null,
    locationSnapshots: stored.locationSnapshots ?? {
      pickup: null,
      rideStarted: null,
      rideEnded: null,
    },
  }
}

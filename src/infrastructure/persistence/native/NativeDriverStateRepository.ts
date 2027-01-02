import { registerPlugin } from '@capacitor/core'
import type {
  BackupDataset,
  BackupRestoreAdapter,
} from '../../../application/backup'
import { captureBrowserRecoveryState } from '../shared/BrowserRecoveryState'
import { canonicalJson } from '../shared/CanonicalJson'
import type { DriverStateRepository } from '../../../application/ports/DriverStateRepository'
import type { LocationEnrichmentRepository } from '../../../application/ports/LocationEnrichmentRepository'
import type {
  GeoLocationAddress,
  GeoLocationSnapshot,
} from '../../../domain/shared/GeoLocation'
import type { WriteReceipt } from '../../../application/ports/WriteReceipt'
import type { OperationId } from '../../../application/shared/OperationId'
import type { EntityId } from '../../../domain/shared/EntityId'
import type { Shift } from '../../../domain/shift/Shift'
import type { Trip } from '../../../domain/trip/Trip'
import type { Cancellation } from '../../../domain/trip/Cancellation'
import type { FuelEntry } from '../../../domain/fuel/FuelEntry'
import type { OperationalCorrection } from '../../../domain/corrections/Correction'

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

interface DriverStatePlugin {
  exportBackupSnapshot(): Promise<{
    datasets: Record<string, BackupDataset>
  }>
  restoreBackupSnapshot(options: {
    datasets: Record<string, BackupDataset>
    safetyDatasets: Record<string, BackupDataset>
  }): Promise<{ restored: boolean }>
  getBackupRestoreState(): Promise<{
    state: string | null
    safetyDatasets?: Record<string, BackupDataset>
    incomingDatasets?: Record<string, BackupDataset>
  }>
  commitBackupRestore(): Promise<{ committed: boolean }>
  rollbackBackupRestore(): Promise<{ rolledBack: boolean }>
  clearBackupRestoreJournal(): Promise<{ cleared: boolean }>
  getPendingLocationSnapshots(options: {
    limit: number
    excludeSnapshotIds: string[]
  }): Promise<{ snapshots: GeoLocationSnapshot[] }>
  updateLocationSnapshotAddress(options: {
    snapshotId: string
    address: GeoLocationAddress
  }): Promise<{ updated: boolean }>
  updateLocationSnapshotStatus(options: {
    snapshotId: string
    status: 'not-found' | 'invalid'
  }): Promise<{ updated: boolean }>
  getActiveShift(): Promise<{ shift: Shift | null }>
  getLatestCompletedShift(): Promise<{ shift: Shift | null }>
  getShiftById(options: { id: string }): Promise<{ shift: Shift | null }>
  getTripById(options: { id: string }): Promise<{ trip: Trip | null }>
  getCancellationById(options: {
    id: string
  }): Promise<{ cancellation: Cancellation | null }>
  getAllShifts(): Promise<{ shifts: Shift[] }>
  getAllTrips(): Promise<{ trips: Trip[] }>
  getAllCancellations(): Promise<{ cancellations: Cancellation[] }>
  getAllFuelEntries(): Promise<{ entries: FuelEntry[] }>
  getAllCorrections(): Promise<{ corrections: OperationalCorrection[] }>
  getLatestFuelEntry(): Promise<{ entry: FuelEntry | null }>
  shareDiagnostics(): Promise<void>
  saveCorrection(options: {
    correction: OperationalCorrection
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveFuelEntry(options: {
    entry: FuelEntry
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveShift(options: {
    shift: Shift
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveCancellationTransition(options: {
    shift: Shift
    cancellation: Cancellation
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
  saveTripTransition(options: {
    shift: Shift
    trip: Trip
    operationId: string
  }): Promise<{ receipt: WriteReceipt }>
}

const driverState = registerPlugin<DriverStatePlugin>('DriverState')

/** Thin TypeScript adapter. Native failures are surfaced; there is no browser fallback. */
export class NativeDriverStateRepository
  implements
    DriverStateRepository,
    LocationEnrichmentRepository,
    BackupRestoreAdapter
{
  readonly platform = 'android' as const

  async capture(): Promise<Record<string, BackupDataset>> {
    const browserBefore = captureBrowserRecoveryState()
    const native = await driverState.exportBackupSnapshot()
    const browserAfter = captureBrowserRecoveryState()
    if (browserBefore.fingerprint !== browserAfter.fingerprint) {
      throw new Error(
        'Browser drafts or pending work changed during backup snapshot.',
      )
    }
    const datasets = native.datasets
    const nativeDrafts = datasets['recoverable-drafts']
    if (!nativeDrafts) {
      throw new Error('Native overlay draft snapshot is missing.')
    }
    const draftsByKey = new Map<string, string>()
    for (const record of [...nativeDrafts.records, ...browserBefore.drafts]) {
      if (
        !record ||
        typeof record !== 'object' ||
        typeof (record as { key?: unknown }).key !== 'string' ||
        typeof (record as { value?: unknown }).value !== 'string'
      ) {
        throw new Error('A recoverable draft record has an invalid shape.')
      }
      const draft = record as { key: string; value: string }
      const previous = draftsByKey.get(draft.key)
      if (previous !== undefined && previous !== draft.value) {
        throw new Error(
          'Conflicting native and browser drafts prevent a consistent backup.',
        )
      }
      draftsByKey.set(draft.key, draft.value)
    }
    datasets['recoverable-drafts'] = {
      schemaVersion: 1,
      records: [...draftsByKey.entries()]
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, value]) => ({ key, value })),
    }
    datasets['pending-commands'] = {
      schemaVersion: 1,
      records: browserBefore.pendingCommands,
    }
    return datasets
  }
  async replace(datasets: Record<string, BackupDataset>): Promise<void> {
    const storage = globalThis.localStorage
    if (!storage) {
      throw new Error('Browser recovery storage is unavailable.')
    }
    const recoveryRecords = [
      ...(datasets['recoverable-drafts']?.records ?? []),
      ...(datasets['pending-commands']?.records ?? []),
    ] as Array<{ key: string; value: string }>
    const previous = captureBrowserRecoveryState()
    const safetyDatasets = await this.capture()
    const next = new Map<string, string>()
    recoveryRecords.forEach(({ key, value }) => {
      if (
        typeof key !== 'string' ||
        typeof value !== 'string' ||
        next.has(key)
      ) {
        throw new Error(
          'Backup browser recovery record is invalid or duplicated.',
        )
      }
      const allowed =
        key.startsWith('sam-travels:fare-draft:') ||
        key.startsWith('sam-travels:cancellation-draft:') ||
        key === 'sam-travels-driver:pending-fuel-write:v1'
      if (!allowed) throw new Error('Unsupported browser recovery key.')
      JSON.parse(value)
      next.set(key, value)
    })

    // Validate every side-store record before writing either recovery journal
    // or touching native persistence. Invalid input must leave no stale journal.
    // This WebView journal bridges localStorage-owned drafts and commands
    // with the native SQLite/AtomicFile journal across process death.
    const browserJournalKey = 'sam-travels-driver:restore-recovery:v1'
    storage.setItem(
      browserJournalKey,
      JSON.stringify({ previous, safetyDatasets }),
    )

    try {
      await driverState.restoreBackupSnapshot({ datasets, safetyDatasets })
      ;[...previous.drafts, ...previous.pendingCommands].forEach(({ key }) =>
        storage.removeItem(key),
      )
      next.forEach((value, key) => storage.setItem(key, value))
      verifyReplacement(datasets, await this.capture())
      await driverState.commitBackupRestore()
      storage.removeItem(browserJournalKey)
      await driverState.clearBackupRestoreJournal()
    } catch (error) {
      try {
        await driverState.rollbackBackupRestore()
      } catch {
        // A durable native journal remains for startup recovery.
      }
      try {
        const current = captureBrowserRecoveryState()
        ;[...current.drafts, ...current.pendingCommands].forEach(({ key }) =>
          storage.removeItem(key),
        )
        ;[...previous.drafts, ...previous.pendingCommands].forEach(
          ({ key, value }) => storage.setItem(key, value),
        )
        verifyReplacement(safetyDatasets, await this.capture())
        storage.removeItem(browserJournalKey)
        await driverState.clearBackupRestoreJournal()
      } catch {
        // Preserve the durable journal; startup recovery must fail closed.
      }
      throw error
    }
  }

  async getPendingLocationSnapshots(
    limit: number,
    excludeSnapshotIds: readonly string[] = [],
  ): Promise<GeoLocationSnapshot[]> {
    const result = await driverState.getPendingLocationSnapshots({
      limit,
      excludeSnapshotIds: [...excludeSnapshotIds],
    })
    return result.snapshots
  }

  async updateLocationSnapshotAddress(
    snapshotId: string,
    address: GeoLocationAddress,
  ): Promise<boolean> {
    const result = await driverState.updateLocationSnapshotAddress({
      snapshotId,
      address,
    })
    return result.updated
  }

  async updateLocationSnapshotStatus(
    snapshotId: string,
    status: 'not-found' | 'invalid',
  ): Promise<boolean> {
    const result = await driverState.updateLocationSnapshotStatus({
      snapshotId,
      status,
    })
    return result.updated
  }

  async getActiveShift(): Promise<Shift | null> {
    const result = await driverState.getActiveShift()
    return result.shift
  }

  async getLatestCompletedShift(): Promise<Shift | null> {
    const result = await driverState.getLatestCompletedShift()
    return result.shift
  }

  async getShiftById(id: EntityId): Promise<Shift | null> {
    const result = await driverState.getShiftById({ id })
    return result.shift
  }

  async getTripById(id: EntityId): Promise<Trip | null> {
    const result = await driverState.getTripById({ id })
    return result.trip
  }

  async getCancellationById(id: EntityId): Promise<Cancellation | null> {
    return (await driverState.getCancellationById({ id })).cancellation
  }

  async getAllShifts(): Promise<Shift[]> {
    return (await driverState.getAllShifts()).shifts
  }

  async getAllTrips(): Promise<Trip[]> {
    return (await driverState.getAllTrips()).trips
  }

  async getAllCancellations(): Promise<Cancellation[]> {
    return (await driverState.getAllCancellations()).cancellations
  }

  async getAllFuelEntries(): Promise<FuelEntry[]> {
    return (await driverState.getAllFuelEntries()).entries.map((entry) => ({
      ...entry,
      location: entry.location ?? null,
    }))
  }

  async getAllCorrections(): Promise<OperationalCorrection[]> {
    return (await driverState.getAllCorrections()).corrections
  }

  async getLatestFuelEntry(): Promise<FuelEntry | null> {
    return (await driverState.getLatestFuelEntry()).entry
  }

  async saveCorrection(
    correction: OperationalCorrection,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return (await driverState.saveCorrection({ correction, operationId }))
      .receipt
  }

  async saveFuelEntry(
    entry: FuelEntry,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return (await driverState.saveFuelEntry({ entry, operationId })).receipt
  }
  async saveCancellationTransition(
    shift: Shift,
    cancellation: Cancellation,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    return (
      await driverState.saveCancellationTransition({
        shift,
        cancellation,
        operationId,
      })
    ).receipt
  }
  async saveShift(
    shift: Shift,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const result = await driverState.saveShift({ shift, operationId })
    return result.receipt
  }

  async saveTripTransition(
    shift: Shift,
    trip: Trip,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const result = await driverState.saveTripTransition({
      shift,
      trip,
      operationId,
    })
    return result.receipt
  }
}

/** Reconciles WebView localStorage with the durable native restore journal before UI mount. */
export async function recoverNativeRestoreAtStartup(): Promise<void> {
  const storage = globalThis.localStorage
  if (!storage) throw new Error('Browser recovery storage is unavailable.')
  const browserJournalKey = 'sam-travels-driver:restore-recovery:v1'
  const nativeState = await driverState.getBackupRestoreState()
  const raw = storage.getItem(browserJournalKey)
  const browserJournal =
    raw === null
      ? null
      : (JSON.parse(raw) as {
          previous: {
            drafts: Array<{ key: string; value: string }>
            pendingCommands: Array<{ key: string; value: string }>
          }
          safetyDatasets: Record<string, BackupDataset>
        })

  if (nativeState.state === 'committed') {
    const expected = nativeState.incomingDatasets
    if (!expected) {
      throw new Error(
        'Committed native restore is missing its incoming package.',
      )
    }
    verifyReplacement(
      expected,
      await new NativeDriverStateRepository().capture(),
    )
  } else if (nativeState.state !== null || browserJournal !== null) {
    const safety = browserJournal?.safetyDatasets ?? nativeState.safetyDatasets
    const previous = browserJournal?.previous
    if (previous) {
      const current = captureBrowserRecoveryState()
      ;[...current.drafts, ...current.pendingCommands].forEach(({ key }) =>
        storage.removeItem(key),
      )
      ;[...previous.drafts, ...previous.pendingCommands].forEach(
        ({ key, value }) => storage.setItem(key, value),
      )
    } else if (safety) {
      const records = [
        ...(safety['recoverable-drafts']?.records ?? []),
        ...(safety['pending-commands']?.records ?? []),
      ] as Array<{ key: string; value: string }>
      const current = captureBrowserRecoveryState()
      ;[...current.drafts, ...current.pendingCommands].forEach(({ key }) =>
        storage.removeItem(key),
      )
      records.forEach(({ key, value }) => storage.setItem(key, value))
    }

    if (!safety) {
      throw new Error(
        'Interrupted native restore is missing its safety package.',
      )
    }
    verifyReplacement(safety, await new NativeDriverStateRepository().capture())
  }

  if (browserJournal !== null) storage.removeItem(browserJournalKey)
  if (nativeState.state !== null) {
    await driverState.clearBackupRestoreJournal()
  }
}

/**
 * Opens Android's native share sheet with a privacy-filtered local diagnostic
 * report.
 */
export async function shareNativeDiagnosticsReport(): Promise<void> {
  await driverState.shareDiagnostics()
}

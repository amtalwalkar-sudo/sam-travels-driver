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

export class IndexedDbBackupStore implements BackupRestoreAdapter {
  readonly platform = 'pwa' as const

  constructor(private readonly openDatabase: () => Promise<IDBDatabase>) {}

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

  async recoverPendingRestore(database: IDBDatabase): Promise<void> {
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

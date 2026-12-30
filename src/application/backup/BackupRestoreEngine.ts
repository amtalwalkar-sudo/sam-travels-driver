import { BackupDatasetRegistry } from './BackupDatasetRegistry'
import { BackupEngine } from './BackupEngine'
import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  type BackupDataset,
  type BackupPackage,
  type BackupSnapshotAdapter,
} from './BackupPackage'

export interface BackupRestoreAdapter extends BackupSnapshotAdapter {
  /** Replaces all registered datasets as one platform-owned operation. */
  replace(datasets: Record<string, BackupDataset>): Promise<void>
}

export class BackupRestoreError extends Error {
  constructor(
    message: string,
    readonly restoreCause: unknown,
    readonly rollbackCause?: unknown,
  ) {
    super(message)
    this.name = 'BackupRestoreError'
  }
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`
  }
  if (value && typeof value === 'object') {
    const object = value as Record<string, unknown>
    const entries = Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`)
    return `{${entries.join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function canonicalRecords(records: unknown[]): unknown[] {
  return [...records].sort((left, right) =>
    stableJson(left).localeCompare(stableJson(right)),
  )
}

async function sha256(value: unknown): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(stableJson(value)),
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** Validates the complete portable package before any live data is touched. */
export async function validateBackupPackage(
  registry: BackupDatasetRegistry,
  value: unknown,
): Promise<BackupPackage> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Backup package must be an object.')
  }
  const candidate = value as Partial<BackupPackage>
  const manifest = candidate.manifest
  const datasets = candidate.datasets
  if (
    !manifest ||
    manifest.format !== BACKUP_FORMAT ||
    manifest.formatVersion !== BACKUP_FORMAT_VERSION ||
    typeof manifest.snapshotId !== 'string' ||
    // IDs become provider object-name segments, so reject path syntax here.
    !/^[A-Za-z0-9_-]{16,80}$/.test(manifest.snapshotId) ||
    typeof manifest.createdAt !== 'string' ||
    !Number.isFinite(Date.parse(manifest.createdAt)) ||
    !['android', 'pwa'].includes(manifest.platform) ||
    !Array.isArray(manifest.datasets) ||
    !datasets ||
    typeof datasets !== 'object' ||
    Array.isArray(datasets)
  ) {
    throw new Error('Backup package manifest is invalid or unsupported.')
  }

  const definitions = registry.all()
  // Reject malformed dataset containers before registry validators inspect
  // records.
  const datasetKeys = Object.keys(datasets)
  if (
    datasetKeys.length > definitions.length ||
    datasetKeys.some((id) => {
      const dataset = (datasets as Record<string, unknown>)[id]
      if (!dataset || typeof dataset !== 'object' || Array.isArray(dataset)) {
        return true
      }
      const candidateDataset = dataset as {
        schemaVersion?: unknown
        records?: unknown
      }
      return (
        !Number.isSafeInteger(candidateDataset.schemaVersion) ||
        !Array.isArray(candidateDataset.records)
      )
    })
  ) {
    throw new Error('Backup dataset inventory or structure is invalid.')
  }
  registry.assertComplete(datasets)
  const manifestIds = new Set<string>()
  if (manifest.datasets.length !== definitions.length) {
    throw new Error('Backup manifest dataset inventory is incomplete.')
  }

  for (const entry of manifest.datasets) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      manifestIds.has(entry.id) ||
      !Number.isSafeInteger(entry.recordCount) ||
      entry.recordCount < 0 ||
      !Number.isSafeInteger(entry.schemaVersion) ||
      !/^[a-f0-9]{64}$/.test(entry.sha256)
    ) {
      throw new Error('Backup manifest contains an invalid dataset entry.')
    }
    manifestIds.add(entry.id)
    const definition = registry.get(entry.id)
    const dataset = datasets[entry.id]
    if (!definition || !dataset) {
      throw new Error(`Backup contains an unsupported dataset: ${entry.id}`)
    }
    if (
      entry.schemaVersion !== definition.schemaVersion ||
      entry.schemaVersion !== dataset.schemaVersion
    ) {
      throw new Error(`Unsupported backup schema version: ${entry.id}`)
    }
    if (entry.recordCount !== dataset.records.length) {
      throw new Error(`Backup record count mismatch: ${entry.id}`)
    }
    if (entry.sha256 !== (await sha256(dataset.records))) {
      throw new Error(`Backup checksum mismatch: ${entry.id}`)
    }
  }
  for (const definition of definitions) {
    if (
      !manifestIds.has(definition.id) ||
      !Object.hasOwn(datasets, definition.id)
    ) {
      throw new Error(`Required backup dataset is missing: ${definition.id}`)
    }
  }
  return candidate as BackupPackage
}

/**
 * Restores across platforms only after full validation and a pre-restore safety
 * snapshot. The adapter owns the atomic platform transaction. A failed write or
 * failed read-back verification triggers restoration of the safety snapshot.
 */
export class BackupRestoreEngine {
  constructor(
    private readonly registry: BackupDatasetRegistry,
    private readonly adapter: BackupRestoreAdapter,
  ) {}

  async restore(value: unknown): Promise<{ restoredSnapshotId: string }> {
    const incoming = await validateBackupPackage(this.registry, value)
    const safety = await new BackupEngine(
      this.registry,
      this.adapter,
    ).createSnapshot()
    try {
      await this.adapter.replace(structuredClone(incoming.datasets))
      const actual = await this.adapter.capture()
      this.registry.assertComplete(actual)
      for (const definition of this.registry.all()) {
        if (
          stableJson(canonicalRecords(actual[definition.id]!.records)) !==
          stableJson(
            canonicalRecords(incoming.datasets[definition.id]!.records),
          )
        ) {
          throw new Error(
            `Restore verification failed for dataset: ${definition.id}`,
          )
        }
      }
      return { restoredSnapshotId: incoming.manifest.snapshotId }
    } catch (restoreCause) {
      try {
        await this.adapter.replace(structuredClone(safety.datasets))
      } catch (rollbackCause) {
        throw new BackupRestoreError(
          'Restore failed and the pre-restore safety snapshot could not be reapplied.',
          restoreCause,
          rollbackCause,
        )
      }
      throw new BackupRestoreError(
        'Restore failed. The pre-restore safety snapshot was reapplied.',
        restoreCause,
      )
    }
  }
}

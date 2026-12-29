import {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  type BackupPackage,
  type BackupSnapshotAdapter,
} from './BackupPackage'
import { BackupDatasetRegistry } from './BackupDatasetRegistry'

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

async function sha256(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stableJson(value))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

/** Provider-independent export engine. It knows datasets, never Dropbox or OAuth. */
export class BackupEngine {
  constructor(
    private readonly registry: BackupDatasetRegistry,
    private readonly adapter: BackupSnapshotAdapter,
    private readonly now: () => Date = () => new Date(),
    private readonly createId: () => string = () =>
      globalThis.crypto.randomUUID(),
  ) {}

  async createSnapshot(): Promise<BackupPackage> {
    // The platform adapter owns the coordinated storage snapshot boundary.
    const captured = await this.adapter.capture()
    this.registry.assertComplete(captured)
    const datasets: BackupPackage['datasets'] = {}
    const manifestEntries: BackupPackage['manifest']['datasets'] = []

    for (const definition of this.registry.all()) {
      const dataset = captured[definition.id]
      if (!dataset) continue
      const records = structuredClone(dataset.records)
      datasets[definition.id] = {
        schemaVersion: definition.schemaVersion,
        records,
      }
      manifestEntries.push({
        id: definition.id,
        schemaVersion: definition.schemaVersion,
        recordCount: records.length,
        sha256: await sha256(records),
      })
    }

    return {
      manifest: {
        format: BACKUP_FORMAT,
        formatVersion: BACKUP_FORMAT_VERSION,
        snapshotId: this.createId(),
        createdAt: this.now().toISOString(),
        platform: this.adapter.platform,
        datasets: manifestEntries,
      },
      datasets,
    }
  }
}

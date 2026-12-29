import type { BackupDatasetDefinition } from './BackupPackage'

/** Registry is the single allow-list for persistent datasets included in backups. */
export class BackupDatasetRegistry {
  private readonly definitions = new Map<string, BackupDatasetDefinition>()

  register(definition: BackupDatasetDefinition): void {
    if (!/^[a-z][a-z0-9-]*$/.test(definition.id)) {
      throw new Error(`Invalid backup dataset id: ${definition.id}`)
    }
    if (
      !Number.isSafeInteger(definition.schemaVersion) ||
      definition.schemaVersion < 1
    ) {
      throw new Error(
        `Invalid schema version for dataset: ${definition.id}`,
      )
    }
    if (this.definitions.has(definition.id)) {
      throw new Error(`Backup dataset already registered: ${definition.id}`)
    }
    this.definitions.set(definition.id, definition)
  }

  get(id: string): BackupDatasetDefinition | undefined {
    return this.definitions.get(id)
  }

  all(): BackupDatasetDefinition[] {
    return [...this.definitions.values()].sort((left, right) =>
      left.id.localeCompare(right.id),
    )
  }

  assertComplete(
    snapshot: Record<string, { schemaVersion: number; records: unknown[] }>,
  ): void {
    const registered = new Set(this.definitions.keys())
    for (const definition of this.definitions.values()) {
      const dataset = snapshot[definition.id]
      if (!dataset) {
        if (definition.required !== false) {
          throw new Error(
            `Required backup dataset is missing: ${definition.id}`,
          )
        }
        continue
      }
      if (dataset.schemaVersion !== definition.schemaVersion) {
        throw new Error(
          `Unsupported schema version for dataset: ${definition.id}`,
        )
      }
      definition.validate(dataset.records)
    }
    for (const id of Object.keys(snapshot)) {
      if (!registered.has(id)) {
        throw new Error(`Unregistered backup dataset encountered: ${id}`)
      }
    }
  }
}

import { describe, expect, it } from 'vitest'
import { BackupDatasetRegistry } from './BackupDatasetRegistry'
import { BackupEngine } from './BackupEngine'
import type { BackupSnapshotAdapter } from './BackupPackage'

const validateObjects = (records: unknown[]) => {
  if (
    !records.every(
      (record) =>
        record !== null && typeof record === 'object' && !Array.isArray(record),
    )
  ) {
    throw new Error('Dataset records must be objects.')
  }
}

describe('BackupEngine', () => {
  it('creates a deterministic, versioned logical package from registered datasets', async () => {
    const registry = new BackupDatasetRegistry()
    registry.register({
      id: 'shifts',
      schemaVersion: 1,
      validate: validateObjects,
    })
    const adapter: BackupSnapshotAdapter = {
      platform: 'pwa',
      capture: async () => ({
        shifts: { schemaVersion: 1, records: [{ id: 's1' }] },
      }),
    }
    const engine = new BackupEngine(
      registry,
      adapter,
      () => new Date('2026-12-29T00:00:00.000Z'),
      () => 'snapshot-1',
    )
    const result = await engine.createSnapshot()
    expect(result.manifest.format).toBe('sam-travels-driver-backup')
    expect(result.manifest.formatVersion).toBe(1)
    expect(result.manifest.snapshotId).toBe('snapshot-1')
    expect(result.manifest.datasets).toHaveLength(1)
    expect(result.manifest.datasets[0]?.recordCount).toBe(1)
    expect(result.manifest.datasets[0]?.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(result.datasets.shifts?.records).toEqual([{ id: 's1' }])
  })
  it(
    'creates a deterministic, versioned logical package from registered datasets',
    async () => {
      const registry = new BackupDatasetRegistry()
      registry.register({
        id: 'shifts',
        schemaVersion: 1,
        validate: validateObjects,
      })
      const adapter: BackupSnapshotAdapter = {
        platform: 'pwa',
        capture: async () => ({
          shifts: { schemaVersion: 1, records: [{ id: 's1' }] },
        }),
      }
      const engine = new BackupEngine(
        registry,
        adapter,
        () => new Date('2026-12-29T00:00:00.000Z'),
        () => 'snapshot-1',
      )
      const result = await engine.createSnapshot()
      expect(result.manifest.format).toBe('sam-travels-driver-backup')
      expect(result.manifest.formatVersion).toBe(1)
      expect(result.manifest.snapshotId).toBe('snapshot-1')
      expect(result.manifest.datasets).toHaveLength(1)
      expect(result.manifest.datasets[0]?.recordCount).toBe(1)
      expect(result.manifest.datasets[0]?.sha256).toMatch(/^[a-f0-9]{64}$/)
      expect(result.datasets.shifts?.records).toEqual([{ id: 's1' }])
    },
  )

  it('fails closed when a required dataset is missing', async () => {
    const registry = new BackupDatasetRegistry()
    registry.register({
      id: 'shifts',
      schemaVersion: 1,
      validate: validateObjects,
    })
    const adapter: BackupSnapshotAdapter = {
      platform: 'pwa',
      capture: async () => ({}),
    }
    await expect(
      new BackupEngine(registry, adapter).createSnapshot(),
    ).rejects.toThrow('Required backup dataset is missing: shifts')
  })

  it('rejects unregistered data rather than silently omitting it', async () => {
    const registry = new BackupDatasetRegistry()
    registry.register({
      id: 'shifts',
      schemaVersion: 1,
      required: false,
      validate: validateObjects,
    })
    const adapter: BackupSnapshotAdapter = {
      platform: 'android',
      capture: async () => ({
        'future-data': { schemaVersion: 1, records: [] },
      }),
    }
    await expect(
      new BackupEngine(registry, adapter).createSnapshot(),
    ).rejects.toThrow('Unregistered backup dataset encountered: future-data')
  })

  it('rejects duplicate dataset registration', () => {
    const registry = new BackupDatasetRegistry()
    registry.register({
      id: 'shifts',
      schemaVersion: 1,
      validate: validateObjects,
    })
    expect(() =>
      registry.register({
        id: 'shifts',
        schemaVersion: 1,
        validate: validateObjects,
      }),
    ).toThrow('already registered')
  })
})


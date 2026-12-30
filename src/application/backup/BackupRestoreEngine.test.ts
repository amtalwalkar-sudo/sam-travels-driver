import { describe, expect, it, vi } from 'vitest'
import { createDefaultBackupDatasetRegistry } from './BackupDatasetRegistry'
import { BackupEngine } from './BackupEngine'
import {
  BackupRestoreEngine,
  BackupRestoreError,
  validateBackupPackage,
  type BackupRestoreAdapter,
} from './BackupRestoreEngine'
import type { BackupDataset } from './BackupPackage'

const inventory = (): Record<string, BackupDataset> => ({
  shifts: { schemaVersion: 1, records: [{ id: 'shift-1', status: 'active' }] },
  trips: { schemaVersion: 1, records: [] },
  cancellations: { schemaVersion: 1, records: [] },
  'fuel-entries': { schemaVersion: 1, records: [] },
  corrections: { schemaVersion: 1, records: [] },
  operations: { schemaVersion: 1, records: [] },
  'recoverable-drafts': { schemaVersion: 1, records: [] },
  'pending-commands': { schemaVersion: 1, records: [] },
})

function adapter(initial: Record<string, BackupDataset>): BackupRestoreAdapter {
  let current = structuredClone(initial)
  return {
    platform: 'android',
    capture: async () => structuredClone(current),
    replace: async (next) => {
      current = structuredClone(next)
    },
  }
}

describe('BackupRestoreEngine', () => {
  it('restores a complete PWA package on a different platform', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(
      registry,
      source,
      () => new Date('2026-12-29T00:00:00.000Z'),
      () => 'portable-snapshot',
    ).createSnapshot()
    const target = adapter({
      ...inventory(),
      shifts: { schemaVersion: 1, records: [{ id: 'old-shift' }] },
    })

    const result = await new BackupRestoreEngine(registry, target).restore(
      incoming,
    )

    expect(result.restoredSnapshotId).toBe('portable-snapshot')
    expect(await target.capture()).toEqual(inventory())
  })

  it('rejects corrupt checksums before capturing safety state or mutating data', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    incoming.datasets.shifts!.records[0] = { id: 'tampered' }
    const target = adapter(inventory())
    const capture = vi.spyOn(target, 'capture')

    await expect(
      new BackupRestoreEngine(registry, target).restore(incoming),
    ).rejects.toThrow('Backup checksum mismatch: shifts')
    expect(capture).not.toHaveBeenCalled()
    expect(await target.capture()).toEqual(inventory())
  })

  it('reapplies the pre-restore safety snapshot when replacement fails', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    const before = inventory()
    let current = structuredClone(before)
    let failOnce = true
    const target: BackupRestoreAdapter = {
      platform: 'android',
      capture: async () => structuredClone(current),
      replace: async (next) => {
        if (failOnce) {
          failOnce = false
          current = structuredClone(next)
          throw new Error('injected replacement failure')
        }
        current = structuredClone(next)
      },
    }

    await expect(
      new BackupRestoreEngine(registry, target).restore(incoming),
    ).rejects.toMatchObject({
      name: 'BackupRestoreError',
      message: 'Restore failed. The pre-restore safety snapshot was reapplied.',
    })
    expect(current).toEqual(before)
  })

  it('rolls back when a platform adapter reports success but read-back differs', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    const before = inventory()
    let current = structuredClone(before)
    let replacements = 0
    const target: BackupRestoreAdapter = {
      platform: 'android',
      capture: async () => structuredClone(current),
      replace: async (next) => {
        replacements += 1
        if (replacements === 1) {
          current = structuredClone(next)
          current.shifts!.records[0] = { id: 'silently-corrupted' }
          return
        }
        current = structuredClone(next)
      },
    }

    await expect(
      new BackupRestoreEngine(registry, target).restore(incoming),
    ).rejects.toMatchObject({
      name: 'BackupRestoreError',
      message: 'Restore failed. The pre-restore safety snapshot was reapplied.',
    })
    expect(replacements).toBe(2)
    expect(current).toEqual(before)
  })

  it('preserves both restore and rollback failures for diagnostics', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    const restoreFailure = new Error('incoming write failed')
    const rollbackFailure = new Error('safety write failed')
    let calls = 0
    const target: BackupRestoreAdapter = {
      platform: 'android',
      capture: async () => inventory(),
      replace: async () => {
        calls += 1
        throw calls === 1 ? restoreFailure : rollbackFailure
      },
    }

    let failure: unknown
    try {
      await new BackupRestoreEngine(registry, target).restore(incoming)
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(BackupRestoreError)
    expect(failure).toMatchObject({
      message:
        'Restore failed and the pre-restore safety snapshot could not be reapplied.',
      restoreCause: restoreFailure,
      rollbackCause: rollbackFailure,
    })
  })

  it('reports an explicit fatal state if rollback itself fails', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    const target: BackupRestoreAdapter = {
      platform: 'android',
      capture: async () => inventory(),
      replace: async () => {
        throw new Error('storage unavailable')
      },
    }

    await expect(
      new BackupRestoreEngine(registry, target).restore(incoming),
    ).rejects.toBeInstanceOf(BackupRestoreError)
  })

  it('rejects duplicate manifest entries and unsupported format versions', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    incoming.manifest.datasets.push(incoming.manifest.datasets[0]!)
    await expect(validateBackupPackage(registry, incoming)).rejects.toThrow(
      'Backup manifest dataset inventory is incomplete.',
    )
    incoming.manifest.datasets.pop()
    incoming.manifest.formatVersion = 999
    await expect(validateBackupPackage(registry, incoming)).rejects.toThrow(
      'invalid or unsupported',
    )
  })

  it('verifies cross-platform datasets independent of adapter query ordering', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => ({
        ...inventory(),
        shifts: {
          schemaVersion: 1,
          records: [{ id: 'shift-b' }, { id: 'shift-a' }],
        },
      }),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    let current = inventory()
    const target: BackupRestoreAdapter = {
      platform: 'android',
      capture: async () => ({
        ...structuredClone(current),
        shifts: {
          schemaVersion: 1,
          records: [{ id: 'shift-a' }, { id: 'shift-b' }],
        },
      }),
      replace: async (next) => {
        current = structuredClone(next)
      },
    }

    await expect(
      new BackupRestoreEngine(registry, target).restore(incoming),
    ).resolves.toEqual({ restoredSnapshotId: incoming.manifest.snapshotId })
  })

  it('rejects incomplete packages before taking a safety snapshot', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    delete incoming.datasets.trips
    const target = adapter(inventory())
    const capture = vi.spyOn(target, 'capture')

    await expect(
      new BackupRestoreEngine(registry, target).restore(incoming),
    ).rejects.toThrow('Required backup dataset is missing: trips')
    expect(capture).not.toHaveBeenCalled()
  })
  it('rejects malformed dataset containers before adapter capture', async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    ;(incoming.datasets as unknown as Record<string, unknown>).shifts = {
      schemaVersion: 1,
      records: 'not-an-array',
    }
    const target = adapter(inventory())
    const capture = vi.spyOn(target, 'capture')

    await expect(
      new BackupRestoreEngine(registry, target).restore(incoming),
    ).rejects.toThrow('Backup dataset inventory or structure is invalid.')
    expect(capture).not.toHaveBeenCalled()
  })

  it(
    'rejects snapshot identifiers outside the portable storage-safe format',
    async () => {
    const registry = createDefaultBackupDatasetRegistry()
    const source = {
      platform: 'pwa' as const,
      capture: async () => inventory(),
    }
    const incoming = await new BackupEngine(registry, source).createSnapshot()
    incoming.manifest.snapshotId = '../unsafe/path'

      await expect(validateBackupPackage(registry, incoming)).rejects.toThrow(
        'Backup package manifest is invalid or unsupported.',
      )
    },
  )
})

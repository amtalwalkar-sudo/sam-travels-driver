import { describe, expect, it, vi } from 'vitest'
import { BackupCoordinator } from './BackupCoordinator'
import { createDefaultBackupDatasetRegistry } from './BackupDatasetRegistry'
import type {
  BackupMetadataPort,
  BackupRemoteGateway,
  BackupSnapshotSummary,
} from './BackupPorts'
import type { BackupDataset } from './BackupPackage'
import type { BackupRestoreAdapter } from './BackupRestoreEngine'

function createHarness() {
  const registry = createDefaultBackupDatasetRegistry()
  let current: Record<string, BackupDataset> = Object.fromEntries(
    registry
      .all()
      .map((dataset) => [
        dataset.id,
        { schemaVersion: dataset.schemaVersion, records: [] },
      ]),
  )
  const adapter: BackupRestoreAdapter = {
    platform: 'pwa',
    capture: vi.fn(async () => structuredClone(current)),
    replace: vi.fn(async (next) => {
      current = structuredClone(next)
    }),
  }
  const snapshots: BackupSnapshotSummary[] = [
    {
      snapshotId: 'snapshot-1',
      createdAt: '2027-01-01T00:00:00.000Z',
      sizeBytes: 128,
    },
  ]
  const gateway: BackupRemoteGateway = {
    baseUrl: 'https://backup.test',
    isConfigured: true,
    publicRequest: async <T>() => ({}) as T,
    request: async <T,>() => ({} as T),
    getStatus: vi.fn(async () => ({ connected: true })),
    listSnapshots: vi.fn(async () => snapshots),
    startAuthorization: vi.fn(async () => 'https://www.dropbox.com/authorize'),
    completeAuthorization: vi.fn(async () => 'session-token'),
    uploadSnapshot: vi.fn(async () => ({
      verified: true as const,
      retainedCount: 3,
    })),
    getSnapshot: async <T,>() => ({} as T),
    disconnect: vi.fn(async () => undefined),
    checkHealth: vi.fn(async () => undefined),
  }
  const metadata: BackupMetadataPort = {
    getLastSuccess: vi.fn(() => null),
    setLastSuccess: vi.fn(),
    clearLastSuccess: vi.fn(),
    isCleanResetMarked: vi.fn(() => false),
    markCleanReset: vi.fn(),
    clearCleanReset: vi.fn(),
  }
  return {
    registry,
    adapter,
    gateway,
    metadata,
    coordinator: new BackupCoordinator(registry, adapter, gateway, metadata),
    current: () => current,
  }
}

describe('BackupCoordinator', () => {
  it('uploads a verified snapshot and records metadata only after remote acceptance', async () => {
    const harness = createHarness()
    const result = await harness.coordinator.upload('session-token', true)

    expect(result?.retainedCount).toBe(3)
    expect(result?.snapshots).toHaveLength(1)
    expect(harness.adapter.capture).toHaveBeenCalledOnce()
    expect(harness.gateway.uploadSnapshot).toHaveBeenCalledOnce()
    expect(harness.metadata.setLastSuccess).toHaveBeenCalledWith(result?.stamp)
    expect(harness.metadata.clearCleanReset).toHaveBeenCalledOnce()
  })

  it('skips a non-forced upload inside the daily backup interval', async () => {
    const harness = createHarness()
    vi.mocked(harness.metadata.getLastSuccess).mockReturnValue(
      new Date().toISOString(),
    )

    await expect(
      harness.coordinator.upload('session-token'),
    ).resolves.toBeNull()
    expect(harness.adapter.capture).not.toHaveBeenCalled()
    expect(harness.gateway.uploadSnapshot).not.toHaveBeenCalled()
  })

  it('marks a Test reset before replacing and verifying every local dataset', async () => {
    const harness = createHarness()
    const callOrder: string[] = []
    vi.mocked(harness.metadata.markCleanReset).mockImplementation(() => {
      callOrder.push('mark-clean')
    })
    vi.mocked(harness.adapter.replace).mockImplementation(async (next) => {
      callOrder.push('replace')
      Object.assign(harness.current(), structuredClone(next))
    })

    await harness.coordinator.resetLocalTestData()

    expect(callOrder).toEqual(['mark-clean', 'replace'])
    expect(harness.metadata.clearLastSuccess).toHaveBeenCalledOnce()
    expect(
      Object.values(harness.current()).every(
        (dataset) => dataset.records.length === 0,
      ),
    ).toBe(true)
  })
})

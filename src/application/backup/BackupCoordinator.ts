import { BackupEngine } from './BackupEngine'
import {
  BackupRestoreEngine,
  validateBackupPackage,
} from './BackupRestoreEngine'
import type { BackupPackage } from './BackupPackage'
import type { BackupRestoreAdapter } from './BackupRestoreEngine'
import type { BackupDatasetRegistry } from './BackupDatasetRegistry'
import type {
  BackupMetadataPort,
  BackupRemoteGateway,
  BackupSnapshotSummary,
} from './BackupPorts'

const DAILY_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000

export class BackupCoordinator {
  constructor(
    private readonly registry: BackupDatasetRegistry,
    private readonly adapter: BackupRestoreAdapter,
    private readonly gateway: BackupRemoteGateway,
    private readonly metadata: BackupMetadataPort,
  ) {}

  async refresh(token: string): Promise<{
    connected: boolean
    snapshots: BackupSnapshotSummary[]
  }> {
    const [status, snapshots] = await Promise.all([
      this.gateway.getStatus(token),
      this.gateway.listSnapshots(token),
    ])
    return { connected: status.connected, snapshots }
  }

  async upload(
    token: string,
    force = false,
  ): Promise<{
    stamp: string
    retainedCount: number
    snapshots: BackupSnapshotSummary[]
  } | null> {
    const previous = this.metadata.getLastSuccess()
    if (
      !force &&
      previous &&
      Date.now() - Date.parse(previous) < DAILY_BACKUP_INTERVAL_MS
    ) {
      return null
    }
    const snapshot = await new BackupEngine(
      this.registry,
      this.adapter,
    ).createSnapshot()
    const result = await this.gateway.uploadSnapshot(token, snapshot)
    const stamp = new Date().toISOString()
    this.metadata.setLastSuccess(stamp)
    this.metadata.clearCleanReset()
    const remote = await this.refresh(token)
    return {
      stamp,
      retainedCount: result.retainedCount,
      snapshots: remote.snapshots,
    }
  }

  async prepareRestore(token: string, id: string): Promise<BackupPackage> {
    const result = await this.gateway.getSnapshot<{ snapshot: BackupPackage }>(
      token,
      id,
    )
    return validateBackupPackage(this.registry, result.snapshot)
  }

  async restore(snapshot: BackupPackage): Promise<string> {
    const result = await new BackupRestoreEngine(
      this.registry,
      this.adapter,
    ).restore(snapshot)
    this.metadata.setLastSuccess(snapshot.manifest.createdAt)
    return result.restoredSnapshotId
  }

  async resetLocalTestData(): Promise<void> {
    this.metadata.clearLastSuccess()
    this.metadata.markCleanReset()
    const empty = Object.fromEntries(
      this.registry
        .all()
        .map((dataset) => [
          dataset.id,
          { schemaVersion: dataset.schemaVersion, records: [] },
        ]),
    )
    await this.adapter.replace(empty)
    const local = await this.adapter.capture()
    this.registry.assertComplete(local)
    if (Object.values(local).some((dataset) => dataset.records.length !== 0)) {
      throw new Error('Local cleanup verification failed.')
    }
  }

  getLastSuccess(): string | null {
    return this.metadata.getLastSuccess()
  }

  isCleanResetMarked(): boolean {
    return this.metadata.isCleanResetMarked()
  }
}

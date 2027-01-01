import {
  BackupEngine,
} from './BackupEngine'
import {
  BackupRestoreEngine,
  validateBackupPackage,
} from './BackupRestoreEngine'
import type {
  BackupPackage,
  BackupRestoreAdapter,
} from './BackupRestoreEngine'
import type { BackupDatasetRegistry } from './BackupDatasetRegistry'
import type { BackupWorkerGateway, SnapshotSummary } from '../../infrastructure/backup/BackupWorkerGateway'
import type { BackupMetadataStore } from '../../infrastructure/backup/BackupMetadataStore'

export class BackupCoordinator {
  constructor(
    private readonly registry: BackupDatasetRegistry,
    private readonly adapter: BackupRestoreAdapter,
    private readonly gateway: BackupWorkerGateway,
    private readonly metadata: BackupMetadataStore,
  ) {}

  async refresh(token: string): Promise<SnapshotSummary[]> {
    const [status, snapshots] = await Promise.all([
      this.gateway.getStatus(token),
      this.gateway.listSnapshots(token),
    ])
    return snapshots
  }

  async upload(
    token: string,
    force = false,
  ): Promise<{ stamp: string; retainedCount: number; snapshots: SnapshotSummary[] } | null> {
    if (!navigator.onLine) return null
    const previous = this.metadata.getLastSuccess()
    if (!force && previous && Date.now() - Date.parse(previous) < 86400000) {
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
    const snapshots = await this.refresh(token)
    return { stamp, retainedCount: result.retainedCount, snapshots }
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

  async resetLocalTestData(): Promise<number> {
    this.metadata.clearLastSuccess()
    this.metadata.markCleanReset()
    const empty = Object.fromEntries(
      this.registry.all().map((dataset) => [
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
    return 0
  }

  getLastSuccess(): string | null {
    return this.metadata.getLastSuccess()
  }

  isCleanResetMarked(): boolean {
    return this.metadata.isCleanResetMarked()
  }
}

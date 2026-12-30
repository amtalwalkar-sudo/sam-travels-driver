export const BACKUP_FORMAT = 'sam-travels-driver-backup' as const
export const BACKUP_FORMAT_VERSION = 1

export interface BackupDataset<T = unknown> {
  schemaVersion: number
  records: T[]
}

export interface BackupManifest {
  format: typeof BACKUP_FORMAT
  formatVersion: number
  snapshotId: string
  createdAt: string
  platform: 'android' | 'pwa'
  datasets: Array<{
    id: string
    schemaVersion: number
    recordCount: number
    sha256: string
  }>
}

export interface BackupPackage {
  manifest: BackupManifest
  datasets: Record<string, BackupDataset>
}

export interface BackupSnapshotAdapter {
  readonly platform: 'android' | 'pwa'
  capture(): Promise<Record<string, BackupDataset>>
}

export interface BackupDatasetDefinition {
  id: string
  schemaVersion: number
  required?: boolean
  validate(records: unknown[]): void
}

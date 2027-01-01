import type { BackupPackage } from './BackupPackage'
import type { BackupRestoreAdapter } from './BackupRestoreEngine'

export interface BackupSnapshotSummary {
  snapshotId: string
  createdAt: string
  sizeBytes: number
}

export interface BackupRemoteGateway {
  readonly baseUrl: string
  readonly isConfigured: boolean
  publicRequest<T>(path: string, init?: RequestInit): Promise<T>
  request<T>(path: string, token: string, init?: RequestInit): Promise<T>
  getStatus(token: string): Promise<{ connected: boolean }>
  listSnapshots(token: string): Promise<BackupSnapshotSummary[]>
  startAuthorization(platform: 'android' | 'pwa'): Promise<string>
  completeAuthorization(ticket: string): Promise<string>
  uploadSnapshot(
    token: string,
    snapshot: unknown,
  ): Promise<{ verified: true; retainedCount: number }>
  getSnapshot<T>(token: string, id: string): Promise<T>
  disconnect(token: string): Promise<void>
  checkHealth(): Promise<void>
}

export interface BackupSessionPort {
  readonly isNative: boolean
  get(): Promise<string | null>
  save(token: string): Promise<void>
  clear(): Promise<void>
  scheduleDailyBackup(): Promise<void>
  consumeDailyBackupDue(): Promise<boolean>
}

export interface BackupMetadataPort {
  getLastSuccess(): string | null
  setLastSuccess(value: string): void
  clearLastSuccess(): void
  isCleanResetMarked(): boolean
  markCleanReset(): void
  clearCleanReset(): void
}

export interface BackupRuntime {
  coordinator: import('./BackupCoordinator').BackupCoordinator
  session: BackupSessionPort
  gateway: BackupRemoteGateway
  environment: 'test' | 'production'
}

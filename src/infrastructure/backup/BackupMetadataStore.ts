import { BACKUP_METADATA_KEYS } from './BackupEnvironment'

export interface BackupMetadataStore {
  getLastSuccess(): string | null
  setLastSuccess(value: string): void
  clearLastSuccess(): void
  isCleanResetMarked(): boolean
  markCleanReset(): void
  clearCleanReset(): void
}

export class LocalStorageBackupMetadataStore implements BackupMetadataStore {
  getLastSuccess(): string | null {
    return localStorage.getItem(BACKUP_METADATA_KEYS.lastSuccess)
  }

  setLastSuccess(value: string): void {
    localStorage.setItem(BACKUP_METADATA_KEYS.lastSuccess, value)
  }

  clearLastSuccess(): void {
    localStorage.removeItem(BACKUP_METADATA_KEYS.lastSuccess)
  }

  isCleanResetMarked(): boolean {
    return localStorage.getItem(BACKUP_METADATA_KEYS.cleanReset) === '1'
  }

  markCleanReset(): void {
    localStorage.setItem(BACKUP_METADATA_KEYS.cleanReset, '1')
  }

  clearCleanReset(): void {
    localStorage.removeItem(BACKUP_METADATA_KEYS.cleanReset)
  }
}

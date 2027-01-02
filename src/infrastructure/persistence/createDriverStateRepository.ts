import { Capacitor } from '@capacitor/core'
import type { DriverStateRepository } from '../../application/ports/DriverStateRepository'
import type { LocationEnrichmentRepository } from '../../application/ports/LocationEnrichmentRepository'
import type { BackupRestoreAdapter } from '../../application/backup'
import { IndexedDbDriverStateRepository } from './browser/IndexedDbDriverStateRepository'
import { NativeDriverStateRepository } from './native/NativeDriverStateRepository'

/** Selects the local source of truth once; native errors must never fall back to IndexedDB. */
export type DriverStateRuntimeRepository = DriverStateRepository &
  LocationEnrichmentRepository &
  BackupRestoreAdapter

export function createDriverStateRepository(): DriverStateRuntimeRepository {
  return Capacitor.isNativePlatform()
    ? new NativeDriverStateRepository()
    : new IndexedDbDriverStateRepository()
}

/** Creates the platform's existing local repository through its backup contract. */
export function createBackupRestoreAdapter(): BackupRestoreAdapter {
  return createDriverStateRepository()
}

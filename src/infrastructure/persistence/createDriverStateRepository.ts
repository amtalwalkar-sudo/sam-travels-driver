import { Capacitor } from '@capacitor/core'
import type { DriverStateRepository } from '../../application/ports/DriverStateRepository'
import type { LocationEnrichmentRepository } from '../../application/ports/LocationEnrichmentRepository'
import { IndexedDbDriverStateRepository } from './browser/IndexedDbDriverStateRepository'
import { NativeDriverStateRepository } from './native/NativeDriverStateRepository'

/** Selects the local source of truth once; native errors must never fall back to IndexedDB. */
export function createDriverStateRepository(): DriverStateRepository &
  LocationEnrichmentRepository {
  return Capacitor.isNativePlatform()
    ? new NativeDriverStateRepository()
    : new IndexedDbDriverStateRepository()
}

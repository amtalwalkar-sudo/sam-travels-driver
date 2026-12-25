import { Capacitor } from '@capacitor/core'
import type { DriverStateRepository } from '../../application/ports/DriverStateRepository'
import { IndexedDbDriverStateRepository } from './browser/IndexedDbDriverStateRepository'
import { NativeDriverStateRepository } from './native/NativeDriverStateRepository'

/** Selects the local source of truth once; native errors must never fall back to IndexedDB. */
export function createDriverStateRepository(): DriverStateRepository {
  return Capacitor.isNativePlatform()
    ? new NativeDriverStateRepository()
    : new IndexedDbDriverStateRepository()
}

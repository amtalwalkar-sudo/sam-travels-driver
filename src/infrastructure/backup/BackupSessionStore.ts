import { Capacitor, registerPlugin } from '@capacitor/core'
import { APP_ENVIRONMENT } from './BackupEnvironment'

interface NativeBackupVault {
  saveBackupSession(options: { token: string }): Promise<void>
  getBackupSession(): Promise<{ token: string | null }>
  clearBackupSession(): Promise<void>
  scheduleDailyBackup(): Promise<void>
  consumeBackupDue(): Promise<{ due: boolean }>
}

export interface BackupSessionStore {
  readonly isNative: boolean
  get(): Promise<string | null>
  save(token: string): Promise<void>
  clear(): Promise<void>
  scheduleDailyBackup(): Promise<void>
  consumeDailyBackupDue(): Promise<boolean>
}

const nativeVault = registerPlugin<NativeBackupVault>('BackupVault')
const browserDatabase =
  APP_ENVIRONMENT === 'test'
    ? 'sam-travels-backup-vault-test'
    : 'sam-travels-backup-vault'

function openVaultDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(browserDatabase, 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('secrets')) {
        request.result.createObjectStore('secrets')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Backup vault transaction aborted.'))
  })
}

class NativeBackupSessionStore implements BackupSessionStore {
  readonly isNative = true

  async get(): Promise<string | null> {
    return (await nativeVault.getBackupSession()).token
  }

  async save(token: string): Promise<void> {
    await nativeVault.saveBackupSession({ token })
  }

  async clear(): Promise<void> {
    await nativeVault.clearBackupSession()
  }

  async scheduleDailyBackup(): Promise<void> {
    await nativeVault.scheduleDailyBackup()
  }

  async consumeDailyBackupDue(): Promise<boolean> {
    return (await nativeVault.consumeBackupDue()).due
  }
}

class BrowserBackupSessionStore implements BackupSessionStore {
  readonly isNative = false

  async get(): Promise<string | null> {
    const db = await openVaultDatabase()
    try {
      const store = db.transaction('secrets', 'readonly').objectStore('secrets')
      const [key, sealed] = await Promise.all([
        this.read<CryptoKey>(store, 'key'),
        this.read<{ iv: number[]; cipher: ArrayBuffer }>(store, 'token'),
      ])
      if (!key || !sealed) return null
      try {
        return new TextDecoder().decode(
          await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: new Uint8Array(sealed.iv) },
            key,
            sealed.cipher,
          ),
        )
      } catch {
        return null
      }
    } finally {
      db.close()
    }
  }

  async save(token: string): Promise<void> {
    const db = await openVaultDatabase()
    try {
      const readStore = db.transaction('secrets', 'readonly').objectStore('secrets')
      let key = await this.read<CryptoKey>(readStore, 'key')
      key ??= await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
      )
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const cipher = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        new TextEncoder().encode(token),
      )
      const transaction = db.transaction('secrets', 'readwrite')
      transaction.objectStore('secrets').put(key, 'key')
      transaction.objectStore('secrets').put({ iv: [...iv], cipher }, 'token')
      await transactionComplete(transaction)
    } finally {
      db.close()
    }
  }

  async clear(): Promise<void> {
    const db = await openVaultDatabase()
    try {
      const transaction = db.transaction('secrets', 'readwrite')
      transaction.objectStore('secrets').clear()
      await transactionComplete(transaction)
    } finally {
      db.close()
    }
  }

  async scheduleDailyBackup(): Promise<void> {
    // Browser execution is opportunistic; the app resumes and checks online state.
  }

  async consumeDailyBackupDue(): Promise<boolean> {
    return false
  }

  private read<T>(
    store: IDBObjectStore,
    key: string,
  ): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      const request = store.get(key)
      request.onsuccess = () => resolve(request.result as T | undefined)
      request.onerror = () => reject(request.error)
    })
  }
}

export function createBackupSessionStore(): BackupSessionStore {
  return Capacitor.isNativePlatform()
    ? new NativeBackupSessionStore()
    : new BrowserBackupSessionStore()
}

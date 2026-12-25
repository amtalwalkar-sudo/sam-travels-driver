import type { DriverStateRepository } from '../../../application/ports'
import type { PersistenceFailure } from '../../../application/ports'
import type { WriteReceipt } from '../../../application/ports/WriteReceipt'
import type { OperationId } from '../../../application/shared/OperationId'
import type { EntityId } from '../../../domain/shared/EntityId'
import type { Shift } from '../../../domain/shift/Shift'

interface StoredOperation {
  operationId: string
  payload: string
  committedAt: string
}

const DATABASE_NAME = 'sam-travels-driver'
const DATABASE_VERSION = 1

/**
 * Browser-local source of truth. No network access is used by this repository.
 */
export class IndexedDbDriverStateRepository implements DriverStateRepository {
  private databasePromise: Promise<IDBDatabase> | null = null

  async getActiveShift(): Promise<Shift | null> {
    const database = await this.openDatabase()
    const transaction = database.transaction('shifts', 'readonly')
    const request = transaction
      .objectStore('shifts')
      .index('status')
      .get('active')
    return requestResult<Shift | undefined>(request).then(
      (shift) => shift ?? null,
    )
  }

  async getLatestCompletedShift(): Promise<Shift | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('shifts', 'readonly')
      .objectStore('shifts')
      .index('status')
      .getAll('completed')
    const shifts = await requestResult<Shift[]>(request)
    shifts.sort(
      (left, right) =>
        Date.parse(right.endedAt ?? '') - Date.parse(left.endedAt ?? ''),
    )
    return shifts[0] ?? null
  }

  async getShiftById(id: EntityId): Promise<Shift | null> {
    const database = await this.openDatabase()
    const request = database
      .transaction('shifts', 'readonly')
      .objectStore('shifts')
      .get(id)
    return requestResult<Shift | undefined>(request).then(
      (shift) => shift ?? null,
    )
  }

  async saveShift(
    shift: Shift,
    operationId: OperationId,
  ): Promise<WriteReceipt> {
    const database = await this.openDatabase()
    const transaction = database.transaction(
      ['shifts', 'operations'],
      'readwrite',
    )
    const shifts = transaction.objectStore('shifts')
    const operations = transaction.objectStore('operations')
    const payload = JSON.stringify(shift)
    const committedAt = new Date().toISOString()
    let receipt: WriteReceipt | null = null
    let failure: Error | null = null

    const operationRequest = operations.get(operationId)
    operationRequest.onsuccess = () => {
      const prior = operationRequest.result as StoredOperation | undefined
      if (prior) {
        if (prior.payload !== payload) {
          failure = new Error(
            'Operation ID was already used for a different command.',
          )
          transaction.abort()
          return
        }
        receipt = {
          operationId,
          committedAt: prior.committedAt,
          outcome: 'already-committed',
        }
        return
      }

      const existingRequest = shifts.get(shift.id)
      existingRequest.onsuccess = () => {
        const existing = existingRequest.result as Shift | undefined
        if (shift.status === 'active' && existing) {
          failure = new Error('A shift with this ID already exists.')
          transaction.abort()
          return
        }
        if (shift.status === 'completed' && existing?.status !== 'active') {
          failure = new Error('Only the active shift can be completed.')
          transaction.abort()
          return
        }

        const activeRequest = shifts.index('status').get('active')
        activeRequest.onsuccess = () => {
          const active = activeRequest.result as Shift | undefined
          if (shift.status === 'active' && active) {
            failure = new Error('A shift is already active.')
            transaction.abort()
            return
          }
          if (shift.status === 'completed' && active?.id !== shift.id) {
            failure = new Error('The shift is no longer active.')
            transaction.abort()
            return
          }

          shifts.put(shift)
          operations.add({
            operationId,
            payload,
            committedAt,
          } satisfies StoredOperation)
          receipt = { operationId, committedAt, outcome: 'committed' }
        }
      }
    }

    return new Promise<WriteReceipt>((resolve, reject) => {
      transaction.oncomplete = () => {
        if (receipt) {
          resolve(receipt)
        } else {
          reject(
            new Error('The local transaction completed without a receipt.'),
          )
        }
      }
      transaction.onabort = () => {
        reject(
          failure ??
            transaction.error ??
            new Error('Local transaction failed.'),
        )
      }
      transaction.onerror = () => {
        reject(transaction.error ?? new Error('Local transaction failed.'))
      }
    })
  }

  private openDatabase(): Promise<IDBDatabase> {
    if (this.databasePromise) return this.databasePromise
    this.databasePromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        const failure: PersistenceFailure = {
          code: 'unavailable',
          message: 'Browser local storage is unavailable in this environment.',
          retryable: false,
        }
        reject(failure)
        return
      }
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains('shifts')) {
          const shifts = database.createObjectStore('shifts', { keyPath: 'id' })
          shifts.createIndex('status', 'status', { unique: false })
        }
        if (!database.objectStoreNames.contains('operations')) {
          database.createObjectStore('operations', { keyPath: 'operationId' })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => {
        reject(request.error ?? new Error('Could not open local database.'))
      }
      request.onblocked = () => {
        reject(
          new Error('Database upgrade is blocked by another open app window.'),
        )
      }
    })
    return this.databasePromise
  }
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      reject(request.error ?? new Error('Local database request failed.'))
    }
  })
}

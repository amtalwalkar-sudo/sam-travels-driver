import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IndexedDbDriverStateRepository } from './IndexedDbDriverStateRepository'

function createStorage(): Storage {
  const values = new Map<string, string>()
  return {
    get length() {
      return values.size
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  }
}

describe('IndexedDB backup snapshot capture', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', new IDBFactory())
    vi.stubGlobal('localStorage', createStorage())
  })
  afterEach(() => vi.unstubAllGlobals())

  it(
    'retries database opening after a blocked upgrade instead of caching the rejection',
    async () => {
      const blockerRequest = indexedDB.open('sam-travels-driver', 1)
      const blocker = await new Promise<IDBDatabase>((resolve, reject) => {
        blockerRequest.onupgradeneeded = () => {
          blockerRequest.result.createObjectStore('legacy')
        }
        blockerRequest.onsuccess = () => resolve(blockerRequest.result)
        blockerRequest.onerror = () => reject(blockerRequest.error)
      })
      const repository = new IndexedDbDriverStateRepository()

      const firstAttempt = repository.getPendingLocationSnapshots(1)
      await expect(firstAttempt).rejects.toThrow('Database upgrade is blocked')
      blocker.close()

      await expect(repository.getPendingLocationSnapshots(1)).resolves.toEqual([])
    },
  )

  it(
    'captures all operational stores, idempotency receipts, drafts and pending work',
    async () => {
      const repository = new IndexedDbDriverStateRepository()
      await repository.getPendingLocationSnapshots(1)
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('sam-travels-driver')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(
          [
            'shifts',
            'operations',
            'trips',
            'cancellations',
            'corrections',
            'fuelEntries',
          ],
          'readwrite',
        )
        transaction.objectStore('shifts').put({ id: 'shift-1', status: 'active' })
        transaction.objectStore('operations').put({
          operationId: 'operation-1',
          payload: '{"shiftId":"shift-1"}',
          committedAt: '2026-12-29T00:00:00.000Z',
        })
        transaction.objectStore('trips').put({ id: 'trip-1', shiftId: 'shift-1' })
        transaction
          .objectStore('cancellations')
          .put({ id: 'cancel-1', shiftId: 'shift-1' })
        transaction.objectStore('corrections').put({ id: 'correction-1' })
        transaction
          .objectStore('fuelEntries')
          .put({ id: 'fuel-1', shiftId: 'shift-1' })
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      })
      database.close()

      localStorage.setItem(
        'sam-travels:fare-draft:shift-1:trip-1',
        JSON.stringify({ fareAmount: '500', tollAmount: '', parkingAmount: '' }),
      )
      localStorage.setItem(
        'sam-travels-driver:pending-fuel-write:v1',
        JSON.stringify({ eventAt: '2026-12-29T00:00:00.000Z' }),
      )

      const snapshot = await repository.capture()

      expect(snapshot.shifts?.records).toEqual([
        { id: 'shift-1', status: 'active' },
      ])
      expect(snapshot.trips?.records).toEqual([
        { id: 'trip-1', shiftId: 'shift-1' },
      ])
      expect(snapshot.cancellations?.records).toEqual([
        { id: 'cancel-1', shiftId: 'shift-1' },
      ])
      expect(snapshot['fuel-entries']?.records).toEqual([
        { id: 'fuel-1', shiftId: 'shift-1' },
      ])
      expect(snapshot.corrections?.records).toEqual([{ id: 'correction-1' }])
      expect(snapshot.operations?.records).toHaveLength(1)
      expect(snapshot.operations?.records[0]).toMatchObject({
        operationId: 'operation-1',
        committedAt: '2026-12-29T00:00:00.000Z',
      })
      expect(
        (snapshot.operations?.records[0] as { payloadSha256: string })
          .payloadSha256,
      ).toMatch(/^[a-f0-9]{64}$/)
      expect(snapshot['recoverable-drafts']?.records).toHaveLength(1)
      expect(snapshot['pending-commands']?.records).toHaveLength(1)
    })
    it('atomically replaces operational stores and restores browser recovery records', async () => {
      const repository = new IndexedDbDriverStateRepository()
      await repository.capture()
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('sam-travels-driver')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(['shifts'], 'readwrite')
        transaction
          .objectStore('shifts')
          .put({ id: 'old-shift', status: 'completed' })
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      })
      database.close()
      localStorage.setItem(
        'sam-travels:fare-draft:old-shift:old-trip',
        JSON.stringify({ fareAmount: '10' }),
      )

      await repository.replace({
        shifts: {
          schemaVersion: 1,
          records: [{ id: 'restored-shift', status: 'active' }],
        },
        trips: { schemaVersion: 1, records: [] },
        cancellations: { schemaVersion: 1, records: [] },
        'fuel-entries': { schemaVersion: 1, records: [] },
        corrections: { schemaVersion: 1, records: [] },
        operations: {
          schemaVersion: 1,
          records: [
            {
              operationId: 'restored-operation',
              payloadSha256: 'a'.repeat(64),
              committedAt: '2026-12-29T00:00:00.000Z',
            },
          ],
        },
        'recoverable-drafts': {
          schemaVersion: 1,
          records: [
            {
              key: 'sam-travels:cancellation-draft:restored-shift:pickup-1',
              value: JSON.stringify({
                cancellationType: 'passenger',
                feeAmount: '0',
              }),
            },
          ],
        },
        'pending-commands': {
          schemaVersion: 1,
          records: [
            {
              key: 'sam-travels-driver:pending-fuel-write:v1',
              value: JSON.stringify({ id: 'pending-fuel' }),
            },
          ],
        },
      })

      const snapshot = await repository.capture()
      expect(snapshot.shifts?.records).toEqual([
        { id: 'restored-shift', status: 'active' },
      ])
      expect(snapshot.operations?.records).toEqual([
        {
          operationId: 'restored-operation',
          payloadSha256: 'a'.repeat(64),
          committedAt: '2026-12-29T00:00:00.000Z',
        },
      ])
      expect(snapshot['recoverable-drafts']?.records).toEqual([
        {
          key: 'sam-travels:cancellation-draft:restored-shift:pickup-1',
          value: JSON.stringify({
            cancellationType: 'passenger',
            feeAmount: '0',
          }),
        },
      ])
      expect(snapshot['pending-commands']?.records).toEqual([
        {
          key: 'sam-travels-driver:pending-fuel-write:v1',
          value: JSON.stringify({ id: 'pending-fuel' }),
        },
      ])
    })
    it('reapplies the complete safety snapshot after an interrupted applying restore', async () => {
      const repository = new IndexedDbDriverStateRepository()
      await repository.initialize()
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('sam-travels-driver')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const emptyDataset = { schemaVersion: 1, records: [] }
      const safety = {
        shifts: {
          schemaVersion: 1,
          records: [{ id: 'safety-shift', status: 'active' }],
        },
        trips: emptyDataset,
        cancellations: emptyDataset,
        'fuel-entries': emptyDataset,
        corrections: emptyDataset,
        operations: emptyDataset,
        'recoverable-drafts': {
          schemaVersion: 1,
          records: [
            {
              key: 'sam-travels:fare-draft:safety-shift:safety-trip',
              value: JSON.stringify({ fareAmount: '78' }),
            },
          ],
        },
        'pending-commands': {
          schemaVersion: 1,
          records: [
            {
              key: 'sam-travels-driver:pending-fuel-write:v1',
              value: JSON.stringify({ id: 'safety-pending-fuel' }),
            },
          ],
        },
      }
      const incoming = {
        ...safety,
        shifts: {
          schemaVersion: 1,
          records: [{ id: 'incoming-shift', status: 'active' }],
        },
        'recoverable-drafts': emptyDataset,
        'pending-commands': emptyDataset,
      }
      const transaction = database.transaction(
        ['shifts', 'restoreJournal'],
        'readwrite',
      )
      transaction.objectStore('shifts').put({
        id: 'incoming-shift',
        status: 'active',
      })
      transaction.objectStore('restoreJournal').put({
        id: 'active',
        state: 'applying',
        safety,
        incoming,
        updatedAt: '2026-12-30T00:00:00.000Z',
      })
      await new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve()
        transaction.onerror = () => reject(transaction.error)
        transaction.onabort = () => reject(transaction.error)
      })
      database.close()
      localStorage.setItem(
        'sam-travels-driver:pending-fuel-write:v1',
        JSON.stringify({ id: 'incoming-pending-fuel' }),
      )

      const restarted = new IndexedDbDriverStateRepository()
      const recovered = await restarted.capture()

      expect(recovered.shifts?.records).toEqual([
        { id: 'safety-shift', status: 'active' },
      ])
      expect(recovered['recoverable-drafts']?.records).toEqual(
        safety['recoverable-drafts'].records,
      )
      expect(recovered['pending-commands']?.records).toEqual(
        safety['pending-commands'].records,
      )
      const verifyDatabase = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('sam-travels-driver')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const verifyTransaction = verifyDatabase.transaction(
        'restoreJournal',
        'readonly',
      )
      const journal = await new Promise<unknown>((resolve, reject) => {
        const request = verifyTransaction
          .objectStore('restoreJournal')
          .get('active')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      expect(journal).toBeUndefined()
      verifyDatabase.close()
    },
  )

  it('keeps incoming data when a committed journal survives restart', async () => {
    const repository = new IndexedDbDriverStateRepository()
    await repository.initialize()
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sam-travels-driver')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const transaction = database.transaction(
      ['shifts', 'restoreJournal'],
      'readwrite',
    )
    transaction.objectStore('shifts').put({
      id: 'committed-shift',
      status: 'active',
    })
    const emptyDataset = { schemaVersion: 1, records: [] }
    const incoming = {
      shifts: {
        schemaVersion: 1,
        records: [{ id: 'committed-shift', status: 'active' }],
      },
      trips: emptyDataset,
      cancellations: emptyDataset,
      'fuel-entries': emptyDataset,
      corrections: emptyDataset,
      operations: emptyDataset,
      'recoverable-drafts': emptyDataset,
      'pending-commands': emptyDataset,
    }
    transaction.objectStore('restoreJournal').put({
      id: 'active',
      state: 'committed',
      safety: incoming,
      incoming,
      updatedAt: '2026-12-29T00:00:00.000Z',
    })
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
    database.close()

    const restarted = new IndexedDbDriverStateRepository()
    const snapshot = await restarted.capture()

    expect(snapshot.shifts?.records).toEqual([
      { id: 'committed-shift', status: 'active' },
    ])
  })

  it('blocks startup when a previous restore is marked unrecoverable', async () => {
    const repository = new IndexedDbDriverStateRepository()
    await repository.initialize()
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('sam-travels-driver')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const transaction = database.transaction('restoreJournal', 'readwrite')
    transaction.objectStore('restoreJournal').put({
      id: 'active',
      state: 'recovery-failed',
      safety: {},
      incoming: {},
      updatedAt: '2026-12-29T00:00:00.000Z',
    })
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
    database.close()

    await expect(
      new IndexedDbDriverStateRepository().capture(),
    ).rejects.toThrow('Previous restore recovery failed')
  })
})

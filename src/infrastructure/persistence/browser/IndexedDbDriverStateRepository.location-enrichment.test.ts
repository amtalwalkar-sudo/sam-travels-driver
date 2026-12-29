import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { GeoLocationSnapshot } from '../../../domain/shared/GeoLocation'
import { IndexedDbDriverStateRepository } from './IndexedDbDriverStateRepository'

const databaseName = 'sam-travels-driver'

function snapshot(id: string, latitude: number): GeoLocationSnapshot {
  return {
    id,
    latitude,
    longitude: 72.8777,
    accuracyMeters: 12,
    capturedAt: '2026-12-26T06:00:00.000+05:30',
    addressStatus: 'pending',
  }
}

function deleteDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('IndexedDB deletion was blocked.'))
  })
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function putRecords(): Promise<void> {
  const database = await openDatabase()
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(
      ['shifts', 'trips', 'cancellations', 'fuelEntries'],
      'readwrite',
    )
    transaction.objectStore('shifts').put({
      id: 'shift-1',
      startLocation: snapshot('shared-snapshot', 19.076),
      endLocation: snapshot('shift-end', 19.08),
    })
    transaction.objectStore('trips').put({
      id: 'trip-1',
      locationSnapshots: {
        pickup: snapshot('shared-snapshot', 19.076),
        rideStarted: snapshot('trip-start', 19.09),
      },
    })
    transaction.objectStore('cancellations').put({
      id: 'cancellation-1',
      location: snapshot('cancel-location', 19.1),
    })
    transaction.objectStore('fuelEntries').put({
      id: 'fuel-1',
      location: snapshot('fuel-location', 19.11),
    })
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
  database.close()
}

describe('IndexedDbDriverStateRepository location enrichment', () => {
  beforeEach(deleteDatabase)
  afterEach(deleteDatabase)

  it('finds bounded unique pending snapshots across all record types', async () => {
    const repository = new IndexedDbDriverStateRepository()
    await repository.getPendingLocationSnapshots(1)
    await putRecords()

    const firstBatch = await repository.getPendingLocationSnapshots(3)
    const remaining = await repository.getPendingLocationSnapshots(10, [
      'shared-snapshot',
    ])

    expect(firstBatch).toHaveLength(3)
    expect(new Set(firstBatch.map((item) => item.id)).size).toBe(3)
    expect(remaining.map((item) => item.id)).toEqual([
      'shift-end',
      'trip-start',
      'cancel-location',
      'fuel-location',
    ])
  })

  it('updates only the exact snapshot and every reference to that snapshot ID', async () => {
    const repository = new IndexedDbDriverStateRepository()
    await repository.getPendingLocationSnapshots(1)
    await putRecords()

    const address = {
      primaryAddress: 'LBS Marg',
      secondaryAddress: 'Ghatkopar West, Mumbai',
    }
    expect(
      await repository.updateLocationSnapshotAddress('shared-snapshot', address),
    ).toBe(true)
    expect(
      await repository.updateLocationSnapshotAddress('shared-snapshot', address),
    ).toBe(false)

    const database = await openDatabase()
    const transaction = database.transaction(
      ['shifts', 'trips', 'fuelEntries'],
      'readonly',
    )
    const [shift, trip, fuel] = await Promise.all([
      requestValue(transaction.objectStore('shifts').get('shift-1')),
      requestValue(transaction.objectStore('trips').get('trip-1')),
      requestValue(transaction.objectStore('fuelEntries').get('fuel-1')),
    ])
    database.close()

    expect(shift.startLocation).toMatchObject({
      id: 'shared-snapshot',
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      addressStatus: 'resolved',
      address,
    })
    expect(trip.locationSnapshots.pickup.address).toEqual(address)
    expect(trip.locationSnapshots.rideStarted.addressStatus).toBe('pending')
    expect(shift.endLocation.addressStatus).toBe('pending')
    expect(fuel.location.addressStatus).toBe('pending')
  })
})

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GeoLocationSnapshot } from '../../../domain/shared/GeoLocation'
import {
  IndexedDbDriverStateRepository,
} from './IndexedDbDriverStateRepository'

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
        pickup: snapshot('trip-pickup', 19.076),
        rideStarted: snapshot('trip-start', 19.09),
      },
    })
    transaction.objectStore('cancellations').put({
      id: 'cancellation-1',
      location: snapshot('cancel-location', 19.1),
      pickupLocation: snapshot('cancel-pickup', 19.12),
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
  beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
  afterEach(() => vi.unstubAllGlobals())

  it('finds unique pending snapshots across record types', async () => {
    const repository = new IndexedDbDriverStateRepository()
    await repository.getPendingLocationSnapshots(1)
    await putRecords()

    const pending = await repository.getPendingLocationSnapshots(10)

    expect(pending.map((item) => item.id)).toEqual([
      'shared-snapshot',
      'shift-end',
      'trip-pickup',
      'trip-start',
      'cancel-location',
      'cancel-pickup',
      'fuel-location',
    ])
    expect(
      await repository.getPendingLocationSnapshots(10, ['shared-snapshot']),
    ).toHaveLength(6)
  })

  it('updates one snapshot without changing independent captures', async () => {
    const repository = new IndexedDbDriverStateRepository()
    await repository.getPendingLocationSnapshots(1)
    await putRecords()

    const address = {
      primaryAddress: 'LBS Marg',
      secondaryAddress: 'Ghatkopar West, Mumbai',
    }
    expect(
      await repository.updateLocationSnapshotAddress(
        'shared-snapshot',
        address,
      ),
    ).toBe(true)
    expect(
      await repository.updateLocationSnapshotAddress(
        'shared-snapshot',
        address,
      ),
    ).toBe(false)

    const database = await openDatabase()
    const transaction = database.transaction(
      ['shifts', 'trips', 'cancellations', 'fuelEntries'],
      'readonly',
    )
    const [shift, trip, cancellation, fuel] = await Promise.all([
      requestValue(transaction.objectStore('shifts').get('shift-1')),
      requestValue(transaction.objectStore('trips').get('trip-1')),
      requestValue(
        transaction.objectStore('cancellations').get('cancellation-1'),
      ),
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
    expect(trip.locationSnapshots.pickup.addressStatus).toBe('pending')
    expect(trip.locationSnapshots.rideStarted.addressStatus).toBe('pending')
    expect(cancellation.pickupLocation.addressStatus).toBe('pending')
    expect(cancellation.location.addressStatus).toBe('pending')
    expect(shift.endLocation.addressStatus).toBe('pending')
    expect(fuel.location.addressStatus).toBe('pending')

    expect(
      await repository.updateLocationSnapshotAddress('cancel-pickup', address),
    ).toBe(true)
    const refreshed = await openDatabase()
    const cancellationTransaction = refreshed.transaction(
      ['cancellations'],
      'readonly',
    )
    const savedCancellation = await requestValue(
      cancellationTransaction
        .objectStore('cancellations')
        .get('cancellation-1'),
    )
    refreshed.close()
    expect(savedCancellation.pickupLocation).toMatchObject({
      id: 'cancel-pickup',
      addressStatus: 'resolved',
      address,
    })
  })
})

function requestValue<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

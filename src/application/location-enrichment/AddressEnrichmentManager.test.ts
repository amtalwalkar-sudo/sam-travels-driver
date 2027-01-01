import { describe, expect, it, vi } from 'vitest'
import type { LocationEnrichmentRepository } from '../ports/LocationEnrichmentRepository'
import {
  ReverseGeocodingUnavailableError,
  type ReverseGeocodingProvider,
} from '../ports/ReverseGeocodingProvider'
import type {
  GeoLocationAddress,
  GeoLocationSnapshot,
} from '../../domain/shared/GeoLocation'
import { AddressEnrichmentManager } from './AddressEnrichmentManager'

function snapshot(id: string): GeoLocationSnapshot {
  return {
    id,
    latitude: 19.076,
    longitude: 72.8777,
    accuracyMeters: 12,
    capturedAt: '2026-12-26T06:00:00.000+05:30',
    addressStatus: 'pending',
  }
}

function repositoryFor(snapshots: GeoLocationSnapshot[]) {
  const repository: LocationEnrichmentRepository = {
    getPendingLocationSnapshots: vi.fn(async (limit, excluded = []) =>
      snapshots
        .filter(
          (item) =>
            item.id &&
            item.addressStatus === 'pending' &&
            !excluded.includes(item.id),
        )
        .slice(0, limit),
    ),
    updateLocationSnapshotAddress: vi.fn(async (id: string) => {
      const item = snapshots.find((entry) => entry.id === id)
      if (!item) return false
      item.addressStatus = 'resolved'
      return true
    }),
    updateLocationSnapshotStatus: vi.fn(
      async (id: string, status: 'not-found' | 'invalid') => {
        const item = snapshots.find((entry) => entry.id === id)
        if (!item) return false
        item.addressStatus = status
        return true
      },
    ),
  }
  return repository
}

const address = {
  primaryAddress: 'LBS Marg',
  secondaryAddress: 'Ghatkopar West, Mumbai',
}

describe('AddressEnrichmentManager', () => {
  it('processes bounded batches with no more than three concurrent requests', async () => {
    const snapshots = Array.from({ length: 18 }, (_, index) =>
      snapshot(`snapshot-${index}`),
    )
    const repository = repositoryFor(snapshots)
    let active = 0
    let maximumActive = 0
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(async () => {
        active += 1
        maximumActive = Math.max(maximumActive, active)
        await Promise.resolve()
        active -= 1
        return address
      }),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(provider.reverseGeocode).toHaveBeenCalledTimes(18)
    expect(maximumActive).toBeLessThanOrEqual(3)
    expect(repository.updateLocationSnapshotAddress).toHaveBeenCalledTimes(18)
  })

  it('does not immediately retry a failed snapshot within the same trigger', async () => {
    const snapshots = [
      snapshot('failed'),
      snapshot('resolved-1'),
      snapshot('resolved-2'),
    ]
    const repository = repositoryFor(snapshots)
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(async (location: GeoLocationSnapshot) => {
        if (location.id === 'failed')
          throw new Error('Malformed provider response')
        return address
      }),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(provider.reverseGeocode).toHaveBeenCalledTimes(3)
    expect(
      vi
        .mocked(provider.reverseGeocode)
        .mock.calls.filter(([location]) => location.id === 'failed'),
    ).toHaveLength(1)
    expect(repository.updateLocationSnapshotAddress).toHaveBeenCalledTimes(2)
  })

  it('stops the current trigger when the provider is unreachable', async () => {
    const snapshots = Array.from({ length: 8 }, (_, index) =>
      snapshot(`snapshot-${index}`),
    )
    const repository = repositoryFor(snapshots)
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(async (location: GeoLocationSnapshot) => {
        if (location.id === 'snapshot-0') {
          throw new ReverseGeocodingUnavailableError('offline')
        }
        return address
      }),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(provider.reverseGeocode).toHaveBeenCalledTimes(3)
  })

  it('classifies a genuine no-address result so it is not retried forever', async () => {
    const snapshots = [snapshot('no-address')]
    const repository = repositoryFor(snapshots)
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(async () => null),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()
    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(provider.reverseGeocode).toHaveBeenCalledOnce()
    expect(repository.updateLocationSnapshotStatus).toHaveBeenCalledWith(
      'no-address',
      'not-found',
    )
    expect(snapshots[0]?.addressStatus).toBe('not-found')
  })

  it('classifies invalid coordinates instead of leaving them pending', async () => {
    const invalid = { ...snapshot('invalid'), latitude: 91 }
    const snapshots = [invalid]
    const repository = repositoryFor(snapshots)
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(async () => address),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()
    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(provider.reverseGeocode).not.toHaveBeenCalled()
    expect(repository.updateLocationSnapshotStatus).toHaveBeenCalledWith(
      'invalid',
      'invalid',
    )
    expect(invalid.addressStatus).toBe('invalid')
  })

  it('processes every pending snapshot even when the queue exceeds 60', async () => {
    const snapshots = Array.from({ length: 137 }, (_, index) =>
      snapshot(`snapshot-${index}`),
    )
    const repository = repositoryFor(snapshots)
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(async () => address),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(provider.reverseGeocode).toHaveBeenCalledTimes(137)
    expect(repository.updateLocationSnapshotAddress).toHaveBeenCalledTimes(137)
    expect(snapshots.every((item) => item.addressStatus === 'resolved')).toBe(
      true,
    )
  })

  it('shares an in-flight run when multiple triggers arrive together', async () => {
    const repository = repositoryFor([snapshot('one')])
    let release: ((value: GeoLocationAddress | null) => void) | undefined
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(
        () =>
          new Promise<GeoLocationAddress | null>((resolve) => {
            release = resolve
          }),
      ),
    }
    const manager = new AddressEnrichmentManager(repository, provider)

    const first = manager.processPending()
    const second = manager.processPending()
    await Promise.resolve()
    expect(provider.reverseGeocode).toHaveBeenCalledTimes(1)
    release?.(address)
    await Promise.all([first, second])
    expect(repository.updateLocationSnapshotAddress).toHaveBeenCalledOnce()
  })

  it('does nothing until the provider has been configured', async () => {
    const repository = repositoryFor([snapshot('one')])
    const provider: ReverseGeocodingProvider = {
      isConfigured: false,
      reverseGeocode: vi.fn(async () => address),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(repository.getPendingLocationSnapshots).not.toHaveBeenCalled()
    expect(provider.reverseGeocode).not.toHaveBeenCalled()
  })

  it('does not update a snapshot that no longer exists', async () => {
    const repository = repositoryFor([snapshot('deleted')])
    vi.mocked(repository.updateLocationSnapshotAddress).mockResolvedValue(false)
    const provider: ReverseGeocodingProvider = {
      isConfigured: true,
      reverseGeocode: vi.fn(async () => address),
    }

    await new AddressEnrichmentManager(repository, provider).processPending()

    expect(repository.updateLocationSnapshotAddress).toHaveBeenCalledWith(
      'deleted',
      address,
    )
  })
})

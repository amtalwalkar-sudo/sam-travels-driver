import type { LocationEnrichmentRepository } from '../ports/LocationEnrichmentRepository'
import {
  ReverseGeocodingUnavailableError,
  type ReverseGeocodingProvider,
} from '../ports/ReverseGeocodingProvider'
import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'

const BATCH_SIZE = 12
const CONCURRENCY = 3

type EnrichmentOutcome = 'resolved' | 'no-result' | 'failed' | 'unavailable'

/** Enriches persisted GPS snapshots without participating in business writes. */
export class AddressEnrichmentManager {
  private processing: Promise<void> | null = null

  constructor(
    private readonly repository: LocationEnrichmentRepository,
    private readonly provider: ReverseGeocodingProvider,
    private readonly onAddressUpdated: () => void = () => undefined,
  ) {}

  processPending(): Promise<void> {
    if (!this.provider.isConfigured) return Promise.resolve()
    if (this.processing) return this.processing

    const task = this.processBatches().catch(() => undefined)
    this.processing = task
    void task.finally(() => {
      if (this.processing === task) this.processing = null
    })
    return task
  }

  private async processBatches(): Promise<void> {
    const attempted = new Set<string>()
    while (true) {
      const snapshots = await this.repository.getPendingLocationSnapshots(
        BATCH_SIZE,
        [...attempted],
      )
      const pending = snapshots.filter(
        (snapshot): snapshot is GeoLocationSnapshot & { id: string } =>
          Boolean(snapshot.id) && snapshot.addressStatus === 'pending',
      )
      if (pending.length === 0) return
      pending.forEach((snapshot) => attempted.add(snapshot.id))
      const valid: Array<GeoLocationSnapshot & { id: string }> = []
      for (const snapshot of pending) {
        if (
          Number.isFinite(snapshot.latitude) &&
          snapshot.latitude >= -90 &&
          snapshot.latitude <= 90 &&
          Number.isFinite(snapshot.longitude) &&
          snapshot.longitude >= -180 &&
          snapshot.longitude <= 180
        ) {
          valid.push(snapshot)
        } else {
          await this.repository.updateLocationSnapshotStatus(
            snapshot.id,
            'invalid',
          )
        }
      }

      for (let offset = 0; offset < valid.length; offset += CONCURRENCY) {
        const concurrentBatch = valid.slice(offset, offset + CONCURRENCY)
        const outcomes = await Promise.all(
          concurrentBatch.map((snapshot) => this.enrich(snapshot)),
        )
        // A disconnected provider, quota limit, or provider outage is shared
        // by the remaining requests. Stop this trigger; a later external
        // connectivity/lifecycle/capture event can try again.
        if (outcomes.includes('unavailable')) return
      }
    }
  }

  private async enrich(
    snapshot: GeoLocationSnapshot & { id: string },
  ): Promise<EnrichmentOutcome> {
    try {
      const address = await this.provider.reverseGeocode(snapshot)
      if (!address) {
        const classified = await this.repository.updateLocationSnapshotStatus(
          snapshot.id,
          'not-found',
        )
        return classified ? 'no-result' : 'failed'
      }

      const updated = await this.repository.updateLocationSnapshotAddress(
        snapshot.id,
        address,
      )
      if (!updated) return 'failed'

      try {
        this.onAddressUpdated()
      } catch {
        // The address is already durable; a UI notification must not undo it.
      }
      return 'resolved'
    } catch (error) {
      return error instanceof ReverseGeocodingUnavailableError
        ? 'unavailable'
        : 'failed'
    }
  }
}

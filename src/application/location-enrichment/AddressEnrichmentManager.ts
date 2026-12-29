import type { LocationEnrichmentRepository } from '../ports/LocationEnrichmentRepository'
import {
  ReverseGeocodingUnavailableError,
  type ReverseGeocodingProvider,
} from '../ports/ReverseGeocodingProvider'
import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'

const MAX_SNAPSHOTS_PER_TRIGGER = 60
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
    let attemptedCount = 0

    while (attemptedCount < MAX_SNAPSHOTS_PER_TRIGGER) {
      const limit = Math.min(
        BATCH_SIZE,
        MAX_SNAPSHOTS_PER_TRIGGER - attemptedCount,
      )
      const snapshots = await this.repository.getPendingLocationSnapshots(
        limit,
        [...attempted],
      )
      const pending = snapshots.filter(
        (snapshot): snapshot is GeoLocationSnapshot & { id: string } =>
          Boolean(snapshot.id) && snapshot.addressStatus === 'pending',
      )
      if (pending.length === 0) return
      pending.forEach((snapshot) => attempted.add(snapshot.id))
      attemptedCount += pending.length

      const batch = pending.filter(
        (snapshot) =>
          Number.isFinite(snapshot.latitude) &&
          snapshot.latitude >= -90 &&
          snapshot.latitude <= 90 &&
          Number.isFinite(snapshot.longitude) &&
          snapshot.longitude >= -180 &&
          snapshot.longitude <= 180,
      )
      if (batch.length === 0) continue

      for (let offset = 0; offset < batch.length; offset += CONCURRENCY) {
        const concurrentBatch = batch.slice(offset, offset + CONCURRENCY)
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
      if (!address) return 'no-result'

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

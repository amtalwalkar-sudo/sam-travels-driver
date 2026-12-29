import type {
  GeoLocationAddress,
  GeoLocationSnapshot,
} from '../../domain/shared/GeoLocation'

/** Narrow local persistence capability for secondary GPS address enrichment. */
export interface LocationEnrichmentRepository {
  getPendingLocationSnapshots(
    limit: number,
    excludeSnapshotIds?: readonly string[],
  ): Promise<GeoLocationSnapshot[]>

  /** Returns false if the originating snapshot no longer exists. */
  updateLocationSnapshotAddress(
    snapshotId: string,
    address: GeoLocationAddress,
  ): Promise<boolean>
}

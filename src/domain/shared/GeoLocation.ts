import { createEntityId } from './EntityId'

export interface GeoLocationAttribution {
  label: string
  url?: string
}

export interface GeoLocationAddress {
  primaryAddress: string
  secondaryAddress: string
  formattedAddress?: string
  /** Distance from the GPS point to the matched provider result, when supplied. */
  matchDistanceMeters?: number
  /** Provider/source attribution travels with the stored address, not the UI. */
  attribution?: GeoLocationAttribution[]
}

/** Raw, one-time coordinates supplied by a platform capture adapter. */
export interface GeoLocationCapture {
  latitude: number
  longitude: number
  accuracyMeters: number | null
  capturedAt: string
}

/** Shape emitted by the canonical factory before it is persisted. */
export interface PendingGeoLocationSnapshot extends GeoLocationSnapshot {
  id: string
  addressStatus: 'pending'
}

export interface GeoLocationSnapshot {
  /** Stable identity for newly captured snapshots; absent on legacy records. */
  id?: string
  latitude: number
  longitude: number
  accuracyMeters: number | null
  capturedAt: string
  /** Absent on legacy records; new snapshots begin pending. */
  addressStatus?: 'pending' | 'resolved' | 'not-found' | 'invalid'
  address?: GeoLocationAddress
}

/**
 * The single identity/shape boundary for every platform's fresh GPS capture.
 * A pre-canonicalized PWA snapshot is returned unchanged; a native raw capture
 * receives exactly one ID here. No coordinate/time matching or merging occurs.
 */
export function canonicalizeGeoLocationCapture(
  capture: GeoLocationCapture | GeoLocationSnapshot | null | undefined,
): PendingGeoLocationSnapshot | null {
  if (!capture) return null

  if ('id' in capture && typeof capture.id === 'string' && capture.id.trim()) {
    if (capture.addressStatus !== 'pending') return null
    if (!isValidCapture(capture)) return null
    return capture as PendingGeoLocationSnapshot
  }

  if (!isValidCapture(capture)) return null
  return {
    ...capture,
    id: createEntityId(),
    addressStatus: 'pending',
  }
}

function isValidCapture(
  capture: GeoLocationCapture | GeoLocationSnapshot,
): boolean {
  const capturedAt = Date.parse(capture.capturedAt)
  return (
    Number.isFinite(capture.latitude) &&
    capture.latitude >= -90 &&
    capture.latitude <= 90 &&
    Number.isFinite(capture.longitude) &&
    capture.longitude >= -180 &&
    capture.longitude <= 180 &&
    (capture.accuracyMeters === null ||
      (Number.isFinite(capture.accuracyMeters) &&
        capture.accuracyMeters >= 0)) &&
    Number.isFinite(capturedAt)
  )
}

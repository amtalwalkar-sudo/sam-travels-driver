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

/** Shape emitted by every new capture adapter before it is persisted. */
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
  addressStatus?: 'pending' | 'resolved'
  address?: GeoLocationAddress
}

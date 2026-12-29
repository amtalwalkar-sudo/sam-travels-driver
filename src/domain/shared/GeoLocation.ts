export interface GeoLocationAddress {
  primaryAddress: string
  secondaryAddress: string
  formattedAddress?: string
  /** Distance from the GPS point to the matched provider result, when supplied. */
  matchDistanceMeters?: number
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

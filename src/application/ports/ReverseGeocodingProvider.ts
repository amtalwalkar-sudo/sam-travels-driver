import type {
  GeoLocationAddress,
  GeoLocationSnapshot,
} from '../../domain/shared/GeoLocation'

export interface ReverseGeocodingProvider {
  readonly isConfigured: boolean
  reverseGeocode(
    snapshot: GeoLocationSnapshot,
  ): Promise<GeoLocationAddress | null>
}

export class ReverseGeocodingUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ReverseGeocodingUnavailableError'
  }
}

import type { ReverseGeocodingProvider } from '../../application/ports/ReverseGeocodingProvider'
import { ReverseGeocodingUnavailableError } from '../../application/ports/ReverseGeocodingProvider'
import type {
  GeoLocationAddress,
  GeoLocationSnapshot,
} from '../../domain/shared/GeoLocation'

interface GeoapifyAddressResult {
  name?: string
  address_line1?: string
  address_line2?: string
  street?: string
  suburb?: string
  neighbourhood?: string
  district?: string
  city_district?: string
  city?: string
  state?: string
  formatted?: string
  distance?: number
}

interface GeoapifyResponse {
  results?: GeoapifyAddressResult[]
}

function clean(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function uniqueParts(parts: Array<string | null>): string[] {
  const values: string[] = []
  const seen = new Set<string>()
  for (const part of parts) {
    if (!part) continue
    const key = part.toLocaleLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    values.push(part)
  }
  return values
}

export function normalizeGeoapifyAddress(
  result: GeoapifyAddressResult,
): GeoLocationAddress | null {
  const primary = uniqueParts([
    clean(result.address_line1),
    clean(result.street),
    clean(result.name),
    clean(result.suburb),
    clean(result.district),
    clean(result.city),
  ])[0]
  if (!primary) return null

  const locality =
    clean(result.neighbourhood) ??
    clean(result.suburb) ??
    clean(result.city_district) ??
    clean(result.district)
  const city =
    clean(result.city) ?? clean(result.district) ?? clean(result.state)
  const secondaryParts = uniqueParts([locality, city]).filter(
    (part) => part.toLocaleLowerCase() !== primary.toLocaleLowerCase(),
  )

  const address: GeoLocationAddress = {
    primaryAddress: primary,
    secondaryAddress: secondaryParts.slice(0, 2).join(', '),
    attribution: [
      { label: 'Powered by Geoapify', url: 'https://www.geoapify.com/' },
      {
        label: '© OpenStreetMap contributors',
        url: 'https://www.openstreetmap.org/copyright',
      },
    ],
  }
  const formattedAddress = clean(result.formatted)
  if (formattedAddress) address.formattedAddress = formattedAddress
  if (Number.isFinite(result.distance) && (result.distance ?? 0) >= 0) {
    address.matchDistanceMeters = result.distance
  }
  return address
}

/** Initial provider adapter. No caller outside this file knows Geoapify's API. */
export class GeoapifyReverseGeocodingProvider
  implements ReverseGeocodingProvider
{
  constructor(private readonly apiKey: string) {}

  get isConfigured(): boolean {
    return this.apiKey.trim().length > 0
  }

  async reverseGeocode(
    snapshot: GeoLocationSnapshot,
  ): Promise<GeoLocationAddress | null> {
    if (!this.isConfigured) return null
    if (
      !Number.isFinite(snapshot.latitude) ||
      snapshot.latitude < -90 ||
      snapshot.latitude > 90 ||
      !Number.isFinite(snapshot.longitude) ||
      snapshot.longitude < -180 ||
      snapshot.longitude > 180
    ) {
      return null
    }

    const url = new URL('https://api.geoapify.com/v1/geocode/reverse')
    url.searchParams.set('lat', String(snapshot.latitude))
    url.searchParams.set('lon', String(snapshot.longitude))
    url.searchParams.set('format', 'json')
    url.searchParams.set('limit', '1')
    url.searchParams.set('lang', 'en')
    url.searchParams.set('apiKey', this.apiKey)

    let response: Response
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    } catch {
      throw new ReverseGeocodingUnavailableError(
        'The reverse-geocoding service could not be reached.',
      )
    }

    if (!response.ok) {
      if (
        response.status === 401 ||
        response.status === 403 ||
        response.status === 429 ||
        response.status >= 500
      ) {
        throw new ReverseGeocodingUnavailableError(
          `Geoapify returned HTTP ${response.status}.`,
        )
      }
      throw new Error(
        `Geoapify rejected the location: HTTP ${response.status}.`,
      )
    }

    let payload: GeoapifyResponse
    try {
      payload = (await response.json()) as GeoapifyResponse
    } catch {
      throw new Error('The geocoding response was not valid JSON.')
    }

    const result = payload.results?.[0]
    return result ? normalizeGeoapifyAddress(result) : null
  }
}

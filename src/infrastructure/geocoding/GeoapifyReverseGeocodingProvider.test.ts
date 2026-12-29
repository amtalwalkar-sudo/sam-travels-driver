import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  GeoapifyReverseGeocodingProvider,
  normalizeGeoapifyAddress,
} from './GeoapifyReverseGeocodingProvider'

afterEach(() => {
  vi.unstubAllGlobals()
})

const snapshot = {
  id: 'snapshot-1',
  latitude: 19.076,
  longitude: 72.8777,
  accuracyMeters: 12,
  capturedAt: '2026-12-26T06:00:00.000+05:30',
  addressStatus: 'pending' as const,
}

describe('GeoapifyReverseGeocodingProvider', () => {
  it('normalizes a road, locality, city and optional full address', () => {
    expect(
      normalizeGeoapifyAddress({
        address_line1: 'LBS Marg',
        neighbourhood: 'Ghatkopar West',
        suburb: 'Ghatkopar West',
        city: 'Mumbai',
        formatted: 'LBS Marg, Ghatkopar West, Mumbai, Maharashtra, India',
        distance: 14,
      }),
    ).toEqual({
      primaryAddress: 'LBS Marg',
      secondaryAddress: 'Ghatkopar West, Mumbai',
      formattedAddress:
        'LBS Marg, Ghatkopar West, Mumbai, Maharashtra, India',
      matchDistanceMeters: 14,
      attribution: [
        { label: 'Powered by Geoapify', url: 'https://www.geoapify.com/' },
        {
          label: '© OpenStreetMap contributors',
          url: 'https://www.openstreetmap.org/copyright',
        },
      ],
    })
  })

  it('calls only the reverse-geocoding endpoint with the required coordinates', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        results: [
          {
            address_line1: 'LBS Marg',
            suburb: 'Ghatkopar West',
            city: 'Mumbai',
            formatted: 'LBS Marg, Ghatkopar West, Mumbai',
          },
        ],
      }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const provider = new GeoapifyReverseGeocodingProvider('test-key')

    await expect(provider.reverseGeocode(snapshot)).resolves.toMatchObject({
      primaryAddress: 'LBS Marg',
      secondaryAddress: 'Ghatkopar West, Mumbai',
    })

    const [url] = fetchMock.mock.calls[0] as unknown as [URL]
    expect(String(url)).toContain('/v1/geocode/reverse')
    expect(url.searchParams.get('lat')).toBe('19.076')
    expect(url.searchParams.get('lon')).toBe('72.8777')
    expect(url.searchParams.get('format')).toBe('json')
    expect(url.searchParams.get('apiKey')).toBe('test-key')
  })

  it('returns no result without inventing an address', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ results: [] }),
      })),
    )
    const provider = new GeoapifyReverseGeocodingProvider('test-key')
    await expect(provider.reverseGeocode(snapshot)).resolves.toBeNull()
  })

  it('rejects invalid coordinates without making a request', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const provider = new GeoapifyReverseGeocodingProvider('test-key')
    await expect(
      provider.reverseGeocode({ ...snapshot, latitude: 91 }),
    ).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('treats quota and provider outages as service-unavailable conditions', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 429 })),
    )
    const provider = new GeoapifyReverseGeocodingProvider('test-key')
    await expect(provider.reverseGeocode(snapshot)).rejects.toThrow(
      'HTTP 429',
    )
  })
})

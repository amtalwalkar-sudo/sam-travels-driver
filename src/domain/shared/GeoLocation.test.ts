import { describe, expect, it } from 'vitest'
import {
  canonicalizeGeoLocationCapture,
  type PendingGeoLocationSnapshot,
} from './GeoLocation'

const capture = {
  latitude: 19.076,
  longitude: 72.8777,
  accuracyMeters: 12,
  capturedAt: '2026-12-26T11:30:00.000+05:30',
}

describe('canonical GPS snapshot identity', () => {
  it('converts a raw platform capture into the canonical pending shape', () => {
    expect(canonicalizeGeoLocationCapture(capture)).toMatchObject({
      id: expect.any(String),
      addressStatus: 'pending',
      ...capture,
    })
  })

  it('keeps two actual captures independent even with identical coordinates and time', () => {
    const first = canonicalizeGeoLocationCapture(capture)
    const second = canonicalizeGeoLocationCapture(capture)

    expect(first?.id).toEqual(expect.any(String))
    expect(second?.id).toEqual(expect.any(String))
    expect(second?.id).not.toBe(first?.id)
  })

  it('preserves an already assigned identity instead of creating a competing one', () => {
    const snapshot: PendingGeoLocationSnapshot = {
      ...capture,
      id: 'capture-identity',
      addressStatus: 'pending',
    }

    expect(canonicalizeGeoLocationCapture(snapshot)).toBe(snapshot)
  })

  it('rejects invalid coordinates, timestamps, and accuracy', () => {
    expect(
      canonicalizeGeoLocationCapture({ ...capture, latitude: 91 }),
    ).toBeNull()
    expect(
      canonicalizeGeoLocationCapture({ ...capture, longitude: 181 }),
    ).toBeNull()
    expect(
      canonicalizeGeoLocationCapture({ ...capture, capturedAt: 'invalid' }),
    ).toBeNull()
    expect(
      canonicalizeGeoLocationCapture({ ...capture, accuracyMeters: -1 }),
    ).toBeNull()
  })

  it('allows unavailable accuracy while retaining the same canonical shape', () => {
    expect(
      canonicalizeGeoLocationCapture({ ...capture, accuracyMeters: null }),
    ).toMatchObject({
      id: expect.any(String),
      addressStatus: 'pending',
      accuracyMeters: null,
    })
  })
})

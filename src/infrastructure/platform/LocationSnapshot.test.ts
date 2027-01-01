import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  captureLocationSnapshot,
  getLatestLocationSnapshot,
  startLocationSnapshotPolling,
} from './LocationSnapshot'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function makePosition(
  timestamp: number,
  latitude = 19.076,
  longitude = 72.8777,
  accuracy = 12,
): GeolocationPosition {
  return {
    coords: {
      latitude,
      longitude,
      accuracy,
    } as GeolocationCoordinates,
    timestamp,
  } as GeolocationPosition
}

function stubGeolocation(
  getCurrentPosition: Geolocation['getCurrentPosition'],
) {
  vi.stubGlobal('navigator', {
    geolocation: { getCurrentPosition },
  } as unknown as Navigator)
}

function locationError(code: number): GeolocationPositionError {
  return {
    code,
    message: code === 1 ? 'Permission denied' : 'Provider unavailable',
    PERMISSION_DENIED: 1,
    POSITION_UNAVAILABLE: 2,
    TIMEOUT: 3,
  } as GeolocationPositionError
}

describe('captureLocationSnapshot', () => {
  it('returns a point-in-time snapshot when geolocation succeeds', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T06:00:10.000Z'))
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success(makePosition(Date.parse('2026-12-26T06:00:00.000Z')))
    })
    stubGeolocation(getCurrentPosition)

    await expect(captureLocationSnapshot()).resolves.toMatchObject({
      id: expect.any(String),
      addressStatus: 'pending',
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      capturedAt: '2026-12-26T11:30:00.000+05:30',
    })
    expect(getCurrentPosition).toHaveBeenCalledOnce()
    expect(getCurrentPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 4_000 },
    )
  })

  it('keeps separate real captures separate even when coordinates are identical', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T06:00:10.000Z'))
    stubGeolocation((success) => {
      success(makePosition(Date.parse('2026-12-26T06:00:00.000Z')))
    })

    const first = await captureLocationSnapshot()
    const second = await captureLocationSnapshot()

    expect(first).toMatchObject({
      id: expect.any(String),
      addressStatus: 'pending',
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
      capturedAt: '2026-12-26T11:30:00.000+05:30',
    })
    expect(second?.id).toEqual(expect.any(String))
    expect(second?.id).not.toBe(first?.id)
  })

  it('returns null when location permission is denied', async () => {
    stubGeolocation((_success, error) => error?.(locationError(1)))

    await expect(captureLocationSnapshot()).resolves.toBeNull()
  })

  it('returns null when the location provider times out', async () => {
    vi.useFakeTimers()
    stubGeolocation(() => undefined)

    const snapshot = captureLocationSnapshot(100)
    await vi.advanceTimersByTimeAsync(100)

    await expect(snapshot).resolves.toBeNull()
  })

  it('rejects invalid coordinates as unavailable', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T06:00:10.000Z'))
    stubGeolocation((success) => {
      success(makePosition(Date.parse('2026-12-26T06:00:00.000Z'), 190))
    })

    await expect(captureLocationSnapshot()).resolves.toBeNull()
  })

  it('treats stale provider timestamps as unavailable', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T06:02:00.001Z'))
    stubGeolocation((success) => {
      success(makePosition(Date.parse('2026-12-26T06:00:00.000Z')))
    })

    await expect(captureLocationSnapshot()).resolves.toBeNull()
  })

  it('rejects future, malformed, and negative accuracy', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T06:00:00.000Z'))
    const invalidPositions = [
      makePosition(Date.parse('2026-12-26T06:00:01.000Z')),
      makePosition(Number.NaN),
      makePosition(Date.parse('2026-12-26T05:59:59.000Z'), 19.076, 72.8777, -1),
    ]

    for (const invalid of invalidPositions) {
      stubGeolocation((success) => success(invalid))
      await expect(captureLocationSnapshot()).resolves.toBeNull()
    }
  })

  it('returns null when GPS is unavailable or has no fix', async () => {
    vi.stubGlobal('navigator', {} as Navigator)
    await expect(captureLocationSnapshot()).resolves.toBeNull()

    for (const code of [2, 3]) {
      stubGeolocation((_success, error) => error?.(locationError(code)))
      await expect(captureLocationSnapshot()).resolves.toBeNull()
    }
  })
  it('uses a background-polled fix immediately without requesting a new fix on the event path', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T06:00:10.000Z'))
    const position = makePosition(Date.now() - 2_000)
    const clearWatch = vi.fn()
    const watchPosition = vi.fn((callback: PositionCallback) => {
      callback(position)
      return 17
    })
    vi.stubGlobal('navigator', {
      geolocation: { watchPosition, clearWatch },
    } as unknown as Navigator)

    const stop = startLocationSnapshotPolling()
    const eventSnapshot = getLatestLocationSnapshot()

    expect(watchPosition).toHaveBeenCalledOnce()
    expect(watchPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 4_000 },
    )
    expect(eventSnapshot).toMatchObject({
      id: expect.any(String),
      latitude: 19.076,
      longitude: 72.8777,
      accuracyMeters: 12,
    })
    const nextEventSnapshot = getLatestLocationSnapshot()
    expect(nextEventSnapshot?.id).not.toBe(eventSnapshot?.id)
    stop()
    expect(clearWatch).toHaveBeenCalledWith(17)
  })
})

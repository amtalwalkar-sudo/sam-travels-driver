import { afterEach, describe, expect, it, vi } from 'vitest'
import { captureLocationSnapshot } from './LocationSnapshot'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('captureLocationSnapshot', () => {
  it('returns a point-in-time snapshot when geolocation succeeds', async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) => {
      success({
        coords: {
          latitude: 19.076,
          longitude: 72.8777,
          accuracy: 12,
        } as GeolocationCoordinates,
        timestamp: Date.parse('2026-12-26T06:00:00.000Z'),
      } as GeolocationPosition)
    })
    vi.stubGlobal('navigator', {
      geolocation: { getCurrentPosition },
    } as unknown as Navigator)

    await expect(captureLocationSnapshot()).resolves.toEqual({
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

  it('returns null when location permission or the provider fails', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          _success: PositionCallback,
          error: PositionErrorCallback,
        ) =>
          error({
            code: 1,
            message: 'Permission denied',
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
          } as GeolocationPositionError),
      },
    } as unknown as Navigator)

    await expect(captureLocationSnapshot()).resolves.toBeNull()
  })

  it('returns null when the provider does not respond before the timeout', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', {
      geolocation: { getCurrentPosition: vi.fn() },
    } as unknown as Navigator)

    const snapshot = captureLocationSnapshot(100)
    await vi.advanceTimersByTimeAsync(100)

    await expect(snapshot).resolves.toBeNull()
  })

  it('rejects invalid coordinates as unavailable rather than blocking the operation', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-26T06:00:10.000Z'))
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (success: PositionCallback) =>
          success({
            coords: {
              latitude: 190,
              longitude: 72.8777,
              accuracy: 12,
            } as GeolocationCoordinates,
            timestamp: Date.parse('2026-12-26T06:00:00.000Z'),
          } as GeolocationPosition),
      },
    } as unknown as Navigator)

    await expect(captureLocationSnapshot()).resolves.toBeNull()
  })
  it('returns null when geolocation is unavailable or the provider reports no fix', async () => {
    vi.stubGlobal('navigator', {} as Navigator)
    await expect(captureLocationSnapshot()).resolves.toBeNull()

    for (const code of [2, 3]) {
      vi.stubGlobal('navigator', {
        geolocation: {
          getCurrentPosition: (
            _success: PositionCallback,
            error: PositionErrorCallback,
          ) =>
            error({
              code,
              message: code === 2 ? 'Position unavailable' : 'Provider timeout',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError),
        },
      } as unknown as Navigator)
      await expect(captureLocationSnapshot()).resolves.toBeNull()
    }
  })

})

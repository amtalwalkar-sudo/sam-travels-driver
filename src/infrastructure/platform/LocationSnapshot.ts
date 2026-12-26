import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'

/**
 * Best-effort, point-in-time location capture. Permission, provider and timeout
 * failures resolve to null and never reject an operational command.
 */
export function captureLocationSnapshot(
  timeoutMs = 1_000,
): Promise<GeoLocationSnapshot | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null)
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = (value: GeoLocationSnapshot | null) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      resolve(value)
    }
    const timeout = setTimeout(() => finish(null), timeoutMs)
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const snapshot = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: Number.isFinite(position.coords.accuracy)
              ? position.coords.accuracy
              : null,
            capturedAt: new Date(position.timestamp).toISOString(),
          }
          const valid =
            Number.isFinite(snapshot.latitude) &&
            snapshot.latitude >= -90 &&
            snapshot.latitude <= 90 &&
            Number.isFinite(snapshot.longitude) &&
            snapshot.longitude >= -180 &&
            snapshot.longitude <= 180
          finish(valid ? snapshot : null)
        },
        () => finish(null),
        { enableHighAccuracy: false, maximumAge: 0, timeout: timeoutMs },
      )
    } catch {
      finish(null)
    }
  })
}

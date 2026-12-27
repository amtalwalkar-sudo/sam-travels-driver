import type { GeoLocationSnapshot } from '../../domain/shared/GeoLocation'
import { formatBusinessTimestamp } from '../../domain/shared/BusinessTime'

/**
 * Best-effort, point-in-time location capture. Permission, provider and timeout
 * failures resolve to null and never reject an operational command.
 * Android may need several seconds for a fresh fix; a recent cached fix is
 * acceptable for a point-in-time operational snapshot.
 */
export async function captureLocationSnapshot(
  timeoutMs = 4_000,
): Promise<GeoLocationSnapshot | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return null
  }

  try {
    return await new Promise((resolve) => {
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
            try {
              const snapshot = {
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracyMeters: Number.isFinite(position.coords.accuracy)
                  ? position.coords.accuracy
                  : null,
                capturedAt: formatBusinessTimestamp(
                  new Date(position.timestamp),
                ),
              }
              const valid =
                Number.isFinite(snapshot.latitude) &&
                snapshot.latitude >= -90 &&
                snapshot.latitude <= 90 &&
                Number.isFinite(snapshot.longitude) &&
                snapshot.longitude >= -180 &&
                snapshot.longitude <= 180
              finish(valid ? snapshot : null)
            } catch {
              finish(null)
            }
          },
          () => finish(null),
          { enableHighAccuracy: true, maximumAge: 30_000, timeout: timeoutMs },
        )
      } catch {
        finish(null)
      }
    })
  } catch {
    return null
  }
}

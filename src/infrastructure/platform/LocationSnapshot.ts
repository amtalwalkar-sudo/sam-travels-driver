import type { PendingGeoLocationSnapshot } from '../../domain/shared/GeoLocation'
import { canonicalizeGeoLocationCapture } from '../../domain/shared/GeoLocation'
import { formatBusinessTimestamp } from '../../domain/shared/BusinessTime'

/**
 * Best-effort, point-in-time location capture. Permission, provider and timeout
 * failures resolve to null and never reject an operational command.
 * GPS capture is best-effort and should run independently of driver UI state
 * transitions. Preserve the normal provider timeout for background capture.
 */
export async function captureLocationSnapshot(
  timeoutMs = 4_000,
): Promise<PendingGeoLocationSnapshot | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return null
  }

  try {
    return await new Promise((resolve) => {
      let settled = false
      const finish = (value: PendingGeoLocationSnapshot | null) => {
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
              const capturedAtMs = position.timestamp
              const ageMs = Date.now() - capturedAtMs
              const accuracyMeters = Number.isFinite(position.coords.accuracy)
                ? position.coords.accuracy
                : null
              const valid =
                Number.isFinite(capturedAtMs) &&
                ageMs >= 0 &&
                ageMs <= 120_000 &&
                Number.isFinite(position.coords.latitude) &&
                Number.isFinite(position.coords.longitude) &&
                (accuracyMeters === null || accuracyMeters >= 0)
              if (!valid) {
                finish(null)
                return
              }
              finish(
                canonicalizeGeoLocationCapture({
                  latitude: position.coords.latitude,
                  longitude: position.coords.longitude,
                  accuracyMeters,
                  capturedAt: formatBusinessTimestamp(new Date(capturedAtMs)),
                }),
              )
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

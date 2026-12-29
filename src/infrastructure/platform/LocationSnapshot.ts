import type { PendingGeoLocationSnapshot } from '../../domain/shared/GeoLocation'
import { formatBusinessTimestamp } from '../../domain/shared/BusinessTime'
import { createEntityId } from '../../domain/shared/EntityId'

/**
 * Best-effort, point-in-time location capture. Permission, provider and timeout
 * failures resolve to null and never reject an operational command.
 * Android may need several seconds for a fresh fix; a recent cached fix is
 * acceptable for a point-in-time operational snapshot.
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
                position.coords.latitude >= -90 &&
                position.coords.latitude <= 90 &&
                Number.isFinite(position.coords.longitude) &&
                position.coords.longitude >= -180 &&
                position.coords.longitude <= 180 &&
                (accuracyMeters === null || accuracyMeters >= 0)
              if (!valid) {
                finish(null)
                return
              }
              finish({
                id: createEntityId(),
                addressStatus: 'pending',
                latitude: position.coords.latitude,
                longitude: position.coords.longitude,
                accuracyMeters,
                capturedAt: formatBusinessTimestamp(new Date(capturedAtMs)),
              })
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

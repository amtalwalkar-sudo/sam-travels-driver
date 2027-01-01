import type { PendingGeoLocationSnapshot } from '../../domain/shared/GeoLocation'
import { canonicalizeGeoLocationCapture } from '../../domain/shared/GeoLocation'
import { formatBusinessTimestamp } from '../../domain/shared/BusinessTime'

type CachedLocation = {
  latitude: number
  longitude: number
  accuracyMeters: number | null
  capturedAtMs: number
}

let cachedLocation: CachedLocation | null = null
let activeWatchId: number | null = null

function cachePosition(position: GeolocationPosition): void {
  const capturedAtMs = position.timestamp
  const ageMs = Date.now() - capturedAtMs
  const accuracyMeters = Number.isFinite(position.coords.accuracy)
    ? position.coords.accuracy
    : null
  if (
    !Number.isFinite(capturedAtMs) ||
    ageMs < 0 ||
    ageMs > 120_000 ||
    !Number.isFinite(position.coords.latitude) ||
    !Number.isFinite(position.coords.longitude) ||
    (accuracyMeters !== null && accuracyMeters < 0)
  ) {
    return
  }

  const next = {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    accuracyMeters,
    capturedAtMs,
  }
  // Prefer a newer fix; for effectively simultaneous fixes, keep the more
  // accurate one. Every event gets a fresh snapshot identity below.
  if (
    !cachedLocation ||
    next.capturedAtMs > cachedLocation.capturedAtMs ||
    (next.capturedAtMs === cachedLocation.capturedAtMs &&
      (next.accuracyMeters ?? Number.POSITIVE_INFINITY) <
        (cachedLocation.accuracyMeters ?? Number.POSITIVE_INFINITY))
  ) {
    cachedLocation = next
  }
}

/**
 * Start the platform's continuous location feed once the startup permission
 * step has completed. Android's WebView provider arbitrates its available
 * GNSS, network and fused sources; this feed keeps a recent fix ready before
 * the driver swipes. It never runs on the swipe's critical path.
 */
export function startLocationSnapshotPolling(): () => void {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return () => undefined
  }
  if (activeWatchId !== null) return () => undefined

  try {
    activeWatchId = navigator.geolocation.watchPosition(
      cachePosition,
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 4_000 },
    )
  } catch {
    activeWatchId = null
  }

  return () => {
    if (activeWatchId !== null && typeof navigator !== 'undefined') {
      try {
        navigator.geolocation.clearWatch(activeWatchId)
      } catch {
        // Best effort: the browser may already have stopped the watcher.
      }
      activeWatchId = null
    }
  }
}

/** Instantaneous event snapshot from the freshest background-polled fix. */
export function getLatestLocationSnapshot(): PendingGeoLocationSnapshot | null {
  const location = cachedLocation
  if (!location) return null
  const ageMs = Date.now() - location.capturedAtMs
  if (ageMs < 0 || ageMs > 120_000) return null
  return canonicalizeGeoLocationCapture({
    latitude: location.latitude,
    longitude: location.longitude,
    accuracyMeters: location.accuracyMeters,
    capturedAt: formatBusinessTimestamp(new Date(location.capturedAtMs)),
  })
}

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

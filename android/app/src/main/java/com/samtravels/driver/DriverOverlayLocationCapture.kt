package com.samtravels.driver

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import java.util.concurrent.Executor
import org.json.JSONObject

/**
 * Owns Android location-provider access and cached overlay event snapshots.
 * It returns immutable JSON snapshots; it never owns event persistence.
 */
internal class DriverOverlayLocationCapture(
    private val context: Context,
    private val mainHandler: Handler,
) {
    @Volatile private var latestBackgroundSnapshot: JSONObject? = null

fun isUsableLocation(location: Location): Boolean {
        val ageMillis = System.currentTimeMillis() - location.time
        return location.latitude.isFinite() &&
            location.latitude in -90.0..90.0 &&
            location.longitude.isFinite() &&
            location.longitude in -180.0..180.0 &&
            ageMillis in 0L..120_000L &&
            (!location.hasAccuracy() ||
                (location.accuracy.isFinite() && location.accuracy >= 0f))
    }

    /** Convert a validated recent Android fix into raw capture data for shared canonicalization. */
    fun locationSnapshot(location: Location): JSONObject =
        DriverOverlayLocationSnapshot.capture(location)

    /** Recent cached fallback across every enabled Android location provider. */
    fun bestEffortLocationSnapshot(): JSONObject? {
        return runCatching {
            val fineGranted = context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED
            val coarseGranted = context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED
            if (!fineGranted && !coarseGranted) {
                null
            } else {
                val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
                val lastKnown = manager.getProviders(true)
                    .mapNotNull { provider ->
                        runCatching { manager.getLastKnownLocation(provider) }.getOrNull()
                    }
                    .filter(::isUsableLocation)
                    .maxByOrNull { it.time }
                val cached = latestBackgroundSnapshot
                val cachedAt = cached?.let {
                    runCatching { java.time.OffsetDateTime.parse(it.optString("capturedAt")).toInstant().toEpochMilli() }
                        .getOrDefault(0L)
                } ?: 0L
                if (cached != null && cachedAt > (lastKnown?.time ?: 0L) &&
                    System.currentTimeMillis() - cachedAt in 0L..120_000L
                ) cached
                else lastKnown?.let(::locationSnapshot)
            }
        }.getOrNull()
    }

    /**
     * Poll all enabled Android location providers concurrently in the background.
     * The first event never waits for this request: the best cached fix is used
     * immediately and a fresh result becomes available to the next transition.
     */
    fun captureCurrentLocationSnapshot(onResult: (JSONObject?) -> Unit) {
        val granted =
            context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!granted || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            onResult(bestEffortLocationSnapshot())
            return
        }

        val manager = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = runCatching { manager.getProviders(true) }.getOrDefault(emptyList())
        if (providers.isEmpty()) {
            onResult(bestEffortLocationSnapshot())
            return
        }

        val candidates = mutableListOf<Location>()
        var remaining = providers.size
        var completed = false
        var timeout: Runnable? = null
        fun finish(force: Boolean = false) {
            if (completed || (!force && remaining > 0)) return
            completed = true
            timeout?.let(mainHandler::removeCallbacks)
            val best = candidates.filter(::isUsableLocation)
                .maxWithOrNull(
                    compareBy<Location> { it.time }
                        .thenBy { -(if (it.hasAccuracy()) it.accuracy else Float.MAX_VALUE) },
                )
            val snapshot = best?.let(::locationSnapshot) ?: bestEffortLocationSnapshot()
            if (snapshot != null) latestBackgroundSnapshot = snapshot
            onResult(snapshot)
        }

        timeout = Runnable { finish(force = true) }
        mainHandler.postDelayed(timeout!!, 4_000L)
        providers.forEach { provider ->
            try {
                manager.getCurrentLocation(
                    provider,
                    null,
                    Executor { task -> mainHandler.post(task) },
                ) { location ->
                    if (!completed) {
                        if (location != null && isUsableLocation(location)) candidates += location
                        remaining -= 1
                        finish()
                    }
                }
            } catch (_: SecurityException) {
                if (!completed) {
                    remaining -= 1
                    finish()
                }
            } catch (_: RuntimeException) {
                if (!completed) {
                    remaining -= 1
                    finish()
                }
            }
        }
    }

    
}

package com.samtravels.driver

import android.content.Context
import android.os.SystemClock
import java.util.TimeZone

/**
 * Best-effort clock integrity diagnostics. It never changes operational
 * timestamps or blocks a driver operation.
 */
internal object ClockIntegrityMonitor {
    private const val PREFS = "clock_integrity"
    private const val KEY_WALL = "last_wall_millis"
    private const val KEY_ELAPSED = "last_elapsed_millis"
    private const val KEY_LAST_INSPECT = "last_inspect_elapsed_millis"
    private const val KEY_DEVICE_TIME_ZONE = "last_device_time_zone"
    private const val INSPECTION_INTERVAL_MILLIS = 60_000L
    private const val BUSINESS_TIME_ZONE = "Asia/Kolkata"

    fun inspect(context: Context) {
        runCatching {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val wallNow = System.currentTimeMillis()
            val elapsedNow = SystemClock.elapsedRealtime()
            val lastInspection = prefs.getLong(KEY_LAST_INSPECT, -1L)
            if (
                lastInspection >= 0L &&
                elapsedNow >= lastInspection &&
                elapsedNow - lastInspection < INSPECTION_INTERVAL_MILLIS
            ) return

            val previousWall = prefs.getLong(KEY_WALL, -1L)
            val previousElapsed = prefs.getLong(KEY_ELAPSED, -1L)

            if (previousWall >= 0L && previousElapsed >= 0L) {
                val result = ClockDriftDetector.compare(
                    previousWall,
                    previousElapsed,
                    wallNow,
                    elapsedNow,
                )
                when {
                    result.rebootDetected ->
                        LocalDiagnostics.record(context, "clock.baseline_reset_after_reboot")
                    result.clockChanged ->
                        LocalDiagnostics.record(
                            context,
                            "clock.wall_clock_adjustment_detected",
                            metrics = mapOf("driftMillis" to result.driftMillis),
                        )
                }
            }

            val deviceTimeZone = TimeZone.getDefault().id
            val previousDeviceTimeZone = prefs.getString(KEY_DEVICE_TIME_ZONE, null)
            if (
                deviceTimeZone != BUSINESS_TIME_ZONE &&
                deviceTimeZone != previousDeviceTimeZone
            ) {
                LocalDiagnostics.record(
                    context,
                    "clock.device_timezone_differs_from_business_timezone",
                )
            }

            prefs.edit()
                .putLong(KEY_WALL, wallNow)
                .putLong(KEY_ELAPSED, elapsedNow)
                .putLong(KEY_LAST_INSPECT, elapsedNow)
                .putString(KEY_DEVICE_TIME_ZONE, deviceTimeZone)
                .apply()
        }.onFailure {
            // Diagnostics must never interfere with application startup.
            LocalDiagnostics.record(context, "clock.integrity_inspection_failed", it)
        }
    }
}

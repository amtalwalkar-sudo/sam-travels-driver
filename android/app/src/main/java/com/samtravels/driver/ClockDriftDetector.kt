package com.samtravels.driver

/**
 * Compares wall-clock movement with Android's monotonic clock.
 * A reboot is identified by elapsedRealtime moving backwards; it is not
 * misclassified as a user/system clock adjustment.
 */
internal object ClockDriftDetector {
    const val DEFAULT_TOLERANCE_MILLIS = 120_000L

    data class Result(
        val rebootDetected: Boolean,
        val clockChanged: Boolean,
        val driftMillis: Long,
    )

    fun compare(
        previousWallMillis: Long,
        previousElapsedMillis: Long,
        currentWallMillis: Long,
        currentElapsedMillis: Long,
        toleranceMillis: Long = DEFAULT_TOLERANCE_MILLIS,
    ): Result {
        if (currentElapsedMillis < previousElapsedMillis) {
            return Result(rebootDetected = true, clockChanged = false, driftMillis = 0L)
        }
        val wallDelta = currentWallMillis - previousWallMillis
        val monotonicDelta = currentElapsedMillis - previousElapsedMillis
        val drift = wallDelta - monotonicDelta
        return Result(
            rebootDetected = false,
            clockChanged = kotlin.math.abs(drift) > toleranceMillis,
            driftMillis = drift,
        )
    }
}

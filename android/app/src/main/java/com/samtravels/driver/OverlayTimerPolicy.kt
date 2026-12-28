package com.samtravels.driver

import java.time.Duration
import java.time.Instant

/** Derives a stable elapsed timer from the persisted state-entry instant. */
internal object OverlayTimerPolicy {
    fun baselineSeconds(enteredAt: String, now: Instant): Long =
        runCatching {
            Duration.between(BusinessTime.parse(enteredAt), now).seconds.coerceAtLeast(0)
        }.getOrDefault(0L)

    fun elapsedSeconds(baselineSeconds: Long, monotonicDeltaMillis: Long): Long =
        baselineSeconds + monotonicDeltaMillis.coerceAtLeast(0L) / 1000L
}

package com.samtravels.driver

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Test

class OverlayTimerPolicyTest {
    @Test
    fun serviceRecreationRebuildsElapsedTimeFromPersistedStateTimestamp() {
        val enteredAt = "2026-12-27T09:00:00.000+05:30"
        val processStartedAt = Instant.parse("2026-12-27T03:45:30.000Z")

        val baseline = OverlayTimerPolicy.baselineSeconds(enteredAt, processStartedAt)

        assertEquals(930L, baseline)
        assertEquals(945L, OverlayTimerPolicy.elapsedSeconds(baseline, 15_000L))
    }

    @Test
    fun monotonicTimerDoesNotJumpWhenWallClockChangesAfterBaseline() {
        assertEquals(930L, OverlayTimerPolicy.elapsedSeconds(930L, 0L))
        assertEquals(931L, OverlayTimerPolicy.elapsedSeconds(930L, 1_500L))
        assertEquals(930L, OverlayTimerPolicy.elapsedSeconds(930L, -5_000L))
    }

    @Test
    fun invalidOrFuturePersistedTimestampFailsClosedAtZero() {
        assertEquals(
            0L,
            OverlayTimerPolicy.baselineSeconds(
                "not-a-timestamp",
                Instant.parse("2026-12-27T04:15:30.000Z"),
            ),
        )
        assertEquals(
            0L,
            OverlayTimerPolicy.baselineSeconds(
                "2026-12-27T10:00:00.000+05:30",
                Instant.parse("2026-12-27T04:15:30.000Z"),
            ),
        )
    }
}

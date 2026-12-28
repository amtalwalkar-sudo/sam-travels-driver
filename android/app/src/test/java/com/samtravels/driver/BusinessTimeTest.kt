package com.samtravels.driver

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Test

class BusinessTimeTest {
    @Test
    fun equivalentOffsetRepresentationsParseToTheSameInstant() {
        assertEquals(
            Instant.parse("2026-12-27T10:30:00.000Z"),
            BusinessTime.parse("2026-12-27T16:00:00.000+05:30"),
        )
        assertEquals(
            BusinessTime.parse("2026-12-27T16:00:00.000+05:30"),
            BusinessTime.parse("2026-12-27T10:30:00.000Z"),
        )
    }

    @Test
    fun formatsInstantsAsIndiaLocalTimeWithExplicitOffset() {
        assertEquals(
            "2026-12-27T09:35:06.007+05:30",
            BusinessTime.format(Instant.parse("2026-12-27T04:05:06.007Z")),
        )
    }
}

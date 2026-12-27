package com.samtravels.driver

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Test

class BusinessTimeTest {
    @Test
    fun formatsInstantsAsIndiaLocalTimeWithExplicitOffset() {
        assertEquals(
            "2026-12-27T09:35:06.007+05:30",
            BusinessTime.format(Instant.parse("2026-12-27T04:05:06.007Z")),
        )
    }
}

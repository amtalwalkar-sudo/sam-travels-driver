package com.samtravels.driver

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ClockDriftDetectorTest {
    @Test
    fun normalWallClockProgressIsNotFlagged() {
        val result = ClockDriftDetector.compare(1_000_000L, 100_000L, 1_060_000L, 160_000L)
        assertFalse(result.rebootDetected)
        assertFalse(result.clockChanged)
        assertEquals(0L, result.driftMillis)
    }

    @Test
    fun forwardClockAdjustmentIsDetected() {
        val result = ClockDriftDetector.compare(1_000_000L, 100_000L, 1_000_000L + 3_660_000L, 160_000L)
        assertTrue(result.clockChanged)
        assertTrue(result.driftMillis > 0L)
    }

    @Test
    fun backwardClockAdjustmentIsDetected() {
        val result = ClockDriftDetector.compare(1_000_000L, 100_000L, 700_000L, 160_000L)
        assertTrue(result.clockChanged)
        assertTrue(result.driftMillis < 0L)
    }

    @Test
    fun rebootIsNotMisreportedAsClockChange() {
        val result = ClockDriftDetector.compare(1_000_000L, 500_000L, 1_010_000L, 2_000L)
        assertTrue(result.rebootDetected)
        assertFalse(result.clockChanged)
    }

    @Test
    fun smallClockDriftWithinToleranceIsIgnored() {
        val result = ClockDriftDetector.compare(1_000_000L, 100_000L, 1_061_000L, 160_000L)
        assertFalse(result.clockChanged)
    }
}

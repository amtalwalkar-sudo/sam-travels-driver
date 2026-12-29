package com.samtravels.driver

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverOverlayWindowPolicyTest {
    @Test
    fun createsOnlyOneFloatingWindowForRepeatedStartRequests() {
        assertTrue(DriverOverlayWindowPolicy.shouldCreateSwipeBar(false, false))
        assertFalse(DriverOverlayWindowPolicy.shouldCreateSwipeBar(true, false))
        assertFalse(DriverOverlayWindowPolicy.shouldCreateSwipeBar(false, true))
        assertFalse(DriverOverlayWindowPolicy.shouldCreateSwipeBar(true, true))
    }
}

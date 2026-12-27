package com.samtravels.driver

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverLifecycleRecoveryPolicyTest {
    @Test
    fun restoresOnlyWhenAnActiveShiftAndOverlayPermissionExist() {
        assertTrue(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(true, true))
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(false, true))
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(true, false))
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(false, false))
    }
}

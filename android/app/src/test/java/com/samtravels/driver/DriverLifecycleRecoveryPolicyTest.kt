package com.samtravels.driver

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverLifecycleRecoveryPolicyTest {
    private fun shift(
        state: String,
        tripId: String? = null,
        status: String = "active",
    ) = PersistedDriverShift(status, state, tripId)

    @Test
    fun restoresEveryValidCommittedActiveStateWithoutChangingIt() {
        val states = listOf(
            shift("idle"),
            shift("going-to-pickup"),
            shift("at-pickup"),
            shift("passenger-onboard", "trip-1"),
            shift("fare-pending", "trip-1"),
        )
        states.forEach { persisted ->
            val before = persisted.copy()
            assertTrue(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(persisted, true))
            assertTrue("Recovery must not mutate the persisted shift.", before == persisted)
        }
    }

    @Test
    fun refusesCompletedOrStructurallyInvalidStates() {
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(shift("idle", status = "completed"), true))
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(shift("unknown"), true))
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(shift("passenger-onboard"), true))
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(shift("idle", "stale-trip"), true))
    }

    @Test
    fun refusesRecoveryWhenOverlayPermissionIsMissing() {
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(shift("idle"), false))
        assertFalse(DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(null, true))
    }
}

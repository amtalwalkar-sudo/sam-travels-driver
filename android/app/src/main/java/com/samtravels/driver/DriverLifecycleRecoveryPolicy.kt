package com.samtravels.driver

/** Platform-independent projection of committed shift fields used for recovery. */
internal data class PersistedDriverShift(
    val status: String,
    val driverState: String,
    val activeTripId: String?,
)

/** Restores only valid committed active shifts, without replaying driver actions. */
internal object DriverLifecycleRecoveryPolicy {
    private val validStates = setOf(
        "idle", "going-to-pickup", "at-pickup", "passenger-onboard", "fare-pending",
    )

    fun shouldRestoreOverlay(
        activeShift: PersistedDriverShift?,
        hasOverlayPermission: Boolean,
    ): Boolean {
        if (!hasOverlayPermission || activeShift == null) return false
        if (activeShift.status != "active") return false
        if (activeShift.driverState !in validStates) return false
        val tripId = activeShift.activeTripId?.takeIf { it.isNotBlank() }
        return when (activeShift.driverState) {
            "passenger-onboard", "fare-pending" -> tripId != null
            else -> tripId == null
        }
    }
}

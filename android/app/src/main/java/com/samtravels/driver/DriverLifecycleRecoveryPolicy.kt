package com.samtravels.driver

import org.json.JSONObject

/**
 * The overlay is a view of a valid persisted active shift. Recovery restores
 * every legitimate active state without replaying or advancing a driver action.
 */
internal object DriverLifecycleRecoveryPolicy {
    private val validStates = setOf(
        "idle",
        "going-to-pickup",
        "at-pickup",
        "passenger-onboard",
        "fare-pending",
    )

    fun shouldRestoreOverlay(
        activeShift: JSONObject?,
        hasOverlayPermission: Boolean,
    ): Boolean {
        if (!hasOverlayPermission || activeShift == null) return false
        if (activeShift.optString("status") != "active") return false
        val state = activeShift.optString("driverState")
        if (state !in validStates) return false
        val tripId = activeShift.optString("activeTripId")
            .takeIf { it.isNotBlank() && it != "null" }
        return when (state) {
            "passenger-onboard", "fare-pending" -> !tripId.isNullOrBlank()
            else -> tripId == null
        }
    }
}

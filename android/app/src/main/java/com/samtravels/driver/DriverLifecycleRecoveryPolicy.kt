package com.samtravels.driver

/**
 * The floating overlay represents an active operational shift, not an always-on
 * application decoration. Recovery must never resurrect a stale overlay.
 */
internal object DriverLifecycleRecoveryPolicy {
    fun shouldRestoreOverlay(
        hasActiveShift: Boolean,
        hasOverlayPermission: Boolean,
    ): Boolean = hasActiveShift && hasOverlayPermission
}

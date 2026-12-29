package com.samtravels.driver

/** Keeps repeated service start/expand intents from creating duplicate windows. */
internal object DriverOverlayWindowPolicy {
    fun shouldCreateSwipeBar(
        hasSwipeBar: Boolean,
        hasTimerBubble: Boolean,
    ): Boolean = !hasSwipeBar && !hasTimerBubble
}

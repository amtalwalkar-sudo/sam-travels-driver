package com.samtravels.driver

import kotlin.math.abs
import kotlin.math.max

/**
 * Pure gesture geometry and recognition used by the floating overlay.
 * Thresholds are supplied by the service in density-independent pixels so
 * Android window ownership and touch dispatch stay in the service.
 */
internal object OverlayGesturePolicy {
    fun exceedsTouchSlop(dx: Float, dy: Float, touchSlop: Float): Boolean =
        max(abs(dx), abs(dy)) > touchSlop

    fun isVerticalDrag(dx: Float, dy: Float): Boolean = abs(dy) > abs(dx)

    fun shouldActivateSwipe(dx: Float, dy: Float, activationDistance: Float): Boolean =
        dx >= activationDistance && dx > abs(dy)

    fun isTap(dx: Float, dy: Float, touchSlop: Float): Boolean =
        abs(dx) <= touchSlop && abs(dy) <= touchSlop

    fun isBubbleDrag(dx: Float, dy: Float, threshold: Float): Boolean =
        abs(dx) + abs(dy) > threshold

    fun shouldDockRight(rawX: Float, screenWidth: Int): Boolean =
        rawX >= screenWidth / 2f

    fun bubbleX(rawX: Float, bubbleWidth: Int, screenWidth: Int): Int =
        (rawX - bubbleWidth / 2f).toInt().coerceIn(0, (screenWidth - bubbleWidth).coerceAtLeast(0))

    fun bubbleY(rawY: Float, bubbleHeight: Int): Int =
        (rawY - bubbleHeight / 2f).toInt().coerceAtLeast(0)
}

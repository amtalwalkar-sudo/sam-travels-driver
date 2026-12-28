package com.samtravels.driver

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class OverlayGesturePolicyTest {
    @Test
    fun classifiesFullBarGesturesWithoutChangingThresholdSemantics() {
        assertFalse(OverlayGesturePolicy.exceedsTouchSlop(3f, 4f, 5f))
        assertTrue(OverlayGesturePolicy.exceedsTouchSlop(0f, 6f, 5f))
        assertTrue(OverlayGesturePolicy.isVerticalDrag(2f, -8f))
        assertFalse(OverlayGesturePolicy.isVerticalDrag(8f, 2f))
        assertTrue(OverlayGesturePolicy.shouldActivateSwipe(72f, 8f, 72f))
        assertFalse(OverlayGesturePolicy.shouldActivateSwipe(71f, 0f, 72f))
        assertFalse(OverlayGesturePolicy.shouldActivateSwipe(80f, 81f, 72f))
        assertTrue(OverlayGesturePolicy.isTap(5f, -5f, 5f))
        assertFalse(OverlayGesturePolicy.isTap(6f, 0f, 5f))
    }

    @Test
    fun bubbleDragAndDockGeometryPreserveExistingBounds() {
        assertFalse(OverlayGesturePolicy.isBubbleDrag(4f, 4f, 8f))
        assertTrue(OverlayGesturePolicy.isBubbleDrag(5f, 4f, 8f))
        assertTrue(OverlayGesturePolicy.shouldDockRight(500f, 1000))
        assertFalse(OverlayGesturePolicy.shouldDockRight(499f, 1000))
        assertEquals(0, OverlayGesturePolicy.bubbleX(10f, 80, 400))
        assertEquals(320, OverlayGesturePolicy.bubbleX(399f, 80, 400))
        assertEquals(0, OverlayGesturePolicy.bubbleY(20f, 60))
        assertEquals(70, OverlayGesturePolicy.bubbleY(100f, 60))
    }
}

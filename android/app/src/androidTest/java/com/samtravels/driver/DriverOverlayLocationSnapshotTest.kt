package com.samtravels.driver

import android.location.Location
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverOverlayLocationSnapshotTest {
    @Test
    fun nativeOverlayEmitsRawCaptureForSharedCanonicalization() {
        val first = captureForTest()
        val second = captureForTest()

        assertEquals(19.076, first.getDouble("latitude"), 0.000001)
        assertEquals(72.8777, first.getDouble("longitude"), 0.000001)
        assertEquals(12.0, first.getDouble("accuracyMeters"), 0.0)
        assertTrue(first.getString("capturedAt").isNotBlank())
        assertEquals(
            setOf("latitude", "longitude", "accuracyMeters", "capturedAt"),
            first.keys().asSequence().toSet(),
        )
        assertTrue("Identity is assigned only by the shared TypeScript boundary.", !first.has("id"))
        assertTrue("Address status is assigned only by the shared TypeScript boundary.", !first.has("addressStatus"))
        assertEquals(first.getDouble("latitude"), second.getDouble("latitude"), 0.0)
    }

    @Test
    fun missingAccuracyDoesNotPreventCapture() {
        val location = Location("test").apply {
            latitude = 19.076
            longitude = 72.8777
            time = System.currentTimeMillis()
        }

        val capture = DriverOverlayLocationSnapshot.capture(location)

        assertTrue(capture.isNull("accuracyMeters"))
        assertTrue(capture.getString("capturedAt").isNotBlank())
    }

    private fun captureForTest(): org.json.JSONObject {
        val location = Location("test").apply {
            latitude = 19.076
            longitude = 72.8777
            accuracy = 12f
            time = System.currentTimeMillis()
        }
        return DriverOverlayLocationSnapshot.capture(location)
    }
}

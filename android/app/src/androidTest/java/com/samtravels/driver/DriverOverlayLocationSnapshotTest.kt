package com.samtravels.driver

import android.location.Location
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverOverlayLocationSnapshotTest {
    @Test
    fun nativeOverlaySnapshotsHaveUniqueIdentityAndStartPending() {
        val first = snapshotForTest()
        val second = snapshotForTest()

        assertNotNull(first.optString("id").takeIf { it.isNotBlank() })
        assertNotEquals(first.getString("id"), second.getString("id"))
        assertEquals("pending", first.getString("addressStatus"))
        assertEquals(19.076, first.getDouble("latitude"), 0.000001)
        assertEquals(72.8777, first.getDouble("longitude"), 0.000001)
        assertEquals(12.0, first.getDouble("accuracyMeters"), 0.0)
        assertTrue(first.getString("capturedAt").isNotBlank())
        assertEquals(
            setOf("id", "addressStatus", "latitude", "longitude", "accuracyMeters", "capturedAt"),
            first.keys().asSequence().toSet(),
        )
        assertTrue("A new snapshot must not contain an address before enrichment.", !first.has("address"))
    }

    @Test
    fun missingAccuracyDoesNotPreventPendingSnapshotCreation() {
        val location = Location("test").apply {
            latitude = 19.076
            longitude = 72.8777
            time = System.currentTimeMillis()
        }

        val snapshot = DriverOverlayLocationSnapshot.create(location)

        assertEquals("pending", snapshot.getString("addressStatus"))
        assertTrue(snapshot.getString("id").isNotBlank())
        assertTrue(snapshot.isNull("accuracyMeters"))
    }

    private fun snapshotForTest(): org.json.JSONObject {
        val location = Location("test").apply {
            latitude = 19.076
            longitude = 72.8777
            accuracy = 12f
            time = System.currentTimeMillis()
        }
        return DriverOverlayLocationSnapshot.create(location)
    }
}

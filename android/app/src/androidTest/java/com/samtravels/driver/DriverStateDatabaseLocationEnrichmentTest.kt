package com.samtravels.driver

import android.content.ContentValues
import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateDatabaseLocationEnrichmentTest {
    @Test
    fun nativeSnapshotsEnrichOnlyTheirOwningRecords() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(DATABASE_NAME)
        val database = DriverStateDatabase(context)
        try {
            insertFuelSnapshot(database, "fuel-one", snapshot("shared-capture"))
            // Identical coordinates do not make two actual captures the same event.
            insertFuelSnapshot(database, "fuel-two", snapshot("independent-capture"))
            insertCancellationPickupSnapshot(database, snapshot("cancellation-pickup"))

            val pending = database.getPendingLocationSnapshots(10)
            assertEquals(3, pending.size)
            assertEquals(
                setOf("shared-capture", "independent-capture", "cancellation-pickup"),
                pending.map { it.getString("id") }.toSet(),
            )

            val address = JSONObject()
                .put("primaryAddress", "LBS Marg")
                .put("secondaryAddress", "Ghatkopar West, Mumbai")
            assertTrue(database.updateLocationSnapshotAddress("shared-capture", address))
            assertTrue(database.updateLocationSnapshotAddress("cancellation-pickup", address))
            assertEquals(
                setOf("independent-capture"),
                database.getPendingLocationSnapshots(10).map { it.getString("id") }.toSet(),
            )

            val persisted = database.getAllFuelEntries()
            val sharedReferences = persisted.filter {
                it.optJSONObject("location")?.optString("id") == "shared-capture"
            }
            assertEquals(1, sharedReferences.size)
            sharedReferences.forEach { entry ->
                val location = entry.getJSONObject("location")
                assertEquals("resolved", location.getString("addressStatus"))
                assertEquals(address.toString(), location.getJSONObject("address").toString())
                assertEquals(19.076, location.getDouble("latitude"), 0.000001)
                assertEquals(72.8777, location.getDouble("longitude"), 0.000001)
            }
            val cancellationPickup = database.getAllCancellations().single()
                .getJSONObject("pickupLocation")
            assertEquals("resolved", cancellationPickup.getString("addressStatus"))
            assertEquals("LBS Marg", cancellationPickup.getJSONObject("address").getString("primaryAddress"))

            val independent = persisted.single {
                it.optJSONObject("location")?.optString("id") == "independent-capture"
            }.getJSONObject("location")
            assertEquals("pending", independent.getString("addressStatus"))
            assertTrue(!independent.has("address"))
        } finally {
            database.close()
            context.deleteDatabase(DATABASE_NAME)
        }
    }

    @Test
    fun terminalAddressStatusesPersistAndInvalidSnapshotsAreReturnedForClassification() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(DATABASE_NAME)
        val database = DriverStateDatabase(context)
        try {
            val invalid = snapshot("invalid-capture").put("latitude", 91.0)
            insertFuelSnapshot(database, "fuel-invalid", invalid)
            insertFuelSnapshot(database, "fuel-no-address", snapshot("no-address-capture"))

            val pending = database.getPendingLocationSnapshots(10)
            assertEquals(2, pending.size)
            assertTrue(
                database.updateLocationSnapshotStatus("invalid-capture", "invalid"),
            )
            assertTrue(
                database.updateLocationSnapshotStatus("no-address-capture", "not-found"),
            )
            assertTrue(database.getPendingLocationSnapshots(10).isEmpty())

            val entries = database.getAllFuelEntries().associateBy { it.getString("id") }
            assertEquals(
                "invalid",
                entries.getValue("fuel-invalid").getJSONObject("location")
                    .getString("addressStatus"),
            )
            assertEquals(
                "not-found",
                entries.getValue("fuel-no-address").getJSONObject("location")
                    .getString("addressStatus"),
            )
            assertEquals(
                91.0,
                entries.getValue("fuel-invalid").getJSONObject("location")
                    .getDouble("latitude"),
                0.000001,
            )
        } finally {
            database.close()
            context.deleteDatabase(DATABASE_NAME)
        }
    }

    private fun snapshot(id: String) = JSONObject()
        .put("id", id)
        .put("addressStatus", "pending")
        .put("latitude", 19.076)
        .put("longitude", 72.8777)
        .put("accuracyMeters", 12.0)
        .put("capturedAt", "2026-12-27T09:00:01.000+05:30")

    private fun insertCancellationPickupSnapshot(
        database: DriverStateDatabase,
        location: JSONObject,
    ) {
        val values = ContentValues().apply {
            put("id", "cancellation-1")
            put("shift_id", "shift-1")
            put("pickup_leg_started_at", "2026-12-27T08:00:00.000+05:30")
            putNull("pickup_arrived_at")
            put("cancellation_type", "driver")
            put("fee_amount", 0.0)
            put("event_at", "2026-12-27T08:05:00.000+05:30")
            put("recorded_at", "2026-12-27T08:05:01.000+05:30")
            putNull("location_json")
            put("pickup_location_json", location.toString())
            putNull("pickup_arrival_location_json")
        }
        database.writableDatabase.insertOrThrow("cancellations", null, values)
    }

    private fun insertFuelSnapshot(
        database: DriverStateDatabase,
        entryId: String,
        location: JSONObject,
    ) {
        val values = ContentValues().apply {
            put("id", entryId)
            putNull("shift_id")
            put("fuel_type", "cng")
            put("quantity_kg", 5.0)
            put("price_per_kg", 80.0)
            put("total_amount", 400.0)
            put("odometer_km", 12000.0 + entryId.last().code)
            put("partial_tank_fill", 0)
            put("event_at", "2026-12-27T09:00:00.000+05:30")
            put("recorded_at", "2026-12-27T09:00:02.000+05:30")
            put("location_snapshot_json", location.toString())
        }
        database.writableDatabase.insertOrThrow("fuel_entries", null, values)
    }

    companion object {
        private const val DATABASE_NAME = "sam-travels-driver.db"
    }
}

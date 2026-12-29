package com.samtravels.driver

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateDatabaseFuelReliabilityTest {
    @Test
    fun fuelOrderingAndOdometerValidationCompareOffsetTimestampsAsInstants() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(DATABASE_NAME)
        val database = DriverStateDatabase(context)
        try {
            database.saveFuelEntry(
                fuelEntry(
                    "fuel-earlier-instant",
                    "2026-12-27T16:00:00.000+05:30",
                    "2026-12-27T16:01:00.000+05:30",
                    12010.0,
                ),
                "fuel-offset-earlier",
            )
            database.saveFuelEntry(
                fuelEntry(
                    "fuel-later-instant",
                    "2026-12-27T11:00:00.000Z",
                    "2026-12-27T11:01:00.000Z",
                    12020.0,
                ),
                "fuel-offset-later",
            )

            assertEquals("fuel-later-instant", database.getLatestFuelEntry()?.getString("id"))
            assertEquals(
                listOf("fuel-later-instant", "fuel-earlier-instant"),
                database.getAllFuelEntries().map { it.getString("id") },
            )

            val invalidLowerOdometer = runCatching {
                database.saveFuelEntry(
                    fuelEntry(
                        "fuel-invalid-lower-reading",
                        "2026-12-27T11:30:00.000Z",
                        "2026-12-27T11:31:00.000Z",
                        12015.0,
                    ),
                    "fuel-offset-invalid",
                )
            }.exceptionOrNull()
            assertTrue(
                "The latest instant must determine the minimum odometer.",
                invalidLowerOdometer?.message?.contains("lower than the previous") == true,
            )
            assertEquals(2, database.getAllFuelEntries().size)
            val receiptCount = database.readableDatabase.rawQuery(
                "SELECT COUNT(*) FROM operations",
                null,
            ).use { cursor -> cursor.moveToFirst(); cursor.getInt(0) }
            assertEquals("A rejected fuel write must not create a receipt.", 2, receiptCount)
        } finally {
            database.close()
            context.deleteDatabase(DATABASE_NAME)
        }
    }



    @Test
    fun equivalentOffsetEventTimestampsShareOneInstantOrdering() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(DATABASE_NAME)
        val database = DriverStateDatabase(context)
        try {
            database.saveFuelEntry(
                fuelEntry(
                    "fuel-ist-offset",
                    "2026-12-27T16:00:00.000+05:30",
                    "2026-12-27T16:01:00.000+05:30",
                    12010.0,
                ),
                "fuel-equivalent-ist",
            )
            database.saveFuelEntry(
                fuelEntry(
                    "fuel-utc-offset",
                    "2026-12-27T10:30:00.000Z",
                    "2026-12-27T10:32:00.000Z",
                    12020.0,
                ),
                "fuel-equivalent-utc",
            )

            assertEquals("fuel-utc-offset", database.getLatestFuelEntry()?.getString("id"))
            assertEquals(
                listOf("fuel-utc-offset", "fuel-ist-offset"),
                database.getAllFuelEntries().map { it.getString("id") },
            )
            val rejected = runCatching {
                database.saveFuelEntry(
                    fuelEntry(
                        "fuel-equivalent-stale-record",
                        "2026-12-27T16:00:00.000+05:30",
                        "2026-12-27T10:31:30.000Z",
                        12015.0,
                    ),
                    "fuel-equivalent-invalid",
                )
            }.exceptionOrNull()
            assertTrue(
                "Equivalent offsets must be compared by their instant and record time.",
                rejected?.message?.contains("lower than the previous") == true,
            )
            assertEquals(2, database.getAllFuelEntries().size)
        } finally {
            database.close()
            context.deleteDatabase(DATABASE_NAME)
        }
    }

    @Test
    fun fuelSavePersistsGpsSnapshotOfflineWithoutChangingActiveDriverState() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(DATABASE_NAME)
        val database = DriverStateDatabase(context)
        val shiftId = "fuel-state-preservation-shift"
        try {
            val startedAt = "2026-12-27T08:00:00.000+05:30"
            val shift = JSONObject()
                .put("id", shiftId)
                .put("startedAt", startedAt)
                .put("startOdometerKm", 12000.0)
                .put("endedAt", JSONObject.NULL)
                .put("endOdometerKm", JSONObject.NULL)
                .put("status", "active")
                .put("driverState", "idle")
                .put("stateEnteredAt", startedAt)
                .put("pickupLegStartedAt", startedAt)
                .put("pickupLocation", JSONObject.NULL)
                .put("pickupArrivalLocation", JSONObject.NULL)
                .put("startLocation", JSONObject.NULL)
                .put("endLocation", JSONObject.NULL)
                .put("activeTripId", JSONObject.NULL)
            database.saveShift(shift, "fuel-state-preservation-shift-start")

            val entry = fuelEntry(
                "fuel-gps-entry",
                "2026-12-27T09:00:00.000+05:30",
                "2026-12-27T09:00:02.000+05:30",
                12025.0,
            ).put("shiftId", shiftId).put(
                "location",
                JSONObject()
                    .put("id", "fuel-gps-snapshot")
                    .put("addressStatus", "pending")
                    .put("latitude", 19.076)
                    .put("longitude", 72.8777)
                    .put("accuracyMeters", 8.0)
                    .put("capturedAt", "2026-12-27T09:00:01.000+05:30"),
            )
            database.saveFuelEntry(entry, "fuel-gps-operation")

            val persisted = database.getAllFuelEntries().single()
            assertEquals("fuel-gps-entry", persisted.getString("id"))
            assertEquals(5.0, persisted.getDouble("quantityKg"), 0.0)
            assertEquals(390.0, persisted.getDouble("totalAmount"), 0.0)
            assertEquals(19.076, persisted.getJSONObject("location").getDouble("latitude"), 0.000001)
            assertEquals(72.8777, persisted.getJSONObject("location").getDouble("longitude"), 0.000001)
            assertEquals(
                "2026-12-27T09:00:01.000+05:30",
                persisted.getJSONObject("location").getString("capturedAt"),
            )
            val pending = database.getPendingLocationSnapshots(10)
            assertEquals(1, pending.size)
            assertEquals("fuel-gps-snapshot", pending.single().getString("id"))
            assertTrue(
                database.updateLocationSnapshotAddress(
                    "fuel-gps-snapshot",
                    JSONObject()
                        .put("primaryAddress", "LBS Marg")
                        .put("secondaryAddress", "Ghatkopar West, Mumbai")
                        .put("formattedAddress", "LBS Marg, Ghatkopar West, Mumbai"),
                ),
            )
            val enriched = database.getAllFuelEntries().single().getJSONObject("location")
            assertEquals("resolved", enriched.getString("addressStatus"))
            assertEquals("LBS Marg", enriched.getJSONObject("address").getString("primaryAddress"))
            assertEquals(19.076, enriched.getDouble("latitude"), 0.000001)
            assertEquals(72.8777, enriched.getDouble("longitude"), 0.000001)
            assertEquals(8.0, enriched.getDouble("accuracyMeters"), 0.0)
            assertEquals(
                "2026-12-27T09:00:01.000+05:30",
                enriched.getString("capturedAt"),
            )
            assertTrue(database.getPendingLocationSnapshots(10).isEmpty())
            assertTrue(
                "A resolved snapshot cannot be updated a second time.",
                !database.updateLocationSnapshotAddress(
                    "fuel-gps-snapshot",
                    JSONObject().put("primaryAddress", "Different"),
                ),
            )
            assertEquals(
                "Fuel save must not change active driver workflow state.",
                "idle",
                database.getActiveShift()?.getString("driverState"),
            )
            val receiptCount = database.readableDatabase.rawQuery(
                "SELECT COUNT(*) FROM operations",
                null,
            ).use { cursor -> cursor.moveToFirst(); cursor.getInt(0) }
            assertEquals(2, receiptCount)
        } finally {
            database.close()
            context.deleteDatabase(DATABASE_NAME)
        }
    }

    private fun fuelEntry(
        id: String,
        eventAt: String,
        recordedAt: String,
        odometerKm: Double,
    ) = JSONObject()
        .put("id", id)
        .put("shiftId", JSONObject.NULL)
        .put("fuelType", "cng")
        .put("quantityKg", 5.0)
        .put("pricePerKg", 78.0)
        .put("totalAmount", 390.0)
        .put("odometerKm", odometerKm)
        .put("partialTankFill", false)
        .put("eventAt", eventAt)
        .put("recordedAt", recordedAt)
        .put("location", JSONObject.NULL)

    companion object {
        private const val DATABASE_NAME = "sam-travels-driver.db"
    }
}

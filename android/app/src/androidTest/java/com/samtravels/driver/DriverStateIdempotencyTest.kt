package com.samtravels.driver

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateIdempotencyTest {
    private val startedAt = "2026-12-27T09:00:00.000+05:30"

    @Test
    fun replayingCommittedShiftCommandReturnsExistingReceiptWithoutRepeatingWrite() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        val database = DriverStateDatabase(context)
        try {
            val shift = activeShift("idempotent-shift", "idle", startedAt)
            val first = database.saveShift(shift, "idempotent-shift-command")
            val replay = database.saveShift(JSONObject(shift.toString()), "idempotent-shift-command")

            assertEquals("committed", first.getString("outcome"))
            assertEquals("already-committed", replay.getString("outcome"))
            assertEquals(first.getString("committedAt"), replay.getString("committedAt"))
            assertEquals("idle", database.getActiveShift()?.getString("driverState"))
            assertEquals(1, operationCount(database))

            val conflictingPayload = JSONObject(shift.toString()).put("startOdometerKm", 12001.0)
            val conflict = assertThrows(IllegalArgumentException::class.java) {
                database.saveShift(conflictingPayload, "idempotent-shift-command")
            }
            assertEquals(true, conflict.message?.contains("already used for a different command"))
            assertEquals("idle", database.getActiveShift()?.getString("driverState"))
            assertEquals(1, operationCount(database))
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test
    fun replayingCommittedFuelCommandDoesNotDuplicateFuelOrReceipt() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        val database = DriverStateDatabase(context)
        try {
            val shift = activeShift("idempotent-fuel-shift", "idle", startedAt)
            database.saveShift(shift, "idempotent-fuel-shift-start")
            val entry = JSONObject()
                .put("id", "idempotent-fuel-entry")
                .put("shiftId", "idempotent-fuel-shift")
                .put("fuelType", "cng")
                .put("quantityKg", 5.0)
                .put("pricePerKg", 78.0)
                .put("totalAmount", 390.0)
                .put("odometerKm", 12001.0)
                .put("partialTankFill", false)
                .put("eventAt", "2026-12-27T09:10:00.000+05:30")
                .put("recordedAt", "2026-12-27T09:10:01.000+05:30")
                .put("location", JSONObject.NULL)

            val first = database.saveFuelEntry(entry, "idempotent-fuel-command")
            val replay = database.saveFuelEntry(JSONObject(entry.toString()), "idempotent-fuel-command")

            assertEquals("committed", first.getString("outcome"))
            assertEquals("already-committed", replay.getString("outcome"))
            assertEquals(first.getString("committedAt"), replay.getString("committedAt"))
            assertEquals(1, database.getAllFuelEntries().count { it.getString("id") == "idempotent-fuel-entry" })
            assertEquals(2, operationCount(database))

            val conflictingPayload = JSONObject(entry.toString()).put("partialTankFill", true)
            val conflict = assertThrows(IllegalArgumentException::class.java) {
                database.saveFuelEntry(conflictingPayload, "idempotent-fuel-command")
            }
            assertEquals(true, conflict.message?.contains("already used for a different command"))
            assertEquals(1, database.getAllFuelEntries().count { it.getString("id") == "idempotent-fuel-entry" })
            assertEquals(2, operationCount(database))
            assertNotNull(database.getActiveShift())
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    private fun activeShift(id: String, state: String, enteredAt: String) = JSONObject()
        .put("id", id)
        .put("startedAt", startedAt)
        .put("startOdometerKm", 12000.0)
        .put("endedAt", JSONObject.NULL)
        .put("endOdometerKm", JSONObject.NULL)
        .put("status", "active")
        .put("driverState", state)
        .put("stateEnteredAt", enteredAt)
        .put("pickupLegStartedAt", enteredAt)
        .put("pickupLocation", JSONObject.NULL)
        .put("pickupArrivalLocation", JSONObject.NULL)
        .put("startLocation", JSONObject.NULL)
        .put("endLocation", JSONObject.NULL)
        .put("activeTripId", JSONObject.NULL)

    private fun operationCount(database: DriverStateDatabase): Int =
        database.writableDatabase.rawQuery("SELECT COUNT(*) FROM operations", null).use { cursor ->
            cursor.moveToFirst()
            cursor.getInt(0)
        }
}

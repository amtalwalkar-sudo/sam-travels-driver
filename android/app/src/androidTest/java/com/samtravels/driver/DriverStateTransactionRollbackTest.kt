package com.samtravels.driver

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateTransactionRollbackTest {
    private val startedAt = "2026-12-27T09:00:00.000+05:30"
    private val pickupStartedAt = "2026-12-27T09:10:00.000+05:30"
    private val arrivedAt = "2026-12-27T09:20:00.000+05:30"
    private val passengerStartedAt = "2026-12-27T09:25:00.000+05:30"

    @Test
    fun failedOperationReceiptRollsBackShiftAndMultiTableTripWrites() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        val database = DriverStateDatabase(context)
        try {
            database.writableDatabase.execSQL(
                """
                CREATE TRIGGER fail_operation_receipt
                BEFORE INSERT ON operations
                BEGIN
                    SELECT RAISE(ABORT, 'forced-operation-receipt-failure');
                END
                """.trimIndent(),
            )

            val failedShiftWrite = runCatching {
                database.saveShift(activeShift("rollback-shift", "idle", startedAt, startedAt), "rollback-shift-op")
            }
            assertTrue("The injected receipt failure must reach the caller.", failedShiftWrite.isFailure)
            assertNull("The shift row must roll back with its operation receipt.", database.getActiveShift())
            assertEquals(0, operationCount(database))

            database.writableDatabase.execSQL("DROP TRIGGER fail_operation_receipt")
            val shiftId = "trip-rollback-shift"
            database.saveShift(activeShift(shiftId, "idle", startedAt, startedAt), "trip-rollback-idle")
            database.saveShift(
                activeShift(shiftId, "going-to-pickup", pickupStartedAt, pickupStartedAt),
                "trip-rollback-pickup",
            )
            database.saveShift(
                activeShift(shiftId, "at-pickup", arrivedAt, pickupStartedAt),
                "trip-rollback-arrival",
            )

            database.writableDatabase.execSQL(
                """
                CREATE TRIGGER fail_operation_receipt
                BEFORE INSERT ON operations
                BEGIN
                    SELECT RAISE(ABORT, 'forced-operation-receipt-failure');
                END
                """.trimIndent(),
            )

            val tripId = "rollback-trip"
            val nextShift = activeShift(
                shiftId,
                "passenger-onboard",
                passengerStartedAt,
                pickupStartedAt,
            ).put("activeTripId", tripId)
            val trip = JSONObject()
                .put("id", tripId)
                .put("shiftId", shiftId)
                .put("pickupLegStartedAt", pickupStartedAt)
                .put("pickupArrivedAt", arrivedAt)
                .put("passengerStartedAt", passengerStartedAt)
                .put("endedAt", JSONObject.NULL)
                .put("status", "in-progress")
                .put("fareAmount", JSONObject.NULL)
                .put("tollAmount", JSONObject.NULL)
                .put("parkingAmount", JSONObject.NULL)
                .put("fareSubmittedAt", JSONObject.NULL)
                .put("locationSnapshots", JSONObject())

            val failedTripTransition = runCatching {
                database.saveTripTransition(nextShift, trip, "rollback-trip-op")
            }
            assertTrue("The injected receipt failure must abort the trip transition.", failedTripTransition.isFailure)
            assertEquals("at-pickup", database.getActiveShift()?.getString("driverState"))
            assertNull("The trip insert must roll back with the shift update.", database.getTripById(tripId))
            assertEquals(3, operationCount(database))

            val fuelEntry = JSONObject()
                .put("id", "rollback-fuel")
                .put("shiftId", shiftId)
                .put("fuelType", "cng")
                .put("quantityKg", 5.0)
                .put("pricePerKg", 78.0)
                .put("totalAmount", 390.0)
                .put("odometerKm", 12010.0)
                .put("partialTankFill", false)
                .put("eventAt", "2026-12-27T09:30:00.000+05:30")
                .put("recordedAt", "2026-12-27T09:30:01.000+05:30")
                .put("location", JSONObject.NULL)
            val failedFuelWrite = runCatching {
                database.saveFuelEntry(fuelEntry, "rollback-fuel-op")
            }
            assertTrue("The injected receipt failure must abort the fuel write.", failedFuelWrite.isFailure)
            assertEquals(
                "The fuel row must roll back with its operation receipt.",
                0,
                database.getAllFuelEntries().count { it.getString("id") == "rollback-fuel" },
            )
            assertEquals("A failed fuel write must not leave an operation receipt.", 3, operationCount(database))
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    private fun activeShift(
        id: String,
        state: String,
        stateEnteredAt: String,
        pickupLegStartedAt: String,
    ) = JSONObject()
        .put("id", id)
        .put("startedAt", startedAt)
        .put("startOdometerKm", 12000.0)
        .put("endedAt", JSONObject.NULL)
        .put("endOdometerKm", JSONObject.NULL)
        .put("status", "active")
        .put("driverState", state)
        .put("stateEnteredAt", stateEnteredAt)
        .put("pickupLegStartedAt", pickupLegStartedAt)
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

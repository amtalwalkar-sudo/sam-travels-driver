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
    @Test
    fun canonicalJsonMatchesBrowserGoldenEncoding() {
        val value = JSONObject()
            .put("z", 78)
            .put("nested", JSONObject().put("y", JSONObject.NULL).put("a", "ride"))
            .put("list", org.json.JSONArray().put(2).put(JSONObject().put("b", true).put("a", 1)))

        assertEquals(
            """{"list":[2,{"a":1,"b":true}],"nested":{"a":"ride","y":null},"z":78}""",
            DriverOperationReceipts.canonicalJson(value),
        )
    }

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

    @Test
    fun replayingCommittedTripStartReturnsExistingReceiptWithoutRepeatingTransition() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        val database = DriverStateDatabase(context)
        try {
            val shiftId = "idempotent-trip-shift"
            val tripId = "idempotent-trip"
            val pickupAt = "2026-12-27T09:10:00.000+05:30"
            val arrivalAt = "2026-12-27T09:20:00.000+05:30"
            val boardedAt = "2026-12-27T09:25:00.000+05:30"

            database.saveShift(activeShift(shiftId, "idle", startedAt), "idempotent-trip-idle")
            database.saveShift(
                activeShift(shiftId, "going-to-pickup", pickupAt).put("pickupLegStartedAt", pickupAt),
                "idempotent-trip-pickup",
            )
            database.saveShift(
                activeShift(shiftId, "at-pickup", arrivalAt).put("pickupLegStartedAt", pickupAt),
                "idempotent-trip-arrival",
            )

            val trip = JSONObject()
                .put("id", tripId)
                .put("shiftId", shiftId)
                .put("pickupLegStartedAt", pickupAt)
                .put("pickupArrivedAt", arrivalAt)
                .put("passengerStartedAt", boardedAt)
                .put("endedAt", JSONObject.NULL)
                .put("status", "in-progress")
                .put("fareAmount", JSONObject.NULL)
                .put("tollAmount", JSONObject.NULL)
                .put("parkingAmount", JSONObject.NULL)
                .put("fareSubmittedAt", JSONObject.NULL)
                .put("locationSnapshots", JSONObject())
            val passengerOnboard = activeShift(shiftId, "passenger-onboard", boardedAt)
                .put("pickupLegStartedAt", pickupAt)
                .put("activeTripId", tripId)

            val first = database.saveTripTransition(passengerOnboard, trip, "idempotent-trip-start")
            val replay = database.saveTripTransition(
                JSONObject(passengerOnboard.toString()),
                JSONObject(trip.toString()),
                "idempotent-trip-start",
            )

            assertEquals("committed", first.getString("outcome"))
            assertEquals("already-committed", replay.getString("outcome"))
            assertEquals(first.getString("committedAt"), replay.getString("committedAt"))
            assertEquals("passenger-onboard", database.getActiveShift()?.getString("driverState"))
            assertEquals(tripId, database.getActiveShift()?.getString("activeTripId"))
            assertEquals("in-progress", database.getTripById(tripId)?.getString("status"))
            assertEquals(4, operationCount(database))

            val conflictingTrip = JSONObject(trip.toString()).put("locationSnapshots", JSONObject().put("rideStarted", "different"))
            val conflict = assertThrows(IllegalArgumentException::class.java) {
                database.saveTripTransition(passengerOnboard, conflictingTrip, "idempotent-trip-start")
            }
            assertEquals(true, conflict.message?.contains("already used for a different command"))
            assertEquals("passenger-onboard", database.getActiveShift()?.getString("driverState"))
            assertEquals("in-progress", database.getTripById(tripId)?.getString("status"))
            assertEquals(4, operationCount(database))
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test
    fun replayingCommittedFareSubmissionDoesNotCompleteTripTwice() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        val database = DriverStateDatabase(context)
        try {
            val shiftId = "idempotent-fare-shift"
            val tripId = "idempotent-fare-trip"
            val pickupAt = "2026-12-27T09:10:00.000+05:30"
            val arrivalAt = "2026-12-27T09:20:00.000+05:30"
            val boardedAt = "2026-12-27T09:25:00.000+05:30"
            val endedAt = "2026-12-27T09:35:00.000+05:30"
            val fareAt = "2026-12-27T09:36:00.000+05:30"
            database.saveShift(activeShift(shiftId, "idle", startedAt), "fare-idle")
            database.saveShift(
                activeShift(shiftId, "going-to-pickup", pickupAt).put("pickupLegStartedAt", pickupAt),
                "fare-pickup",
            )
            database.saveShift(
                activeShift(shiftId, "at-pickup", arrivalAt).put("pickupLegStartedAt", pickupAt),
                "fare-arrival",
            )
            val trip = JSONObject()
                .put("id", tripId).put("shiftId", shiftId)
                .put("pickupLegStartedAt", pickupAt).put("pickupArrivedAt", arrivalAt)
                .put("passengerStartedAt", boardedAt).put("endedAt", JSONObject.NULL)
                .put("status", "in-progress").put("fareAmount", JSONObject.NULL)
                .put("tollAmount", JSONObject.NULL).put("parkingAmount", JSONObject.NULL)
                .put("fareSubmittedAt", JSONObject.NULL).put("locationSnapshots", JSONObject())
            val onboardShift = activeShift(shiftId, "passenger-onboard", boardedAt)
                .put("pickupLegStartedAt", pickupAt).put("activeTripId", tripId)
            database.saveTripTransition(onboardShift, trip, "fare-trip-start")

            val endedTrip = JSONObject(trip.toString())
                .put("endedAt", endedAt).put("status", "awaiting-fare")
            val pendingShift = activeShift(shiftId, "fare-pending", endedAt)
                .put("pickupLegStartedAt", pickupAt).put("activeTripId", tripId)
            database.saveTripTransition(pendingShift, endedTrip, "fare-trip-end")

            val completedTrip = JSONObject(endedTrip.toString())
                .put("status", "completed")
                .put("fareAmount", 0.0).put("tollAmount", 0.0).put("parkingAmount", 0.0)
                .put("fareSubmittedAt", fareAt)
            val idleShift = activeShift(shiftId, "idle", fareAt)
                .put("pickupLegStartedAt", fareAt)
            val first = database.saveTripTransition(idleShift, completedTrip, "fare-submit-operation")
            val replay = database.saveTripTransition(
                JSONObject(idleShift.toString()),
                JSONObject(completedTrip.toString()),
                "fare-submit-operation",
            )

            assertEquals("committed", first.getString("outcome"))
            assertEquals("already-committed", replay.getString("outcome"))
            assertEquals(first.getString("committedAt"), replay.getString("committedAt"))
            assertEquals("idle", database.getActiveShift()?.getString("driverState"))
            assertEquals("completed", database.getTripById(tripId)?.getString("status"))
            assertEquals(6, operationCount(database))

            val conflictingFare = JSONObject(completedTrip.toString()).put("fareAmount", 1.0)
            assertThrows(IllegalArgumentException::class.java) {
                database.saveTripTransition(idleShift, conflictingFare, "fare-submit-operation")
            }
            assertEquals(6, operationCount(database))
            assertEquals(0.0, database.getTripById(tripId)?.getDouble("fareAmount") ?: -1.0, 0.0)
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test
    fun replayingCancellationAndCorrectionReturnsExistingReceipts() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        val database = DriverStateDatabase(context)
        try {
            val shiftId = "idempotent-cancel-shift"
            val pickupAt = "2026-12-27T09:10:00.000+05:30"
            val arrivalAt = "2026-12-27T09:20:00.000+05:30"
            val eventAt = "2026-12-27T09:21:00.000+05:30"
            val recordedAt = "2026-12-27T09:21:01.000+05:30"
            database.saveShift(activeShift(shiftId, "idle", startedAt), "cancel-idle")
            database.saveShift(
                activeShift(shiftId, "going-to-pickup", pickupAt).put("pickupLegStartedAt", pickupAt),
                "cancel-pickup",
            )
            database.saveShift(
                activeShift(shiftId, "at-pickup", arrivalAt).put("pickupLegStartedAt", pickupAt),
                "cancel-arrival",
            )

            val cancellation = JSONObject()
                .put("id", "idempotent-cancellation")
                .put("shiftId", shiftId)
                .put("pickupLegStartedAt", pickupAt)
                .put("pickupArrivedAt", arrivalAt)
                .put("cancellationType", "driver")
                .put("feeAmount", 0.0)
                .put("eventAt", eventAt)
                .put("recordedAt", recordedAt)
                .put("location", JSONObject.NULL)
                .put("pickupArrivalLocation", JSONObject.NULL)
            val idleShift = activeShift(shiftId, "idle", recordedAt)
                .put("pickupLegStartedAt", recordedAt)
            val firstCancellation = database.saveCancellationTransition(
                idleShift, cancellation, "cancel-operation",
            )
            val replayCancellation = database.saveCancellationTransition(
                JSONObject(idleShift.toString()),
                JSONObject(cancellation.toString()),
                "cancel-operation",
            )
            assertEquals("committed", firstCancellation.getString("outcome"))
            assertEquals("already-committed", replayCancellation.getString("outcome"))
            assertEquals(firstCancellation.getString("committedAt"), replayCancellation.getString("committedAt"))
            assertEquals(1, database.getAllCancellations().size)
            assertEquals("idle", database.getActiveShift()?.getString("driverState"))
            assertEquals(4, operationCount(database))

            val correction = JSONObject()
                .put("id", "idempotent-cancellation-correction")
                .put("targetType", "cancellation")
                .put("targetId", "idempotent-cancellation")
                .put("field", "feeAmount")
                .put("previousValue", 0.0)
                .put("correctedValue", 25.0)
                .put("reason", "Verified receipt amount")
                .put("recordedAt", "2026-12-27T09:22:00.000+05:30")
            val firstCorrection = database.saveCorrection(correction, "cancel-correction-operation")
            val replayCorrection = database.saveCorrection(
                JSONObject(correction.toString()),
                "cancel-correction-operation",
            )
            assertEquals("committed", firstCorrection.getString("outcome"))
            assertEquals("already-committed", replayCorrection.getString("outcome"))
            assertEquals(firstCorrection.getString("committedAt"), replayCorrection.getString("committedAt"))
            assertEquals(5, operationCount(database))
            assertEquals(
                1,
                database.writableDatabase.rawQuery("SELECT COUNT(*) FROM corrections", null).use { cursor ->
                    cursor.moveToFirst()
                    cursor.getInt(0)
                },
            )
            val conflictingCorrection = JSONObject(correction.toString()).put("correctedValue", 30.0)
            assertThrows(IllegalArgumentException::class.java) {
                database.saveCorrection(conflictingCorrection, "cancel-correction-operation")
            }
            assertEquals(5, operationCount(database))
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }

    @Test
    fun replayingTripAndFuelCorrectionsPreservesReceiptsHistoryAndSourceRecords() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        val database = DriverStateDatabase(context)
        try {
            val shiftId = "correction-replay-shift"
            val tripId = "correction-replay-trip"
            val pickupAt = "2026-12-27T09:10:00.000+05:30"
            val arrivalAt = "2026-12-27T09:20:00.000+05:30"
            val boardedAt = "2026-12-27T09:25:00.000+05:30"
            val endedAt = "2026-12-27T09:35:00.000+05:30"
            val fareAt = "2026-12-27T09:40:00.000+05:30"

            database.saveShift(activeShift(shiftId, "idle", startedAt), "correction-replay-idle")
            database.saveShift(
                activeShift(shiftId, "going-to-pickup", pickupAt).put("pickupLegStartedAt", pickupAt),
                "correction-replay-pickup",
            )
            database.saveShift(
                activeShift(shiftId, "at-pickup", arrivalAt).put("pickupLegStartedAt", pickupAt),
                "correction-replay-arrival",
            )

            val trip = JSONObject()
                .put("id", tripId)
                .put("shiftId", shiftId)
                .put("pickupLegStartedAt", pickupAt)
                .put("pickupArrivedAt", arrivalAt)
                .put("passengerStartedAt", boardedAt)
                .put("endedAt", JSONObject.NULL)
                .put("status", "in-progress")
                .put("fareAmount", JSONObject.NULL)
                .put("tollAmount", JSONObject.NULL)
                .put("parkingAmount", JSONObject.NULL)
                .put("fareSubmittedAt", JSONObject.NULL)
                .put("locationSnapshots", JSONObject())
            val onboardShift = activeShift(shiftId, "passenger-onboard", boardedAt)
                .put("pickupLegStartedAt", pickupAt)
                .put("activeTripId", tripId)
            database.saveTripTransition(onboardShift, trip, "correction-replay-trip-start")

            val endedTrip = JSONObject(trip.toString())
                .put("endedAt", endedAt)
                .put("status", "awaiting-fare")
            val pendingShift = activeShift(shiftId, "fare-pending", endedAt)
                .put("pickupLegStartedAt", pickupAt)
                .put("activeTripId", tripId)
            database.saveTripTransition(pendingShift, endedTrip, "correction-replay-trip-end")

            val completedTrip = JSONObject(endedTrip.toString())
                .put("status", "completed")
                .put("fareAmount", 500.0)
                .put("tollAmount", 20.0)
                .put("parkingAmount", 10.0)
                .put("fareSubmittedAt", fareAt)
            val idleShift = activeShift(shiftId, "idle", fareAt)
                .put("pickupLegStartedAt", fareAt)
            database.saveTripTransition(idleShift, completedTrip, "correction-replay-fare-submit")

            val fuel = JSONObject()
                .put("id", "correction-replay-fuel")
                .put("shiftId", JSONObject.NULL)
                .put("fuelType", "cng")
                .put("quantityKg", 5.0)
                .put("pricePerKg", 78.0)
                .put("totalAmount", 390.0)
                .put("odometerKm", 12010.0)
                .put("partialTankFill", false)
                .put("eventAt", "2026-12-27T09:45:00.000+05:30")
                .put("recordedAt", "2026-12-27T09:46:00.000+05:30")
                .put("location", JSONObject.NULL)
            database.saveFuelEntry(fuel, "correction-replay-fuel-seed")

            fun correction(
                id: String,
                targetType: String,
                targetId: String,
                field: String,
                previous: Double,
                corrected: Double,
                at: String,
            ) = JSONObject()
                .put("id", id)
                .put("targetType", targetType)
                .put("targetId", targetId)
                .put("field", field)
                .put("previousValue", previous)
                .put("correctedValue", corrected)
                .put("reason", "Verified source receipt")
                .put("recordedAt", at)

            val cases = listOf(
                Triple(
                    correction("trip-fare-correction", "trip", tripId, "fareAmount", 500.0, 550.0, "2026-12-27T09:50:00.000+05:30"),
                    "trip-fare-correction-command",
                    "fareAmount",
                ),
                Triple(
                    correction("trip-toll-correction", "trip", tripId, "tollAmount", 20.0, 25.0, "2026-12-27T09:51:00.000+05:30"),
                    "trip-toll-correction-command",
                    "tollAmount",
                ),
                Triple(
                    correction("trip-parking-correction", "trip", tripId, "parkingAmount", 10.0, 15.0, "2026-12-27T09:52:00.000+05:30"),
                    "trip-parking-correction-command",
                    "parkingAmount",
                ),
                Triple(
                    correction("fuel-price-correction", "fuel", fuel.getString("id"), "pricePerKg", 78.0, 80.0, "2026-12-27T09:53:00.000+05:30"),
                    "fuel-price-correction-command",
                    "pricePerKg",
                ),
                Triple(
                    correction("fuel-total-correction", "fuel", fuel.getString("id"), "totalAmount", 390.0, 400.0, "2026-12-27T09:54:00.000+05:30"),
                    "fuel-total-correction-command",
                    "totalAmount",
                ),
                Triple(
                    correction("fuel-odometer-correction", "fuel", fuel.getString("id"), "odometerKm", 12010.0, 12012.0, "2026-12-27T09:55:00.000+05:30"),
                    "fuel-odometer-correction-command",
                    "odometerKm",
                ),
            )

            cases.forEach { (payload, commandId, field) ->
                val first = database.saveCorrection(payload, commandId)
                val replay = database.saveCorrection(JSONObject(payload.toString()), commandId)
                assertEquals("committed", first.getString("outcome"))
                assertEquals("already-committed", replay.getString("outcome"))
                assertEquals(first.getString("committedAt"), replay.getString("committedAt"))

                val conflicting = JSONObject(payload.toString())
                    .put("correctedValue", payload.getDouble("correctedValue") + 1.0)
                assertThrows(IllegalArgumentException::class.java) {
                    database.saveCorrection(conflicting, commandId)
                }
                assertEquals(field, database.getAllCorrections().last { it.getString("id") == payload.getString("id") }.getString("field"))
            }

            val corrections = database.getAllCorrections()
            assertEquals(6, corrections.size)
            assertEquals(
                listOf("fareAmount", "tollAmount", "parkingAmount", "pricePerKg", "totalAmount", "odometerKm"),
                corrections.map { it.getString("field") },
            )
            assertEquals(13, operationCount(database))
            assertEquals(500.0, database.getTripById(tripId)?.getDouble("fareAmount") ?: -1.0, 0.0)
            assertEquals(20.0, database.getTripById(tripId)?.getDouble("tollAmount") ?: -1.0, 0.0)
            assertEquals(10.0, database.getTripById(tripId)?.getDouble("parkingAmount") ?: -1.0, 0.0)
            val persistedFuel = database.getAllFuelEntries().single { it.getString("id") == fuel.getString("id") }
            assertEquals(78.0, persistedFuel.getDouble("pricePerKg"), 0.0)
            assertEquals(390.0, persistedFuel.getDouble("totalAmount"), 0.0)
            assertEquals(12010.0, persistedFuel.getDouble("odometerKm"), 0.0)
            assertEquals(5.0, persistedFuel.getDouble("quantityKg"), 0.0)

            val staleTripCorrection = correction(
                "stale-trip-fare-correction", "trip", tripId, "fareAmount",
                500.0, 575.0, "2026-12-27T09:56:00.000+05:30",
            )
            val staleTrip = assertThrows(IllegalArgumentException::class.java) {
                database.saveCorrection(staleTripCorrection, "stale-trip-correction-command")
            }
            assertEquals("correction-stale-value", staleTrip.message)
            val staleFuelCorrection = correction(
                "stale-fuel-price-correction", "fuel", fuel.getString("id"), "pricePerKg",
                78.0, 82.0, "2026-12-27T09:57:00.000+05:30",
            )
            val staleFuel = assertThrows(IllegalArgumentException::class.java) {
                database.saveCorrection(staleFuelCorrection, "stale-fuel-correction-command")
            }
            assertEquals("correction-stale-value", staleFuel.message)
            assertEquals(6, database.getAllCorrections().size)
            assertEquals(13, operationCount(database))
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

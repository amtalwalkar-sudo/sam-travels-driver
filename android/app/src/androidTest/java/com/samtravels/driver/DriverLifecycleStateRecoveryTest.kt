package com.samtravels.driver

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverLifecycleStateRecoveryTest {
    @Test
    fun databaseReopenRestoresEveryCommittedActiveWorkflowStateWithoutReplayingActions() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)

        val start = "2026-12-27T09:00:00.000+05:30"
        val pickup = "2026-12-27T09:10:00.000+05:30"
        val arrival = "2026-12-27T09:20:00.000+05:30"
        val passenger = "2026-12-27T09:25:00.000+05:30"
        val tripEnd = "2026-12-27T09:35:00.000+05:30"
        val fareSaved = "2026-12-27T09:36:00.000+05:30"
        val shiftId = "lifecycle-recovery-shift"
        val tripId = "lifecycle-recovery-trip"
        var database = DriverStateDatabase(context)

        fun reopenAndAssert(expectedState: String, expectedTripId: String? = null) {
            database.close()
            database = DriverStateDatabase(context)
            val restored = database.getActiveShift()
            assertNotNull("An active shift must survive database reopen.", restored)
            assertEquals(expectedState, restored?.getString("driverState"))
            assertEquals(expectedTripId, restored?.optString("activeTripId")?.takeUnless { it == "null" || it.isBlank() })
            assertTrue(
                "The overlay recovery policy must accept the persisted $expectedState state.",
                DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(restored?.toRecoveryState(), true),
            )
        }

        fun shift(state: String, enteredAt: String, pickupStartedAt: String, activeTrip: String? = null) =
            JSONObject()
                .put("id", shiftId)
                .put("startedAt", start)
                .put("startOdometerKm", 12000.0)
                .put("endedAt", JSONObject.NULL)
                .put("endOdometerKm", JSONObject.NULL)
                .put("status", "active")
                .put("driverState", state)
                .put("stateEnteredAt", enteredAt)
                .put("pickupLegStartedAt", pickupStartedAt)
                .put("pickupLocation", JSONObject.NULL)
                .put("pickupArrivalLocation", JSONObject.NULL)
                .put("startLocation", JSONObject.NULL)
                .put("endLocation", JSONObject.NULL)
                .put("activeTripId", activeTrip ?: JSONObject.NULL)

        try {
            database.saveShift(shift("idle", start, start), "recovery-idle")
            reopenAndAssert("idle")

            database.saveShift(shift("going-to-pickup", pickup, pickup), "recovery-pickup")
            reopenAndAssert("going-to-pickup")

            database.saveShift(shift("at-pickup", arrival, pickup), "recovery-arrival")
            reopenAndAssert("at-pickup")

            val startedTrip = JSONObject()
                .put("id", tripId)
                .put("shiftId", shiftId)
                .put("pickupLegStartedAt", "2026-12-27T03:40:00.000Z")
                .put("pickupArrivedAt", arrival)
                .put("passengerStartedAt", passenger)
                .put("endedAt", JSONObject.NULL)
                .put("status", "in-progress")
                .put("fareAmount", JSONObject.NULL)
                .put("tollAmount", JSONObject.NULL)
                .put("parkingAmount", JSONObject.NULL)
                .put("fareSubmittedAt", JSONObject.NULL)
                .put("locationSnapshots", JSONObject())
            database.saveTripTransition(
                shift("passenger-onboard", passenger, "2026-12-27T03:40:00.000Z", tripId),
                startedTrip,
                "recovery-passenger-onboard",
            )
            reopenAndAssert("passenger-onboard", tripId)

            val endedTrip = JSONObject(startedTrip.toString())
                .put("endedAt", tripEnd)
                .put("status", "awaiting-fare")
            database.saveTripTransition(
                shift("fare-pending", tripEnd, pickup, tripId),
                endedTrip,
                "recovery-fare-pending",
            )
            reopenAndAssert("fare-pending", tripId)

            val completedTrip = JSONObject(endedTrip.toString())
                .put("status", "completed")
                .put("fareAmount", 0.0)
                .put("tollAmount", 0.0)
                .put("parkingAmount", 0.0)
                .put("fareSubmittedAt", fareSaved)
            database.saveTripTransition(
                shift("idle", fareSaved, fareSaved),
                completedTrip,
                "recovery-fare-completed",
            )
            reopenAndAssert("idle")
            assertEquals("completed", database.getTripById(tripId)?.getString("status"))
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }
}

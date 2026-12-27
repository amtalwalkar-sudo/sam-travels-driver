package com.samtravels.driver

import android.content.Intent
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Exercises the real manifest receiver -> foreground service recovery path.
 * This is an Android lifecycle integration test, not a substitute for a
 * physical-device reboot or an OS force-kill test.
 */
@RunWith(AndroidJUnit4::class)
class DriverLifecycleReceiverTest {
    @Test
    fun bootAndPackageReplacementRestoreOverlayFromCommittedActiveShift() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        val preserveFixture = InstrumentationRegistry.getArguments()
            .getString("preserveRecoveryFixture") == "true"
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)

        val database = DriverStateDatabase(context)
        try {
            val startedAt = "2026-12-27T09:00:00.000+05:30"
            val pickupStartedAt = "2026-12-27T09:10:00.000+05:30"
            val arrivedAt = "2026-12-27T09:20:00.000+05:30"
            val passengerStartedAt = "2026-12-27T09:25:00.000+05:30"
            val shiftId = "receiver-recovery-shift"
            val tripId = "receiver-recovery-trip"

            fun shift(state: String, enteredAt: String, activeTripId: String? = null) =
                JSONObject()
                    .put("id", shiftId)
                    .put("startedAt", startedAt)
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
                    .put("activeTripId", activeTripId ?: JSONObject.NULL)

            database.saveShift(shift("idle", startedAt), "receiver-recovery-idle")
            database.saveShift(
                shift("going-to-pickup", pickupStartedAt),
                "receiver-recovery-pickup",
            )
            database.saveShift(
                shift("at-pickup", arrivedAt),
                "receiver-recovery-arrival",
            )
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
            database.saveTripTransition(
                shift("passenger-onboard", passengerStartedAt, tripId),
                trip,
                "receiver-recovery-passenger-onboard",
            )
        } finally {
            database.close()
        }

        try {
            val receiver = DriverLifecycleReceiver()
            receiver.onReceive(context, Intent(Intent.ACTION_BOOT_COMPLETED))
            assertTrue(
                "Boot recovery must start the overlay service from the committed active shift.",
                awaitServiceRunning(expected = true),
            )

            context.stopService(Intent(context, DriverOverlayService::class.java))
            assertTrue(
                "The test must observe service teardown before simulating the next lifecycle event.",
                awaitServiceRunning(expected = false),
            )

            receiver.onReceive(context, Intent(Intent.ACTION_MY_PACKAGE_REPLACED))
            assertTrue(
                "Package replacement recovery must recreate the overlay service.",
                awaitServiceRunning(expected = true),
            )

            val reopened = DriverStateDatabase(context)
            try {
                val restored = reopened.getActiveShift()
                assertNotNull("Recovery must not consume or complete the active shift.", restored)
                assertTrue(
                    "Recovery must leave the committed passenger-trip state unchanged.",
                    restored != null &&
                        restored.optString("driverState") == "passenger-onboard" &&
                        restored.optString("activeTripId") == "receiver-recovery-trip",
                )
            } finally {
                reopened.close()
            }
        } finally {
            if (!preserveFixture) {
                context.stopService(Intent(context, DriverOverlayService::class.java))
                awaitServiceRunning(expected = false)
                context.deleteDatabase(databaseName)
            }
        }

        // In the dedicated lifecycle CI invocation, keep this same target app
        // process and its already-started service alive while the host observes
        // and kills the process. Do not launch a second startForegroundService()
        // request from another instrumentation session: Android applies the
        // foreground-start deadline to that duplicate request as well.
        if (preserveFixture) SystemClock.sleep(180_000L)
    }

    @Test
    fun keepForegroundServiceAliveForExternalProcessDeathCheck() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        // The preceding receiver test seeds the committed active-shift fixture.
        // Start the service from the target app process immediately before the
        // host kills that process. This makes the process-death test independent
        // of whether Android retained a service across instrumentation sessions.
        context.startForegroundService(Intent(context, DriverOverlayService::class.java))
        assertTrue(
            "The foreground service must be running before the host kills its process.",
            awaitServiceRunning(expected = true),
        )
        SystemClock.sleep(180_000L)
    }

    private fun awaitServiceRunning(expected: Boolean): Boolean {
        val deadline = SystemClock.elapsedRealtime() + 10_000L
        while (SystemClock.elapsedRealtime() < deadline) {
            if (DriverOverlayServiceState.isRunning == expected) return true
            SystemClock.sleep(50L)
        }
        return DriverOverlayServiceState.isRunning == expected
    }
}

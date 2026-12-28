package com.samtravels.driver

import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import java.time.Instant
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Host-controlled two-phase tests for real app-private fare/cancellation drafts.
 *
 * The host runs a prepare phase, starts the real app process, kills that process
 * without clearing app data, waits for START_STICKY recovery, then runs the
 * matching restore-and-submit phase in a fresh instrumentation invocation.
 */
@RunWith(AndroidJUnit4::class)
class DriverOverlayDraftProcessDeathTest {
    private val databaseName = "sam-travels-driver.db"
    private val fareShiftId = "process-death-fare-shift"
    private val fareTripId = "process-death-fare-trip"
    private val cancellationShiftId = "process-death-cancellation-shift"

    @Test
    fun prepareFareDraftForHostProcessDeath() {
        requireHostPhase("prepare-fare")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        seedFarePendingFixture(context)
        openAppAndOverlay(context)

        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val prompt = device.wait(
            Until.findObject(By.textContains("FARE ENTRY REQUIRED")),
            15_000,
        )
        assertNotNull("The fare-pending action must be available before process death", prompt)
        prompt!!.click()
        assertNotNull(
            "The real shared fare form must open",
            device.wait(Until.findObject(By.clazz(WebView::class.java)), 10_000),
        )
        val fareInput = device.wait(
            Until.findObject(By.res("fare-amount")),
            5_000,
        )
        assertNotNull("The fare amount input must be visible", fareInput)
        fareInput!!.setText("123.45")

        val preferences = context.getSharedPreferences("driver-fare-drafts", 0)
        assertEquals(
            "The real form bridge must durably persist the fare before process death",
            "123.45",
            awaitPreference(
                preferences,
                "draft:$fareShiftId:$fareTripId:fare",
                "123.45",
            ),
        )
        // Leave the real form open. The host now terminates the app process.
    }

    @Test
    fun restoreFareDraftAfterHostProcessDeathAndSubmitOnce() {
        requireHostPhase("restore-fare")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val beforeReceipts = operationCount(context)
        val farePreferences = context.getSharedPreferences("driver-fare-drafts", 0)
        val fareDraftKey = "draft:$fareShiftId:$fareTripId:fare"
        assertEquals(
            "The fare draft must still be on disk before the fresh app process starts (package=${context.packageName}, keys=${farePreferences.all.keys})",
            "123.45",
            farePreferences.getString(fareDraftKey, null),
        )
        openAppAndOverlay(context)
        assertEquals(
            "Starting the app and sticky service must not clear the fare draft",
            "123.45",
            farePreferences.getString(fareDraftKey, null),
        )

        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val prompt = device.wait(
            Until.findObject(By.textContains("FARE ENTRY REQUIRED")),
            15_000,
        )
        assertNotNull("The persisted fare-pending workflow must be restored", prompt)
        prompt!!.click()
        assertNotNull(
            "The shared fare form must reopen after process death",
            device.wait(Until.findObject(By.clazz(WebView::class.java)), 10_000),
        )
        val fareInput = device.wait(
            Until.findObject(By.res("fare-amount")),
            5_000,
        )
        assertNotNull("The restored fare amount input must be visible", fareInput)
        // Android WebView's accessibility node for input[type=number]
        // does not reliably expose its DOM value through UiObject2.text.
        // Verify the exact app-private draft survived and that the real form
        // hydrated a non-empty value (Save Fare is disabled while empty).
        assertEquals(
            "The original fare draft value must survive app-process death",
            "123.45",
            context.getSharedPreferences("driver-fare-drafts", 0)
                .getString("draft:$fareShiftId:$fareTripId:fare", null),
        )
        val save = device.wait(Until.findObject(By.text("Save Fare")), 5_000)
        assertNotNull("The restored fare must remain submittable", save)
        assertTrue("The restored fare value must enable the real Save Fare action", save!!.isEnabled)
        save.click()

        // The bridge completes asynchronously. Wait for the authoritative
        // SQLite state transition, not for a guessed UI delay.
        val fareCommitDeadline = System.currentTimeMillis() + 15_000L
        var observedTripStatus: String? = null
        var observedShiftState: String? = null
        while (System.currentTimeMillis() < fareCommitDeadline) {
            val verificationDatabase = DriverStateDatabase(context)
            try {
                observedTripStatus = verificationDatabase.getTripById(fareTripId)?.optString("status")
                observedShiftState = verificationDatabase.getActiveShift()?.optString("driverState")
            } finally {
                verificationDatabase.close()
            }
            if (observedTripStatus == "completed" && observedShiftState == "idle") break
            Thread.sleep(250)
        }
        assertEquals("The fare must be durably committed after form submission", "completed", observedTripStatus)
        assertEquals("The committed fare must return the active shift to Idle", "idle", observedShiftState)

        val database = DriverStateDatabase(context)
        try {
            val trip = database.getTripById(fareTripId)
            assertNotNull("The original trip must remain present", trip)
            assertEquals("completed", trip!!.getString("status"))
            assertEquals(123.45, trip.getDouble("fareAmount"), 0.0)
            assertEquals("idle", database.getActiveShift()?.getString("driverState"))
            assertEquals(
                "One fare submission must create exactly one durable operation receipt",
                beforeReceipts + 1,
                operationCount(database),
            )
            assertEquals(
                "Exactly one trip record for this fixture must remain",
                1,
                database.getAllTrips().count { it.getString("id") == fareTripId },
            )
        } finally {
            database.close()
            clearFixture(context)
        }
    }

    @Test
    fun prepareCancellationDraftForHostProcessDeath() {
        requireHostPhase("prepare-cancellation")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val pickupStartedAt = seedAtPickupFixture(context)
        openAppAndOverlay(context)

        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val cancel = device.wait(Until.findObject(By.text("CANCEL PICKUP")), 15_000)
        assertNotNull("The At Pickup cancellation action must be available", cancel)
        cancel!!.click()
        assertNotNull(
            "The real shared cancellation form must open",
            device.wait(Until.findObject(By.clazz(WebView::class.java)), 10_000),
        )
        val driverChoice = device.wait(
            Until.findObject(By.text("Driver cancellation")),
            5_000,
        )
        assertNotNull("The driver cancellation choice must be available", driverChoice)
        driverChoice!!.click()
        // Use the form's explicit zero-fee action rather than relying on
        // WebView accessibility exposure of input[type=number].
        val zeroFee = device.wait(
            Until.findObject(By.text("No fee — ₹0")),
            5_000,
        )
        assertNotNull("The zero-fee cancellation action must be available", zeroFee)
        zeroFee!!.click()

        val preferences = context.getSharedPreferences("driver-cancellation-drafts", 0)
        val key = "draft:$cancellationShiftId:$pickupStartedAt"
        assertEquals(
            "The selected cancellation type must be durably stored before process death",
            "driver",
            awaitPreference(preferences, "$key:type", "driver"),
        )
        assertEquals(
            "The real form bridge must synchronously persist the cancellation fee",
            "0",
            awaitPreference(preferences, "$key:fee", "0"),
        )
        // Leave the real form open. The host now terminates the app process.
    }

    @Test
    fun restoreCancellationDraftAfterHostProcessDeathAndSubmitOnce() {
        requireHostPhase("restore-cancellation")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val beforeReceipts = operationCount(context)
        openAppAndOverlay(context)

        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val cancel = device.wait(Until.findObject(By.text("CANCEL PICKUP")), 15_000)
        assertNotNull("The committed At Pickup state must be restored", cancel)
        cancel!!.click()
        assertNotNull(
            "The shared cancellation form must reopen after process death",
            device.wait(Until.findObject(By.clazz(WebView::class.java)), 10_000),
        )
        val save = device.wait(
            Until.findObject(By.text("Save cancellation")),
            5_000,
        )
        assertNotNull("The restored cancellation must remain submittable", save)
        assertTrue(
            "The restored zero-fee draft must enable cancellation submission",
            save!!.isEnabled,
        )
        save!!.click()

        // The bridge completes asynchronously. Wait for the atomic business
        // record/state transition before checking the durable receipt count.
        val cancellationCommitDeadline = System.currentTimeMillis() + 15_000L
        var observedCancellationCount = 0
        var observedCancellationShiftState: String? = null
        while (System.currentTimeMillis() < cancellationCommitDeadline) {
            val verificationDatabase = DriverStateDatabase(context)
            try {
                observedCancellationCount = verificationDatabase.getAllCancellations().size
                observedCancellationShiftState =
                    verificationDatabase.getActiveShift()?.optString("driverState")
            } finally {
                verificationDatabase.close()
            }
            if (observedCancellationCount == 1 && observedCancellationShiftState == "idle") break
            Thread.sleep(250)
        }
        assertEquals("The cancellation must be durably committed after form submission", 1, observedCancellationCount)
        assertEquals("The committed cancellation must return the active shift to Idle", "idle", observedCancellationShiftState)

        val database = DriverStateDatabase(context)
        try {
            val cancellations = database.getAllCancellations()
            assertEquals("Exactly one cancellation business record must be committed", 1, cancellations.size)
            assertEquals("driver", cancellations.single().getString("cancellationType"))
            assertEquals(0.0, cancellations.single().getDouble("feeAmount"), 0.0)
            assertEquals("idle", database.getActiveShift()?.getString("driverState"))
            assertEquals(
                "One cancellation submission must create exactly one durable operation receipt",
                beforeReceipts + 1,
                operationCount(database),
            )
        } finally {
            database.close()
            clearFixture(context)
        }
    }

    private fun requireHostPhase(expected: String) {
        assumeTrue(
            "This phase is invoked only by the host-controlled process-death script",
            InstrumentationRegistry.getArguments().getString("hostDraftRecoveryPhase") == expected,
        )
    }

    private fun openAppAndOverlay(context: android.content.Context) {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
        assertNotNull("The app launch intent must exist", launchIntent)
        launchIntent!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        context.startActivity(launchIntent)
        val serviceIntent = Intent(context, DriverOverlayService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(serviceIntent)
        } else {
            context.startService(serviceIntent)
        }
        UiDevice.getInstance(InstrumentationRegistry.getInstrumentation()).pressHome()
    }

    private fun seedFarePendingFixture(context: android.content.Context) {
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        context.getSharedPreferences("driver-fare-drafts", 0).edit().clear().commit()
        val database = DriverStateDatabase(context)
        try {
            val startedAt = Instant.now().minusSeconds(900).toString()
            val pickupAt = Instant.now().minusSeconds(800).toString()
            val arrivedAt = Instant.now().minusSeconds(700).toString()
            val boardedAt = Instant.now().minusSeconds(600).toString()
            val endedAt = Instant.now().minusSeconds(300).toString()
            database.saveShift(shift(fareShiftId, "idle", startedAt, startedAt), "process-death-fare-idle")
            database.saveShift(
                shift(fareShiftId, "going-to-pickup", startedAt, pickupAt)
                    .put("pickupLegStartedAt", pickupAt),
                "process-death-fare-pickup",
            )
            database.saveShift(
                shift(fareShiftId, "at-pickup", startedAt, arrivedAt)
                    .put("pickupLegStartedAt", pickupAt),
                "process-death-fare-arrival",
            )
            val trip = JSONObject()
                .put("id", fareTripId)
                .put("shiftId", fareShiftId)
                .put("pickupLegStartedAt", pickupAt)
                .put("pickupArrivedAt", arrivedAt)
                .put("passengerStartedAt", boardedAt)
                .put("endedAt", JSONObject.NULL)
                .put("status", "in-progress")
                .put("fareAmount", JSONObject.NULL)
                .put("tollAmount", JSONObject.NULL)
                .put("parkingAmount", JSONObject.NULL)
                .put("fareSubmittedAt", JSONObject.NULL)
                .put("locationSnapshots", JSONObject())
            database.saveTripTransition(
                shift(fareShiftId, "passenger-onboard", startedAt, boardedAt)
                    .put("pickupLegStartedAt", pickupAt)
                    .put("activeTripId", fareTripId),
                trip,
                "process-death-fare-trip-start",
            )
            database.saveTripTransition(
                shift(fareShiftId, "fare-pending", startedAt, endedAt)
                    .put("pickupLegStartedAt", pickupAt)
                    .put("activeTripId", fareTripId),
                JSONObject(trip.toString())
                    .put("endedAt", endedAt)
                    .put("status", "awaiting-fare"),
                "process-death-fare-trip-end",
            )
        } finally {
            database.close()
        }
    }

    /**
     * WebView JavaScript-interface callbacks may be scheduled just after the
     * UIAutomator click returns. Poll the durable preference itself (not UI
     * state) with a bounded deadline before asserting the saved draft.
     */
    private fun awaitPreference(
        preferences: android.content.SharedPreferences,
        key: String,
        expected: String,
    ): String? {
        val deadline = SystemClock.uptimeMillis() + 5_000
        var actual = preferences.getString(key, null)
        while (actual != expected && SystemClock.uptimeMillis() < deadline) {
            SystemClock.sleep(50)
            actual = preferences.getString(key, null)
        }
        return actual
    }

    private fun seedAtPickupFixture(context: android.content.Context): String {
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)
        context.getSharedPreferences("driver-cancellation-drafts", 0).edit().clear().commit()
        val pickupInstant = Instant.now().minusSeconds(600)
        val startedAt = pickupInstant.minusSeconds(900).toString()
        val pickupAt = pickupInstant.toString()
        val arrivedAt = pickupInstant.plusSeconds(120).toString()
        val database = DriverStateDatabase(context)
        try {
            database.saveShift(
                shift(cancellationShiftId, "idle", startedAt, startedAt),
                "process-death-cancel-idle",
            )
            database.saveShift(
                shift(cancellationShiftId, "going-to-pickup", startedAt, pickupAt)
                    .put("pickupLegStartedAt", pickupAt),
                "process-death-cancel-pickup",
            )
            database.saveShift(
                shift(cancellationShiftId, "at-pickup", startedAt, arrivedAt)
                    .put("pickupLegStartedAt", pickupAt),
                "process-death-cancel-arrival",
            )
        } finally {
            database.close()
        }
        return pickupAt
    }

    private fun shift(id: String, state: String, startedAt: String, enteredAt: String) = JSONObject()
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

    private fun operationCount(context: android.content.Context): Int {
        val database = DriverStateDatabase(context)
        return try {
            operationCount(database)
        } finally {
            database.close()
        }
    }

    private fun operationCount(database: DriverStateDatabase): Int =
        database.writableDatabase.rawQuery("SELECT COUNT(*) FROM operations", null).use { cursor ->
            cursor.moveToFirst()
            cursor.getInt(0)
        }

    private fun clearFixture(context: android.content.Context) {
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.getSharedPreferences("driver-fare-drafts", 0).edit().clear().commit()
        context.getSharedPreferences("driver-cancellation-drafts", 0).edit().clear().commit()
        context.deleteDatabase(databaseName)
    }

}

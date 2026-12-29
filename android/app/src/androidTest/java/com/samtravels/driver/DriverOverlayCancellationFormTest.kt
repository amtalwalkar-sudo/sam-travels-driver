package com.samtravels.driver

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.Until
import java.time.Instant
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverOverlayCancellationFormTest {
    @Test
    fun opensAndSavesZeroFeeCancellationWithoutClosingTheApp() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val device = UiDevice.getInstance(instrumentation)
        val databaseName = "sam-travels-driver.db"

        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)

        val startedAt = Instant.now().minusSeconds(600).toString()
        val pickupStartedAt = Instant.now().minusSeconds(300).toString()
        val arrivedAt = Instant.now().minusSeconds(120).toString()
        val shiftId = "overlay-cancellation-test-shift"
        val database = DriverStateDatabase(context)
        try {
            val idle = JSONObject()
                .put("id", shiftId)
                .put("startedAt", startedAt)
                .put("startOdometerKm", 12000)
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
            database.saveShift(idle, "overlay-test-start")

            val goingToPickup = JSONObject(idle.toString())
                .put("driverState", "going-to-pickup")
                .put("stateEnteredAt", pickupStartedAt)
                .put("pickupLegStartedAt", pickupStartedAt)
            database.saveShift(goingToPickup, "overlay-test-pickup")

            val atPickup = JSONObject(goingToPickup.toString())
                .put("driverState", "at-pickup")
                .put("stateEnteredAt", arrivedAt)
            database.saveShift(atPickup, "overlay-test-arrival")
        } finally {
            database.close()
        }

        try {
            val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
            assertNotNull("The app launch intent must exist", launchIntent)
            launchIntent!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launchIntent)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(Intent(context, DriverOverlayService::class.java))
            } else {
                context.startService(Intent(context, DriverOverlayService::class.java))
            }

            val cancelButton = device.wait(
                Until.findObject(By.text("CANCEL PICKUP")),
                15_000,
            )
            assertNotNull("The At Pickup overlay action should appear", cancelButton)
            cancelButton!!.click()

            val sharedFormWebView = device.wait(
                Until.findObject(By.clazz(WebView::class.java)),
                10_000,
            )
            assertNotNull("The overlay form must use the shared React WebView renderer", sharedFormWebView)

            val formHeading = device.wait(
                Until.findObject(By.text("Cancel pickup")),
                10_000,
            )
            assertNotNull("The shared cancellation form should be visible", formHeading)

            val driverChoice = device.wait(
                Until.findObject(By.text("Driver cancellation")),
                5_000,
            )
            assertNotNull("The cancellation type choices should be visible", driverChoice)
            driverChoice!!.click()
            // The numeric field auto-focuses and opens the IME. Dismiss it so
            // the zero-fee action is actually visible and receives the tap.
            device.pressBack()
            device.waitForIdle()

            val draftKey = "draft:$shiftId:$pickupStartedAt"

            // Exercise the form's explicit zero-fee action; the WebView's
            // accessibility tree does not consistently expose the number input.
            val zeroFee = device.wait(
                Until.findObject(By.text("No fee — ₹0")),
                5_000,
            )
            assertNotNull("The zero-fee cancellation action should be visible", zeroFee)
            zeroFee!!.click()
            assertEquals(
                "The real form bridge must durably persist the zero fee before the keyboard is dismissed.",
                "0",
                awaitDraftValue(context, draftKey, "feeAmount", "0"),
            )
            assertEquals(
                "The selected cancellation type must be durable before the form is dismissed.",
                "driver",
                awaitDraftValue(context, draftKey, "cancellationType", "driver"),
            )
            val closeForm = device.wait(
                Until.findObject(By.text("Keep current pickup")),
                5_000,
            )
            assertNotNull("Cancellation form must close without losing the pending pickup", closeForm)
            closeForm!!.click()

            val cancelAgain = device.wait(
                Until.findObject(By.text("CANCEL PICKUP")),
                5_000,
            )
            assertNotNull("The At Pickup action must remain available after closing the form", cancelAgain)
            cancelAgain!!.click()
            assertNotNull(
                "The cancellation form must reopen with its saved draft",
                device.wait(Until.findObject(By.text("Cancel pickup")), 5_000),
            )
            device.pressBack()
            assertEquals("driver", awaitDraftValue(context, draftKey, "cancellationType", "driver"))
            assertEquals("0", awaitDraftValue(context, draftKey, "feeAmount", "0"))

            val receiptsBeforeSubmit = operationCount(context)
            setShiftState(context, shiftId, "idle")
            val firstSaveAttempt = device.wait(
                Until.findObject(By.text("Save cancellation")),
                5_000,
            )
            assertNotNull("The cancellation save action should be visible", firstSaveAttempt)
            assertTrue("The restored cancellation draft must enable submission", firstSaveAttempt!!.isEnabled)
            firstSaveAttempt!!.click()

            val saveError = device.wait(
                Until.findObject(
                    By.textContains("Could not save"),
                ),
                5_000,
            )
            assertNotNull("A rejected cancellation commit must leave a visible retryable error", saveError)
            assertEquals("driver", awaitDraftValue(context, draftKey, "cancellationType", "driver"))
            assertEquals("0", awaitDraftValue(context, draftKey, "feeAmount", "0"))
            val failedDatabase = DriverStateDatabase(context)
            try {
                assertEquals("A failed save must not create a cancellation.", 0, failedDatabase.getAllCancellations().size)
                assertEquals(
                    "A failed save must not create an operation receipt.",
                    receiptsBeforeSubmit,
                    operationCount(failedDatabase),
                )
            } finally {
                failedDatabase.close()
            }

            setShiftState(context, shiftId, "at-pickup")
            val retrySave = device.wait(
                Until.findObject(By.text("Save cancellation")),
                5_000,
            )
            assertNotNull("The cancellation action must be available for retry", retrySave)
            retrySave!!.click()
            device.waitForIdle()

            // Wait for the durable SQLite transition before checking its visual projection.
            val persistenceDeadline = System.currentTimeMillis() + 15_000L
            var persistedState: String? = null
            while (System.currentTimeMillis() < persistenceDeadline) {
                val persistedDatabase = DriverStateDatabase(context)
                try {
                    persistedState = persistedDatabase.getActiveShift()?.optString("driverState")
                } finally {
                    persistedDatabase.close()
                }
                if (persistedState == "idle") break
                device.waitForIdle(250)
                Thread.sleep(250)
            }
            assertEquals("The cancellation must durably return the shift to Idle", "idle", persistedState)

            val idleOverlay = device.wait(
                Until.findObject(By.textContains("IDLE")),
                5_000,
            )
            assertNotNull("The overlay should return to Idle after saving", idleOverlay)

            val persistedDatabase = DriverStateDatabase(context)
            try {
                val cancellations = persistedDatabase.getAllCancellations()
                assertEquals("Exactly one cancellation should be persisted", 1, cancellations.size)
                assertEquals("driver", cancellations.first().getString("cancellationType"))
                assertEquals(0.0, cancellations.first().getDouble("feeAmount"), 0.0)
                assertEquals("idle", persistedDatabase.getActiveShift()?.getString("driverState"))
                assertEquals(
                    "A failed attempt followed by one retry must create one cancellation receipt.",
                    receiptsBeforeSubmit + 1,
                    operationCount(persistedDatabase),
                )
            } finally {
                persistedDatabase.close()
            }
        } finally {
            context.stopService(Intent(context, DriverOverlayService::class.java))
            context.deleteDatabase(databaseName)
        }
    }

    private fun awaitDraftValue(
        context: Context,
        draftKey: String,
        field: String,
        expected: String,
    ): String? {
        val file = context.filesDir.resolve("driver-cancellation-drafts.json")
        val deadline = SystemClock.uptimeMillis() + 5_000L
        var actual: String? = null
        while (SystemClock.uptimeMillis() < deadline) {
            actual = runCatching {
                JSONObject(file.readText()).optJSONObject(draftKey)?.optString(field)
            }.getOrNull()
            if (actual == expected) return actual
            SystemClock.sleep(50L)
        }
        return actual
    }

    private fun setShiftState(context: Context, shiftId: String, state: String) {
        val database = DriverStateDatabase(context)
        try {
            database.writableDatabase.execSQL(
                "UPDATE shifts SET driver_state = ? WHERE id = ?",
                arrayOf(state, shiftId),
            )
        } finally {
            database.close()
        }
    }

    private fun operationCount(context: Context): Int {
        val database = DriverStateDatabase(context)
        return try {
            operationCount(database)
        } finally {
            database.close()
        }
    }

    private fun operationCount(database: DriverStateDatabase): Int =
        database.readableDatabase.rawQuery("SELECT COUNT(*) FROM operations", null).use { cursor ->
            cursor.moveToFirst()
            cursor.getInt(0)
        }


}

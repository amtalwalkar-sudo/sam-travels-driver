package com.samtravels.driver

import android.content.Intent
import android.os.Build
import android.widget.EditText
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

            // The shared WebView can replace its accessibility tree after a choice is
            // selected. Re-query the input on every attempt instead of retaining a stale node.
            var feeEntered = false
            repeat(5) {
                if (feeEntered) return@repeat
                val feeInput = device.wait(
                    Until.findObject(By.clazz(EditText::class.java)),
                    2_000,
                )
                assertNotNull("The cancellation fee input should be visible", feeInput)
                try {
                    feeInput!!.click()
                    feeInput.setText("0")
                    feeEntered = true
                } catch (_: StaleObjectException) {
                    device.waitForIdle()
                }
            }
            assertEquals("The cancellation fee input should accept zero", true, feeEntered)
            device.pressBack()
            device.waitForIdle()

            val saveButton = device.wait(
                Until.findObject(By.text("Save cancellation")),
                5_000,
            )
            assertNotNull("The cancellation save action should be visible", saveButton)
            saveButton!!.click()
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
            } finally {
                persistedDatabase.close()
            }
        } finally {
            context.stopService(Intent(context, DriverOverlayService::class.java))
            context.deleteDatabase(databaseName)
        }
    }
}

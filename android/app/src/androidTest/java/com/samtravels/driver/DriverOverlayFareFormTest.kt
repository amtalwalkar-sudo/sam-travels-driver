package com.samtravels.driver

import android.content.Intent
import android.os.Build
import android.widget.EditText
import android.webkit.WebView
import android.graphics.Rect
import android.util.Log
import android.view.accessibility.AccessibilityNodeInfo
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
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverOverlayFareFormTest {
    @Test
    fun fareTapOpensFormAndDraftSurvivesCloseBeforeZeroFareSave() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val device = UiDevice.getInstance(instrumentation)
        val databaseName = "sam-travels-driver.db"

        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)

        val now = Instant.now()
        val startedAt = now.minusSeconds(900).toString()
        val pickupStartedAt = now.minusSeconds(800).toString()
        val arrivedAt = now.minusSeconds(700).toString()
        val boardedAt = now.minusSeconds(600).toString()
        val tripEndedAt = now.minusSeconds(300).toString()
        val shiftId = "overlay-fare-test-shift"
        val tripId = "overlay-fare-test-trip"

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
            database.saveShift(idle, "overlay-fare-start")

            val goingToPickup = JSONObject(idle.toString())
                .put("driverState", "going-to-pickup")
                .put("stateEnteredAt", pickupStartedAt)
                .put("pickupLegStartedAt", pickupStartedAt)
            database.saveShift(goingToPickup, "overlay-fare-pickup")

            val atPickup = JSONObject(goingToPickup.toString())
                .put("driverState", "at-pickup")
                .put("stateEnteredAt", arrivedAt)
            database.saveShift(atPickup, "overlay-fare-arrival")

            val trip = JSONObject()
                .put("id", tripId)
                .put("shiftId", shiftId)
                .put("pickupLegStartedAt", pickupStartedAt)
                .put("pickupArrivedAt", arrivedAt)
                .put(
                    "locationSnapshots",
                    JSONObject()
                        .put("pickup", JSONObject.NULL)
                        .put("pickupArrived", JSONObject.NULL)
                        .put("rideStarted", JSONObject.NULL)
                        .put("rideEnded", JSONObject.NULL),
                )
                .put("passengerStartedAt", boardedAt)
                .put("endedAt", JSONObject.NULL)
                .put("status", "in-progress")
                .put("fareAmount", JSONObject.NULL)
                .put("tollAmount", JSONObject.NULL)
                .put("parkingAmount", JSONObject.NULL)
                .put("fareSubmittedAt", JSONObject.NULL)
            val passengerOnboard = JSONObject(atPickup.toString())
                .put("driverState", "passenger-onboard")
                .put("stateEnteredAt", boardedAt)
                .put("activeTripId", tripId)
            database.saveTripTransition(passengerOnboard, trip, "overlay-fare-trip-start")

            val endedTrip = JSONObject(trip.toString())
                .put("endedAt", tripEndedAt)
                .put("status", "awaiting-fare")
            val farePending = JSONObject(passengerOnboard.toString())
                .put("driverState", "fare-pending")
                .put("stateEnteredAt", tripEndedAt)
            database.saveTripTransition(farePending, endedTrip, "overlay-fare-trip-end")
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
            device.pressHome()

            val farePrompt = device.wait(
                Until.findObject(By.textContains("FARE ENTRY REQUIRED")),
                15_000,
            )
            assertNotNull("The fare-pending floating bar should appear", farePrompt)
            farePrompt!!.click()

            val sharedFormWebView = device.wait(
                Until.findObject(By.clazz(WebView::class.java)),
                10_000,
            )
            assertNotNull("The overlay form must use the shared React WebView renderer", sharedFormWebView)

            val fareHeading = device.wait(
                Until.findObject(By.text("Trip ended · Add fare")),
                10_000,
            )
            assertNotNull("The shared fare form should be visible", fareHeading)

            var fareInput = device.wait(
                Until.findObject(By.clazz(EditText::class.java)),
                5_000,
            )
            assertNotNull("The fare amount input should be visible", fareInput)
            fareInput!!.click()
            fareInput.setText("0")
            device.pressBack()

            // Verify the draft reached disk before killing the target process.
            val draftPreferences = context.getSharedPreferences("driver-fare-drafts", android.content.Context.MODE_PRIVATE)
            assertEquals(
                "The fare draft must be synchronously persisted before process death",
                "0",
                draftPreferences.getString("draft:$shiftId:$tripId:fare", null),
            )
            val originalPid = device.executeShellCommand("pidof ${context.packageName}")
                .trim()
                .split(Regex("\\s+"))
                .firstOrNull()
            assertNotNull("The app process must be running before the recovery test", originalPid)
            device.executeShellCommand("run-as ${context.packageName} kill -9 $originalPid")

            val farePromptAfterRecovery = device.wait(
                Until.findObject(By.textContains("FARE ENTRY REQUIRED")),
                30_000,
            )
            assertNotNull("The sticky overlay service must restore the fare action after process death", farePromptAfterRecovery)
            val recoveredPid = device.executeShellCommand("pidof ${context.packageName}")
                .trim()
                .split(Regex("\\s+"))
                .firstOrNull()
            assertNotNull("The app process must restart", recoveredPid)
            assertTrue("The fare draft must be restored by a new app process", originalPid != recoveredPid)
            farePromptAfterRecovery!!.click()

            fareInput = device.wait(
                Until.findObject(By.clazz(EditText::class.java)),
                5_000,
            )
            assertNotNull("The fare input should reopen", fareInput)
            assertTrue(
                "The persisted fare draft should still contain zero",
                fareInput!!.text?.startsWith("0") == true,
            )
            fareInput.click()

            val saveAgain = device.wait(
                Until.findObject(By.text("Save Fare")),
                5_000,
            )
            if (saveAgain == null) {
                Log.e("DriverOverlay", dumpAccessibilityWindows())
            }
            assertNotNull("Save Fare must remain reachable with the numeric keyboard open", saveAgain)
            saveAgain!!.click()

            val idleOverlay = device.wait(
                Until.findObject(By.textContains("IDLE")),
                15_000,
            )
            assertNotNull("The overlay should return to Idle after saving the fare", idleOverlay)

            val persistedDatabase = DriverStateDatabase(context)
            try {
                val savedTrip = persistedDatabase.getTripById(tripId)
                assertNotNull("The completed trip should remain persisted", savedTrip)
                assertEquals("completed", savedTrip!!.getString("status"))
                assertEquals(0.0, savedTrip.getDouble("fareAmount"), 0.0)
                assertEquals("idle", persistedDatabase.getActiveShift()?.getString("driverState"))
            } finally {
                persistedDatabase.close()
            }
        } finally {
            context.stopService(Intent(context, DriverOverlayService::class.java))
            context.deleteDatabase(databaseName)
        }
    }

    private fun dumpAccessibilityWindows(): String {
        val windows = InstrumentationRegistry.getInstrumentation().uiAutomation.windows
        return windows.joinToString("\n") { window ->
            val root = window.root
            if (root == null) {
                "window type=${window.type} has no root"
            } else {
                buildString {
                    appendNode(root, 0, intArrayOf(250))
                }
            }
        }
    }

    private fun StringBuilder.appendNode(
        node: AccessibilityNodeInfo,
        depth: Int,
        remainingNodes: IntArray,
    ) {
        if (depth > 12 || remainingNodes[0] <= 0) return
        remainingNodes[0] -= 1
        val bounds = Rect()
        node.getBoundsInScreen(bounds)
        append("  ".repeat(depth))
        append(
            "${node.className} text=${node.text} desc=${node.contentDescription} " +
                "bounds=$bounds visible=${node.isVisibleToUser} enabled=${node.isEnabled}\n",
        )
        for (index in 0 until node.childCount) {
            node.getChild(index)?.let {
                appendNode(it, depth + 1, remainingNodes)
            }
        }
    }
}

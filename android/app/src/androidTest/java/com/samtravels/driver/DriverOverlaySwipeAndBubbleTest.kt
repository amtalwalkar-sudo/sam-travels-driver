package com.samtravels.driver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.Until
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverOverlaySwipeAndBubbleTest {
    @Test
    fun fullWidthSwipeUsesSharedEngineAndBubbleCanDockAndExpandWithoutForegroundingApp() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext
        val device = UiDevice.getInstance(instrumentation)
        val databaseName = "sam-travels-driver.db"
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(databaseName)

        val startedAt = java.time.Instant.now().minusSeconds(120).toString()
        val database = DriverStateDatabase(context)
        try {
            val shift = JSONObject()
                .put("id", "overlay-swipe-shift")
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
            database.saveShift(shift, "overlay-swipe-start")
        } finally {
            database.close()
        }

        val stateEventLatch = CountDownLatch(1)
        val stateEventIntent = AtomicReference<Intent?>()
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(receiverContext: Context?, intent: Intent?) {
                stateEventIntent.set(intent)
                stateEventLatch.countDown()
            }
        }
        val eventFilter = IntentFilter(DriverOverlayService.ACTION_DRIVER_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= 33) {
            context.registerReceiver(receiver, eventFilter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(receiver, eventFilter)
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

            val density = context.resources.displayMetrics.density
            fun dp(value: Int): Int = (value * density).toInt()
            fun floatingBar() = device.wait(
                Until.findObject(By.descContains("Full-width swipe bar")),
                15_000,
            )
            fun timerBubble() = device.wait(
                Until.findObject(By.descContains("state timer bubble")),
                10_000,
            )
            fun timerBubbleDocked(left: Boolean) = run {
                val deadline = SystemClock.uptimeMillis() + 3_000L
                var current = device.findObject(By.descContains("state timer bubble"))
                while (SystemClock.uptimeMillis() < deadline) {
                    SystemClock.sleep(150L)
                    current = device.findObject(By.descContains("state timer bubble"))
                    val centerX = current?.visibleBounds?.centerX()
                    if (
                        centerX != null &&
                        (if (left) centerX < device.displayWidth / 2 else centerX > device.displayWidth / 2)
                    ) {
                        return@run current
                    }
                    SystemClock.sleep(100L)
                }
                current
            }
            fun assertMainAppNotForeground() {
                val resumed = device.executeShellCommand(
                    "dumpsys activity activities | grep -E 'mResumedActivity|topResumedActivity'",
                )
                val topResumedActivity = resumed.lineSequence()
                    .firstOrNull { it.trimStart().startsWith("topResumedActivity=") }
                    .orEmpty()
                assertFalse(
                    "The overlay must not foreground MainActivity: $topResumedActivity",
                    topResumedActivity.contains(context.packageName) &&
                        topResumedActivity.contains("MainActivity"),
                )
            }

            val bar = floatingBar()
            assertNotNull("The full-width overlay swipe bar should appear", bar)
            val initialBounds = bar!!.visibleBounds
            assertTrue(
                "The swipe surface must span almost the full display width.",
                initialBounds.width() >= device.displayWidth - dp(12),
            )
            assertTrue(
                "A horizontal drag across the bar should be accepted.",
                device.swipe(
                    initialBounds.left + dp(20),
                    initialBounds.centerY(),
                    initialBounds.right - dp(20),
                    initialBounds.centerY(),
                    20,
                ),
            )

            val goingToPickup = device.wait(
                Until.findObject(By.textContains("GOING TO PICKUP")),
                15_000,
            )
            assertNotNull("The swipe should advance through the shared Driver Operations Engine", goingToPickup)
            assertTrue(
                "A successful overlay transaction must publish a native state-change event.",
                stateEventLatch.await(5, TimeUnit.SECONDS),
            )
            val event = stateEventIntent.get()
            assertEquals("workflow", event?.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE_ENTITY))
            assertEquals("overlay", event?.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE_SOURCE))
            assertEquals("overlay-swipe-shift", event?.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE_SHIFT_ID))
            assertEquals("going-to-pickup", event?.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE))
            val persisted = DriverStateDatabase(context).use { it.getActiveShift() }
            assertEquals(
                "The event must be emitted only after the same SQLite transition is visible.",
                "going-to-pickup",
                persisted?.optString("driverState"),
            )
            assertTrue(
                "The same SQLite shift must reflect the swipe transition.",
                persisted?.optString("driverState") == "going-to-pickup",
            )
            assertMainAppNotForeground()

            val expandedBar = floatingBar()
            assertNotNull("The swipe bar should remain available after the transition", expandedBar)
            val expandedBounds = expandedBar!!.visibleBounds
            assertTrue(
                "Dragging the bar above the top edge should minimize it.",
                device.swipe(
                    expandedBounds.centerX(),
                    expandedBounds.bottom - dp(4),
                    expandedBounds.centerX(),
                    1,
                    20,
                ),
            )

            val bubble = timerBubble()
            assertNotNull("The state timer bubble should replace the swipe bar", bubble)
            val leftStart = bubble!!.visibleBounds
            assertTrue(
                "The timer bubble should be draggable to the left edge.",
                device.swipe(
                    leftStart.centerX(),
                    leftStart.centerY(),
                    dp(70),
                    leftStart.centerY(),
                    15,
                ),
            )
            val leftDocked = timerBubbleDocked(left = true)
                ?: throw AssertionError("The timer bubble should remain visible after docking left.")
            assertTrue(
                "The bubble should dock on the left half of the display.",
                leftDocked.visibleBounds.centerX() < device.displayWidth / 2,
            )

            val rightStart = leftDocked.visibleBounds
            assertTrue(
                "The timer bubble should be draggable to the right edge.",
                device.swipe(
                    rightStart.centerX(),
                    rightStart.centerY(),
                    device.displayWidth - dp(70),
                    rightStart.centerY(),
                    15,
                ),
            )
            val rightDocked = timerBubbleDocked(left = false)
                ?: throw AssertionError("The timer bubble should remain visible after docking right.")
            assertTrue(
                "The bubble should dock on the right half of the display.",
                rightDocked.visibleBounds.centerX() > device.displayWidth / 2,
            )

            rightDocked.click()
            assertNotNull("Tapping the timer bubble should restore the full-width swipe bar", floatingBar())
            assertMainAppNotForeground()
        } finally {
            context.unregisterReceiver(receiver)
            context.stopService(Intent(context, DriverOverlayService::class.java))
            context.deleteDatabase(databaseName)
        }
    }
}

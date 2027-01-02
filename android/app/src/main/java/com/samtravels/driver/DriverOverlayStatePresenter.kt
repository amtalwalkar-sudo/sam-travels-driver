package com.samtravels.driver

import android.content.Context
import android.graphics.drawable.GradientDrawable
import android.os.SystemClock
import java.time.Instant

/**
 * Derives overlay labels, elapsed timers and state presentation from persisted
 * driver state. It does not own windows, refresh scheduling or service lifecycle.
 */
internal class DriverOverlayStatePresenter(
    private val context: Context,
    private val database: DriverStateDatabase,
) {
    private var timerStateEnteredAt: String? = null
    private var timerElapsedBaselineSeconds = 0L
    private var timerElapsedBaselineRealtime = 0L

    fun currentState(): String = runCatching {
        database.getActiveShift()?.optString("driverState", "going-to-pickup")
            ?: "no-shift"
    }.getOrDefault("unavailable")


    fun overlayLabel(): String {
        val shift = try {
            database.getActiveShift()
        } catch (_: Exception) {
            return "SAM TRAVELS  •  STATUS UNAVAILABLE  •  TAP TO OPEN"
        }
        if (shift == null) return "SAM TRAVELS  •  NO ACTIVE SHIFT  •  TAP TO OPEN"

        val state = shift.optString("driverState", "going-to-pickup")
        val stateLabel = when (state) {
            "idle" -> "IDLE  ·  SWIPE → GO TO PICKUP"
            "going-to-pickup" -> "GOING TO PICKUP  ·  SWIPE → ARRIVED AT PICKUP"
            "at-pickup" -> "AT PICKUP  ·  SWIPE → START TRIP"
            "passenger-onboard" -> "PASSENGER TRIP  ·  SWIPE → END TRIP"
            "fare-pending" -> "FARE ENTRY REQUIRED  ·  TAP TO OPEN FORM"
            else -> "DRIVER STATE"
        }
        val enteredAt = shift.optString("stateEnteredAt", shift.optString("startedAt"))
        return "SAM TRAVELS  •  " + stateLabel + "  •  " + formatDuration(elapsedSecondsFor(enteredAt))
    }

    fun currentTimer(): String {
        val shift = runCatching { database.getActiveShift() }.getOrNull()
            ?: return "--:--"
        val enteredAt = shift.optString("stateEnteredAt", shift.optString("startedAt"))
        return formatDuration(elapsedSecondsFor(enteredAt))
    }

    /**
     * Recover elapsed time from the saved event timestamp once, then use the
     * monotonic Android clock so network time corrections cannot jump a timer.
     */
    @Synchronized
    fun elapsedSecondsFor(enteredAt: String): Long {
        if (timerStateEnteredAt != enteredAt || timerElapsedBaselineRealtime == 0L) {
            timerElapsedBaselineSeconds = OverlayTimerPolicy.baselineSeconds(
                enteredAt,
                Instant.now(),
            )
            timerStateEnteredAt = enteredAt
            timerElapsedBaselineRealtime = SystemClock.elapsedRealtime()
        }
        val monotonicDelta = SystemClock.elapsedRealtime() - timerElapsedBaselineRealtime
        return OverlayTimerPolicy.elapsedSeconds(
            timerElapsedBaselineSeconds,
            monotonicDelta,
        )
    }


    fun stateBackground(state: String, alpha: Int): GradientDrawable {
        val colour = when (state) {
            "idle" -> 0xCC354657.toInt()
            "going-to-pickup" -> 0xCC124F7D.toInt()
            "at-pickup" -> 0xCC79521A.toInt()
            "passenger-onboard" -> 0xCC1B6246.toInt()
            "fare-pending" -> 0xCC76511B.toInt()
            else -> 0xCC354657.toInt()
        }
        val withAlpha = (colour and 0x00FFFFFF) or (alpha shl 24)
        return GradientDrawable().apply {
            setColor(withAlpha)
            cornerRadius = dp(18).toFloat()
            setStroke(dp(1), 0x99FFFFFF.toInt())
        }
    }

    fun formatDuration(totalSeconds: Long): String {
        val hours = totalSeconds / 3600
        val minutes = (totalSeconds % 3600) / 60
        val seconds = totalSeconds % 60
        return "%02d:%02d:%02d".format(hours, minutes, seconds)
    }


    private fun dp(value: Int): Int =
        (value * context.resources.displayMetrics.density).toInt()
}

package com.samtravels.driver

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import java.time.Duration
import java.time.Instant
import kotlin.math.abs

/**
 * Floating companion to the PWA. It reads the same SQLite state and hands
 * gestures back to the PWA, where the shared TypeScript operations engine runs.
 */
class DriverOverlayService : Service() {
    private lateinit var windowManager: WindowManager
    private lateinit var database: DriverStateDatabase
    private var overlayView: View? = null
    private var bubbleView: TextView? = null
    private var stateLabel: TextView? = null
    private var cancellationButton: Button? = null
    private lateinit var refreshThread: HandlerThread
    private lateinit var refreshHandler: Handler
    private val mainHandler = Handler(Looper.getMainLooper())
    private var refreshRunnable: Runnable? = null

    override fun onCreate() {
        super.onCreate()
        database = DriverStateDatabase(applicationContext)
        DriverOverlayServiceState.isRunning = true
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        refreshThread = HandlerThread("driver-overlay-state").apply { start() }
        refreshHandler = Handler(refreshThread.looper)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!Settings.canDrawOverlays(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        startAsForeground()
        if (intent?.action == ACTION_MINIMIZE) {
            if (overlayView != null) minimizeOverlay()
            return START_STICKY
        }
        if (intent?.action == ACTION_EXPAND) {
            if (bubbleView != null) expandOverlay()
            else if (overlayView == null) showOverlay()
            return START_STICKY
        }
        if (overlayView == null && bubbleView == null) showOverlay()
        return START_STICKY
    }

    override fun onDestroy() {
        removeFloatingViews()
        refreshRunnable?.let { refreshHandler.removeCallbacks(it) }
        if (::refreshThread.isInitialized) refreshThread.quitSafely()
        if (::database.isInitialized) database.close()
        DriverOverlayServiceState.isRunning = false
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startAsForeground() {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    "Driver floating bar",
                    NotificationManager.IMPORTANCE_LOW,
                ),
            )
        }
        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
        val pendingIntent = launchIntent?.let {
            PendingIntent.getActivity(
                this,
                0,
                it.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
        }
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Sam Travels floating bar")
            .setContentText("The current driver state and timer are available over other apps.")
            .setOngoing(true)
            .setContentIntent(pendingIntent)
            .build()

        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun showOverlay() {
        val bar = TextView(this).apply {
            text = overlayLabel()
            textSize = 14f
            maxLines = 2
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(dp(20), dp(14), dp(20), dp(14))
            background = stateBackground(currentState(), 0xB8)
            contentDescription = "Full-width Sam Travels swipe bar. Swipe right to perform the current action. Drag vertically; drag above the top edge to minimize."
            setOnClickListener { openDriverWorkspace() }
        }

        val cancel = Button(this).apply {
            text = "CANCEL PICKUP"
            isAllCaps = true
            setOnClickListener { openDriverWorkspace("cancel-pickup") }
            visibility = if (canCancelPickup()) View.VISIBLE else View.GONE
            contentDescription = "Open cancellation entry from At Pickup"
        }

        val fuel = Button(this).apply {
            text = "FUEL"
            isAllCaps = true
            minWidth = dp(76)
            minHeight = dp(44)
            setOnClickListener { openDriverWorkspace("open-fuel-entry") }
            contentDescription = "Open fuel entry without changing the current driver state"
        }

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
            setPadding(dp(8), 0, dp(8), dp(6))
            addView(
                cancel,
                LinearLayout.LayoutParams(
                    0,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    1f,
                ),
            )
            addView(
                fuel,
                LinearLayout.LayoutParams(
                    dp(84),
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ),
            )
        }

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 0, 0, 0)
            background = GradientDrawable().apply {
                setColor(0xA814202C.toInt())
                cornerRadius = dp(16).toFloat()
            }
            addView(
                bar,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ),
            )
            addView(
                actionRow,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ),
            )
        }

        val params = overlayLayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            x = 0
            y = dp(140)
        }

        attachFullBarGesture(bar, container, params)
        windowManager.addView(container, params)
        overlayView = container
        stateLabel = bar
        cancellationButton = cancel
        startStateRefresh()
    }

    private fun attachFullBarGesture(
        bar: View,
        windowView: View,
        params: WindowManager.LayoutParams,
    ) {
        var downX = 0f
        var downY = 0f
        var startY = 0
        var movedVertically = false
        var actionTriggered = false

        bar.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    startY = params.y
                    movedVertically = false
                    actionTriggered = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (abs(dy) > dp(8) && abs(dy) > abs(dx)) {
                        movedVertically = true
                        params.y = startY + dy.toInt()
                        runCatching { windowManager.updateViewLayout(windowView, params) }
                    } else if (
                        dx > resources.displayMetrics.widthPixels * SWIPE_THRESHOLD &&
                        !actionTriggered
                    ) {
                        actionTriggered = true
                        performCurrentStateAction()
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (movedVertically && params.y < -dp(28)) {
                        minimizeOverlay()
                    } else if (!movedVertically && !actionTriggered) {
                        bar.performClick()
                    }
                    true
                }
                MotionEvent.ACTION_CANCEL -> true
                else -> true
            }
        }
    }

    private fun minimizeOverlay() {
        val old = overlayView ?: return
        runCatching { windowManager.removeView(old) }
        overlayView = null
        stateLabel = null
        cancellationButton = null
        showBubble()
        startStateRefresh()
    }

    private fun showBubble() {
        val bubble = TextView(this).apply {
            text = currentTimer()
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(8), dp(8), dp(8))
            background = stateBackground(currentState(), 0xE8)
            contentDescription = "Sam Travels state timer bubble. Tap to expand. Drag to dock at either screen edge."
            setOnClickListener { expandOverlay() }
        }
        val params = overlayLayoutParams(dp(BUBBLE_WIDTH_DP), dp(BUBBLE_HEIGHT_DP)).apply {
            gravity = Gravity.TOP or Gravity.END
            x = dp(4)
            y = dp(180)
        }
        attachBubbleGesture(bubble, params)
        windowManager.addView(bubble, params)
        bubbleView = bubble
    }

    private fun attachBubbleGesture(
        bubble: View,
        params: WindowManager.LayoutParams,
    ) {
        var downX = 0f
        var downY = 0f
        var moved = false

        bubble.setOnTouchListener { view, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (abs(dx) + abs(dy) > dp(8)) moved = true
                    if (moved) {
                        params.gravity = Gravity.TOP or Gravity.START
                        params.x = (event.rawX - dp(BUBBLE_WIDTH_DP) / 2).toInt()
                            .coerceIn(0, resources.displayMetrics.widthPixels - dp(BUBBLE_WIDTH_DP))
                        params.y = (event.rawY - dp(BUBBLE_HEIGHT_DP) / 2).toInt()
                            .coerceAtLeast(0)
                        runCatching { windowManager.updateViewLayout(view, params) }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) {
                        view.performClick()
                    } else {
                        val dockRight = event.rawX >= resources.displayMetrics.widthPixels / 2f
                        params.gravity = Gravity.TOP or (if (dockRight) Gravity.END else Gravity.START)
                        params.x = dp(4)
                        params.y = params.y.coerceAtLeast(0)
                        runCatching { windowManager.updateViewLayout(view, params) }
                    }
                    true
                }
                MotionEvent.ACTION_CANCEL -> true
                else -> true
            }
        }
    }

    private fun expandOverlay() {
        bubbleView?.let { runCatching { windowManager.removeView(it) } }
        bubbleView = null
        showOverlay()
    }

    private fun removeFloatingViews() {
        overlayView?.let { runCatching { windowManager.removeView(it) } }
        bubbleView?.let { runCatching { windowManager.removeView(it) } }
        overlayView = null
        bubbleView = null
    }

    private fun performCurrentStateAction() {
        when (currentState()) {
            "going-to-pickup" -> openDriverWorkspace("arrive-at-pickup")
            "at-pickup" -> openDriverWorkspace("start-trip")
            "passenger-onboard" -> openDriverWorkspace("end-trip")
            "fare-pending" -> openDriverWorkspace("open-fare-entry")
            else -> openDriverWorkspace()
        }
    }

    private fun currentState(): String = runCatching {
        database.getActiveShift()?.optString("driverState", "going-to-pickup")
            ?: "no-shift"
    }.getOrDefault("unavailable")

    private fun overlayLabel(): String {
        val shift = try {
            database.getActiveShift()
        } catch (_: Exception) {
            return "SAM TRAVELS  •  STATUS UNAVAILABLE  •  TAP TO OPEN"
        }
        if (shift == null) return "SAM TRAVELS  •  NO ACTIVE SHIFT  •  TAP TO OPEN"

        val state = shift.optString("driverState", "going-to-pickup")
        val stateLabel = when (state) {
            "going-to-pickup" -> "GOING TO PICKUP  ·  SWIPE → ARRIVED AT PICKUP"
            "at-pickup" -> "AT PICKUP  ·  SWIPE → START TRIP"
            "passenger-onboard" -> "PASSENGER TRIP  ·  SWIPE → END TRIP"
            "fare-pending" -> "FARE ENTRY REQUIRED  ·  TAP TO OPEN FORM"
            else -> "DRIVER STATE"
        }
        val enteredAt = shift.optString("stateEnteredAt", shift.optString("startedAt"))
        val elapsedSeconds = runCatching {
            Duration.between(Instant.parse(enteredAt), Instant.now()).seconds.coerceAtLeast(0)
        }.getOrDefault(0)
        return "SAM TRAVELS  •  " + stateLabel + "  •  " + formatDuration(elapsedSeconds)
    }

    private fun currentTimer(): String {
        val shift = runCatching { database.getActiveShift() }.getOrNull()
            ?: return "--:--"
        val enteredAt = shift.optString("stateEnteredAt", shift.optString("startedAt"))
        val elapsedSeconds = runCatching {
            Duration.between(Instant.parse(enteredAt), Instant.now()).seconds.coerceAtLeast(0)
        }.getOrDefault(0)
        return formatDuration(elapsedSeconds)
    }

    private fun stateBackground(state: String, alpha: Int): GradientDrawable {
        val colour = when (state) {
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

    private fun formatDuration(totalSeconds: Long): String {
        val hours = totalSeconds / 3600
        val minutes = (totalSeconds % 3600) / 60
        val seconds = totalSeconds % 60
        return "%02d:%02d:%02d".format(hours, minutes, seconds)
    }

    private fun startStateRefresh() {
        refreshRunnable?.let { refreshHandler.removeCallbacks(it) }
        val refresh = object : Runnable {
            override fun run() {
                val updatedLabel = overlayLabel()
                val updatedTimer = currentTimer()
                val state = currentState()
                mainHandler.post {
                    stateLabel?.let { label ->
                        if (label.text.toString() != updatedLabel) label.text = updatedLabel
                        label.background = stateBackground(state, 0xB8)
                    }
                    cancellationButton?.visibility =
                        if (canCancelPickup()) View.VISIBLE else View.GONE
                    bubbleView?.let { bubble ->
                        bubble.text = updatedTimer
                        bubble.background = stateBackground(state, 0xE8)
                    }
                }
                refreshHandler.postDelayed(this, STATE_REFRESH_INTERVAL_MS)
            }
        }
        refreshRunnable = refresh
        refreshHandler.postDelayed(refresh, STATE_REFRESH_INTERVAL_MS)
    }

    private fun canCancelPickup(): Boolean = runCatching {
        val shift = database.getActiveShift()
        shift != null && shift.optString("driverState") == "at-pickup"
    }.getOrDefault(false)

    private fun openDriverWorkspace(action: String? = null) {
        if (
            action == "cancel-pickup" ||
            action == "end-trip" ||
            action == "open-fare-entry" ||
            action == "open-fuel-entry"
        ) {
            if (overlayView != null) minimizeOverlay()
        }
        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP,
            )
            if (action != null) putExtra(EXTRA_OVERLAY_ACTION, action)
        }
        startActivity(intent)
    }

    private fun overlayLayoutParams(width: Int, height: Int): WindowManager.LayoutParams =
        WindowManager.LayoutParams(
            width,
            height,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                WindowManager.LayoutParams.TYPE_PHONE
            },
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        )

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    companion object {
        const val ACTION_START = "com.samtravels.driver.overlay.START"
        const val ACTION_STOP = "com.samtravels.driver.overlay.STOP"
        const val ACTION_EXPAND = "com.samtravels.driver.overlay.EXPAND"
        const val ACTION_MINIMIZE = "com.samtravels.driver.overlay.MINIMIZE"
        const val EXTRA_OVERLAY_ACTION = "samTravelsOverlayAction"
        private const val CHANNEL_ID = "driver-floating-bar"
        private const val NOTIFICATION_ID = 4102
        private const val STATE_REFRESH_INTERVAL_MS = 1_000L
        private const val SWIPE_THRESHOLD = 0.62f
        private const val BUBBLE_WIDTH_DP = 76
        private const val BUBBLE_HEIGHT_DP = 56
    }
}

internal object DriverOverlayServiceState {
    @Volatile
    var isRunning: Boolean = false
}

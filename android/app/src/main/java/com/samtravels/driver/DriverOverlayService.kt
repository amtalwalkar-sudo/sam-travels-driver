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

/**
 * Small, draggable, read-only overlay shell.
 *
 * It reads the same SQLite coordinator as the PWA bridge. Operational commands
 * remain owned by the TypeScript Driver Operations Engine in the main app.
 */
class DriverOverlayService : Service() {
    private lateinit var windowManager: WindowManager
    private lateinit var database: DriverStateDatabase
    private var overlayView: View? = null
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
        if (overlayView == null) showOverlay()
        return START_STICKY
    }

    override fun onDestroy() {
        overlayView?.let { view ->
            runCatching { windowManager.removeView(view) }
        }
        overlayView = null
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
        val label = TextView(this).apply {
            text = overlayLabel()
            textSize = 12f
            maxLines = 2
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(dp(18), dp(12), dp(18), dp(12))
            background = GradientDrawable().apply {
                setColor(0xEE14212B.toInt())
                cornerRadius = dp(28).toFloat()
                setStroke(dp(1), 0xFF58C58A.toInt())
            }
            contentDescription = "Sam Travels driver state and timer. Drag to move. Tap to open."
        }

        val cancelButton = Button(this).apply {
            text = "CANCEL PICKUP"
            isAllCaps = true
            setOnClickListener { openDriverWorkspace("cancel-pickup") }
            visibility = if (canCancelPickup()) View.VISIBLE else View.GONE
            contentDescription = "Open the cancellation form in Sam Travels"
        }
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(6), dp(4), dp(6), dp(4))
            background = GradientDrawable().apply {
                setColor(0xEE14212B.toInt())
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), 0xFF58C58A.toInt())
            }
            addView(label, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
            addView(cancelButton, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                WindowManager.LayoutParams.TYPE_PHONE
            },
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = dp(16)
            y = dp(180)
        }

        // Keep the button's click target available; only the label handles drag/tap.
        attachDragAndTap(label, container, params)
        windowManager.addView(container, params)
        overlayView = container
        stateLabel = label
        cancellationButton = cancelButton
        startStateRefresh()
    }

    private fun attachDragAndTap(
        view: View,
        windowView: View,
        params: WindowManager.LayoutParams,
    ) {
        view.setOnClickListener { openDriverWorkspace() }
        var startX = 0
        var startY = 0
        var touchX = 0f
        var touchY = 0f
        var moved = false

        view.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    startX = params.x
                    startY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchX).toInt()
                    val dy = (event.rawY - touchY).toInt()
                    if (kotlin.math.abs(dx) + kotlin.math.abs(dy) > dp(6)) {
                        moved = true
                    }
                    params.x = startX + dx
                    params.y = startY + dy
                    runCatching { windowManager.updateViewLayout(windowView, params) }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) view.performClick()
                    true
                }
                else -> true
            }
        }
    }

    private fun overlayLabel(): String {
        val shift = try {
            database.getActiveShift()
        } catch (_: Exception) {
            return "SAM TRAVELS  •  Status unavailable  •  Open"
        }
        if (shift == null) return "SAM TRAVELS  •  No active shift  •  Open"

        val state = shift.optString("driverState", "going-to-pickup")
        if (state == "fare-pending") {
            return "SAM TRAVELS  •  FARE ENTRY REQUIRED  •  Open"
        }
        val stateLabel = when (state) {
            "passenger-onboard" -> "START TRIP"
            else -> "GOING TO PICKUP"
        }
        val enteredAt = shift.optString("stateEnteredAt", shift.optString("startedAt"))
        val elapsedSeconds = runCatching {
            Duration.between(Instant.parse(enteredAt), Instant.now()).seconds.coerceAtLeast(0)
        }.getOrDefault(0)
        return "SAM TRAVELS  •  $stateLabel  •  ${formatDuration(elapsedSeconds)}  •  Open"
    }

    private fun formatDuration(totalSeconds: Long): String {
        val hours = totalSeconds / 3600
        val minutes = (totalSeconds % 3600) / 60
        val seconds = totalSeconds % 60
        return "%02d:%02d:%02d".format(hours, minutes, seconds)
    }

    /** Refreshes the read-only state and timer from the shared SQLite source of truth. */
    private fun startStateRefresh() {
        val refresh = object : Runnable {
            override fun run() {
                val updatedLabel = overlayLabel()
                mainHandler.post {
                    val label = stateLabel ?: return@post
                    if (label.text.toString() != updatedLabel) label.text = updatedLabel
                    cancellationButton?.visibility = if (canCancelPickup()) View.VISIBLE else View.GONE
                }
                refreshHandler.postDelayed(this, STATE_REFRESH_INTERVAL_MS)
            }
        }
        refreshRunnable = refresh
        refreshHandler.postDelayed(refresh, STATE_REFRESH_INTERVAL_MS)
    }

    private fun canCancelPickup(): Boolean = runCatching {
        val shift = database.getActiveShift()
        shift != null && shift.optString("driverState", "going-to-pickup") == "going-to-pickup"
    }.getOrDefault(false)

    private fun openDriverWorkspace(action: String? = null) {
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

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    companion object {
        const val ACTION_START = "com.samtravels.driver.overlay.START"
        const val ACTION_STOP = "com.samtravels.driver.overlay.STOP"
        const val EXTRA_OVERLAY_ACTION = "samTravelsOverlayAction"
        private const val CHANNEL_ID = "driver-floating-bar"
        private const val NOTIFICATION_ID = 4102
        private const val STATE_REFRESH_INTERVAL_MS = 1_000L
    }
}

/** Process-local service indicator used only for UI status, never business state. */
internal object DriverOverlayServiceState {
    @Volatile
    var isRunning: Boolean = false
}

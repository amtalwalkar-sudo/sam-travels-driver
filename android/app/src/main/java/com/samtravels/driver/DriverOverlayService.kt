package com.samtravels.driver

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager
import androidx.core.app.NotificationCompat

/**
 * Floating companion to the PWA. A private headless WebView runs the same
 * TypeScript DriverOperationsEngine without foregrounding the PWA Activity.
 */
class DriverOverlayService : Service() {
    private lateinit var windowManager: WindowManager
    private lateinit var database: DriverStateDatabase
    private lateinit var locationCapture: DriverOverlayLocationCapture
    private lateinit var engineHost: DriverOverlayEngineHost
    private lateinit var formHost: DriverOverlayFormHost
    private lateinit var statePresenter: DriverOverlayStatePresenter
    private lateinit var windowPresenter: DriverOverlayWindowPresenter
    private lateinit var refreshThread: HandlerThread
    private lateinit var refreshHandler: Handler
    private val mainHandler = Handler(Looper.getMainLooper())
    private var refreshRunnable: Runnable? = null
    private var refreshFailureLogged = false
    private var foregroundStarted = false

    override fun onCreate() {
        super.onCreate()
        ClockIntegrityMonitor.inspect(applicationContext)
        database = DriverStateDatabase(applicationContext)
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        refreshThread = HandlerThread("driver-overlay-state").apply { start() }
        refreshHandler = Handler(refreshThread.looper)
        locationCapture = DriverOverlayLocationCapture(applicationContext, mainHandler)
        engineHost = DriverOverlayEngineHost(applicationContext, database, mainHandler, locationCapture)
        engineHost.initialize()
        statePresenter = DriverOverlayStatePresenter(applicationContext, database)
        formHost = DriverOverlayFormHost(
            applicationContext,
            windowManager,
            database,
            mainHandler,
            { command, callback -> engineHost.requestCommand(command, callback) },
            { statePresenter.currentState() },
            { mainHandler.post { removeFloatingViews(); showOverlay() } },
        )
        windowPresenter = DriverOverlayWindowPresenter(
            applicationContext,
            windowManager,
            database,
            statePresenter,
            object : DriverOverlayWindowPresenter.Callbacks {
                override fun performCurrentStateAction() = this@DriverOverlayService.performCurrentStateAction()
                override fun openFareForm() = this@DriverOverlayService.openFareFormSafely()
                override fun openCancellationForm() = this@DriverOverlayService.openCancellationFormSafely()
                override fun canCancelPickup(): Boolean = this@DriverOverlayService.canCancelPickup()
                override fun onWindowShown() = this@DriverOverlayService.startStateRefresh()
            },
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!Settings.canDrawOverlays(this)) {
            LocalDiagnostics.record(applicationContext, "overlay.permission.unavailable")
            stopSelf(startId)
            return START_NOT_STICKY
        }
        val activeShift = try {
            database.getActiveShift()
        } catch (error: Exception) {
            LocalDiagnostics.record(applicationContext, "overlay.start.database_read_failed", error)
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (!DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(activeShift?.toRecoveryState(), true)) {
            removeFloatingViews()
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (!foregroundStarted) {
            startAsForeground()
            foregroundStarted = true
        }
        DriverOverlayServiceState.isRunning = true
        if (intent?.action == ACTION_MINIMIZE) {
            if (windowPresenter.hasOverlay()) minimizeOverlay()
            return START_STICKY
        }
        if (intent?.action == ACTION_EXPAND) {
            if (windowPresenter.hasBubble()) expandOverlay()
            else if (!windowPresenter.hasOverlay()) showOverlay()
            return START_STICKY
        }
        if (windowPresenter.shouldCreateSwipeBar()) {
            showOverlay()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        removeFloatingViews()
        refreshRunnable?.let { refreshHandler.removeCallbacks(it) }
        if (::refreshThread.isInitialized) refreshThread.quitSafely()
        if (::engineHost.isInitialized) engineHost.destroy()
        if (::database.isInitialized) database.close()
        DriverOverlayServiceState.isRunning = false
        foregroundStarted = false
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

    private fun showOverlay() = windowPresenter.showOverlay()

    private fun minimizeOverlay() = windowPresenter.minimizeOverlay()

    private fun expandOverlay() = windowPresenter.expandOverlay()

    private fun removeFloatingViews() {
        if (::windowPresenter.isInitialized) windowPresenter.removeFloatingViews()
        if (::formHost.isInitialized) formHost.destroy()
    }

    /**
     * Execute the two in-motion swipe transitions in the foreground service.
     * The database transition methods are the same transactional persistence
     * boundary used by the PWA repository; no Activity is launched, so another
     * app remains in the foreground while the floating control updates.
     */
    private fun performCurrentStateAction() {
        engineHost.requestCommand(org.json.JSONObject().put("action", "swipe")) { result ->
            if (!result.optBoolean("ok")) {
                android.util.Log.w(
                    "DriverOverlay",
                    "DriverOperationsEngine rejected swipe: ${result.optString("reason")}",
                )
                return@requestCommand
            }
            when (result.optString("nextAction")) {
                "open-fare-form" -> openFareFormSafely()
                else -> {
                    windowPresenter.render(statePresenter.currentState(), statePresenter.currentTimer())
                }
            }
        }
    }

    /**
     * Native forms are application-overlay windows. They do not launch or
     * foreground MainActivity; the driver's previous app remains underneath.
     * Form submission is delegated to the headless TypeScript engine and its
     * repository adapter. Failed commits leave this form and its draft intact.
     */
    private fun openFareFormSafely() {
        runCatching { showSharedForm("fare") }.onFailure { error ->
            android.util.Log.e("DriverOverlay", "Unable to open shared fare form.", error)
            runCatching { removeFloatingViews(); showOverlay() }
        }
    }

    private fun openCancellationFormSafely() {
        runCatching { showSharedForm("cancellation") }.onFailure { error ->
            android.util.Log.e("DriverOverlay", "Unable to open shared cancellation form.", error)
            runCatching { removeFloatingViews(); showOverlay() }
        }
    }

    /**
     * Render the exact React form components used by the PWA inside this
     * independent application-overlay WebView. It never launches MainActivity.
     * Drafts are stored by this service and submissions go to the same
     * DriverOperationsEngine/SQLite repository as every other overlay action.
     */
    private fun showSharedForm(formType: String) {
        removeFloatingViews()
        windowPresenter.setFormView(formHost.show(formType))
    }

    private fun startStateRefresh() {
        refreshRunnable?.let { refreshHandler.removeCallbacks(it) }
        val refresh = object : Runnable {
            override fun run() {
                ClockIntegrityMonitor.inspect(applicationContext)
                val activeShift = try {
                    database.getActiveShift()
                } catch (error: Exception) {
                    if (!refreshFailureLogged) {
                        LocalDiagnostics.record(applicationContext, "overlay.refresh.database_read_failed", error)
                        refreshFailureLogged = true
                    }
                    refreshHandler.postDelayed(this, STATE_REFRESH_INTERVAL_MS)
                    return
                }
                if (activeShift == null) {
                    mainHandler.post {
                        removeFloatingViews()
                        stopSelf()
                    }
                    return
                }
                if (!DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(activeShift?.toRecoveryState(), true)) {
                    LocalDiagnostics.record(applicationContext, "overlay.refresh.invalid_persisted_state")
                    mainHandler.post {
                        removeFloatingViews()
                        stopSelf()
                    }
                    return
                }
                if (!Settings.canDrawOverlays(this@DriverOverlayService)) {
                    LocalDiagnostics.record(applicationContext, "overlay.permission.revoked")
                    mainHandler.post {
                        removeFloatingViews()
                        stopSelf()
                    }
                    return
                }
                val updatedTimer = statePresenter.currentTimer()
                val state = activeShift.optString("driverState", "idle")
                mainHandler.post {
                    windowPresenter.render(state, updatedTimer)
                }
                refreshHandler.postDelayed(this, STATE_REFRESH_INTERVAL_MS)
            }
        }
        refreshRunnable = refresh
        refreshHandler.postDelayed(refresh, STATE_REFRESH_INTERVAL_MS)
    }

    private fun canCancelPickup(): Boolean = runCatching {
        val shift = database.getActiveShift()
        shift != null &&
            shift.optString("driverState", "idle") == "at-pickup"
    }.getOrDefault(false)


    companion object {
        const val ACTION_START = "com.samtravels.driver.overlay.START"
        const val ACTION_STOP = "com.samtravels.driver.overlay.STOP"
        const val ACTION_EXPAND = "com.samtravels.driver.overlay.EXPAND"
        const val ACTION_MINIMIZE = "com.samtravels.driver.overlay.MINIMIZE"
        const val EXTRA_OVERLAY_ACTION = "samTravelsOverlayAction"
        private const val CHANNEL_ID = "driver-floating-bar"
        private const val NOTIFICATION_ID = 4102
        private const val STATE_REFRESH_INTERVAL_MS = 1_000L
    }
}

internal object DriverOverlayServiceState {
    @Volatile
    var isRunning: Boolean = false
}

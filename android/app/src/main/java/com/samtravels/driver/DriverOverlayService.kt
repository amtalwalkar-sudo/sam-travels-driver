package com.samtravels.driver

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.location.LocationManager
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.inputmethod.InputMethodManager
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebChromeClient
import android.webkit.ConsoleMessage
import androidx.webkit.WebViewAssetLoader
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Executor
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.abs

/**
 * Floating companion to the PWA. A private headless WebView runs the same
 * TypeScript DriverOperationsEngine without foregrounding the PWA Activity.
 */
class DriverOverlayService : Service() {
    private lateinit var windowManager: WindowManager
    private lateinit var database: DriverStateDatabase
    private lateinit var overlayEngineWebView: WebView
    @Volatile private var overlayEngineReady = false
    private val pendingEngineCommands = ConcurrentHashMap<String, String>()
    private val pendingEngineCallbacks =
        ConcurrentHashMap<String, (org.json.JSONObject) -> Unit>()
    private var overlayView: View? = null
    private var overlayFormWebView: WebView? = null
    @Volatile private var formSubmitting = false
    private var bubbleView: TextView? = null
    private var stateLabel: TextView? = null
    private var swipeBarView: FrameLayout? = null
    private var cancellationButton: Button? = null
    private lateinit var refreshThread: HandlerThread
    private lateinit var refreshHandler: Handler
    private val mainHandler = Handler(Looper.getMainLooper())
    private var refreshRunnable: Runnable? = null
    private var refreshFailureLogged = false
    private var foregroundStarted = false
    private var timerStateEnteredAt: String? = null
    private var timerElapsedBaselineSeconds = 0L
    private var timerElapsedBaselineRealtime = 0L

    override fun onCreate() {
        super.onCreate()
        ClockIntegrityMonitor.inspect(applicationContext)
        database = DriverStateDatabase(applicationContext)
        initializeOverlayEngine()
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        refreshThread = HandlerThread("driver-overlay-state").apply { start() }
        refreshHandler = Handler(refreshThread.looper)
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
            if (overlayView != null) minimizeOverlay()
            return START_STICKY
        }
        if (intent?.action == ACTION_EXPAND) {
            if (bubbleView != null) expandOverlay()
            else if (overlayView == null) showOverlay()
            return START_STICKY
        }
        if (DriverOverlayWindowPolicy.shouldCreateSwipeBar(overlayView != null, bubbleView != null)) {
            showOverlay()
        }
        return START_STICKY
    }

    override fun onDestroy() {
        removeFloatingViews()
        refreshRunnable?.let { refreshHandler.removeCallbacks(it) }
        if (::refreshThread.isInitialized) refreshThread.quitSafely()
        if (::overlayEngineWebView.isInitialized) {
            overlayEngineWebView.removeJavascriptInterface("NativeDriverState")
            overlayEngineWebView.removeJavascriptInterface("NativeOverlayBridge")
            overlayEngineWebView.stopLoading()
            overlayEngineWebView.destroy()
        }
        pendingEngineCallbacks.clear()
        pendingEngineCommands.clear()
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

    /**
     * The overlay owns a tiny, UI-less WebView that runs the exact compiled
     * TypeScript DriverOperationsEngine. It never creates or foregrounds the
     * Capacitor MainActivity. All repository calls go to the same SQLite DB.
     */
    private fun initializeOverlayEngine() {
        overlayEngineWebView = WebView(applicationContext).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = false
            settings.allowFileAccess = true
            settings.allowContentAccess = false
            addJavascriptInterface(OverlayEngineRepositoryBridge(), "NativeDriverState")
            addJavascriptInterface(OverlayEngineCallbackBridge(), "NativeOverlayBridge")
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: android.webkit.WebResourceRequest,
                ): Boolean = !request.url.toString().startsWith("file:///android_asset/overlay-engine/")

                override fun onPageFinished(view: WebView, url: String) {
                    android.util.Log.d("DriverOverlay", "Headless TypeScript engine page loaded")
                }
            }
            loadUrl("file:///android_asset/overlay-engine/index.html")
        }
    }

    inner class OverlayEngineRepositoryBridge {
        @JavascriptInterface fun getActiveShift(): String =
            database.getActiveShift()?.toString() ?: "null"

        @JavascriptInterface fun getLatestCompletedShift(): String =
            database.getLatestCompletedShift()?.toString() ?: "null"

        @JavascriptInterface fun getShiftById(id: String): String =
            database.getShiftById(id)?.toString() ?: "null"

        @JavascriptInterface fun getTripById(id: String): String =
            database.getTripById(id)?.toString() ?: "null"

        @JavascriptInterface fun getCancellationById(id: String): String =
            database.getCancellationById(id)?.toString() ?: "null"

        @JavascriptInterface fun getAllShifts(): String =
            org.json.JSONArray().apply { database.getAllShifts().forEach { put(it) } }.toString()

        @JavascriptInterface fun getAllTrips(): String =
            org.json.JSONArray().apply { database.getAllTrips().forEach { put(it) } }.toString()

        @JavascriptInterface fun getAllCancellations(): String =
            org.json.JSONArray().apply { database.getAllCancellations().forEach { put(it) } }.toString()

        @JavascriptInterface fun getAllFuelEntries(): String =
            org.json.JSONArray().apply { database.getAllFuelEntries().forEach { put(it) } }.toString()

        @JavascriptInterface fun getAllCorrections(): String =
            org.json.JSONArray().apply { database.getAllCorrections().forEach { put(it) } }.toString()

        @JavascriptInterface fun getLatestFuelEntry(): String =
            database.getLatestFuelEntry()?.toString() ?: "null"

        @JavascriptInterface fun saveShift(shift: String, operationId: String): String =
            database.saveShift(org.json.JSONObject(shift), operationId).toString()

        @JavascriptInterface fun saveTripTransition(
            shift: String,
            trip: String,
            operationId: String,
        ): String = database.saveTripTransition(
            org.json.JSONObject(shift),
            org.json.JSONObject(trip),
            operationId,
        ).toString()

        @JavascriptInterface fun saveCancellationTransition(
            shift: String,
            cancellation: String,
            operationId: String,
        ): String = database.saveCancellationTransition(
            org.json.JSONObject(shift),
            org.json.JSONObject(cancellation),
            operationId,
        ).toString()

        @JavascriptInterface fun saveFuelEntry(entry: String, operationId: String): String =
            database.saveFuelEntry(org.json.JSONObject(entry), operationId).toString()

        @JavascriptInterface fun saveCorrection(correction: String, operationId: String): String =
            database.saveCorrection(org.json.JSONObject(correction), operationId).toString()
    }

    inner class OverlayEngineCallbackBridge {
        @JavascriptInterface
        fun onEngineReady() {
            mainHandler.post {
                overlayEngineReady = true
                pendingEngineCommands.toMap().forEach { (requestId, commandJson) ->
                    if (pendingEngineCommands.remove(requestId) != null) {
                        evaluateOverlayEngine(requestId, commandJson)
                    }
                }
            }
        }

        @JavascriptInterface
        fun onEngineResult(requestId: String, resultJson: String) {
            mainHandler.post {
                val callback = pendingEngineCallbacks.remove(requestId) ?: return@post
                runCatching { org.json.JSONObject(resultJson) }
                    .onSuccess(callback)
                    .onFailure {
                        callback(
                            org.json.JSONObject()
                                .put("ok", false)
                                .put("reason", "invalid-engine-response"),
                        )
                    }
            }
        }
    }

    /** Convert Android coordinates into the shared persisted snapshot shape. */
    private fun locationSnapshot(location: android.location.Location): org.json.JSONObject =
        org.json.JSONObject()
            .put("latitude", location.latitude)
            .put("longitude", location.longitude)
            .put("accuracyMeters", if (location.hasAccuracy()) location.accuracy.toDouble() else org.json.JSONObject.NULL)
            .put("capturedAt", BusinessTime.format(Instant.ofEpochMilli(location.time)))

    /** Recent cached fallback; never blocks an operational command. */
    private fun bestEffortLocationSnapshot(): org.json.JSONObject? {
        return runCatching {
            val fineGranted = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED
            val coarseGranted = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) ==
                PackageManager.PERMISSION_GRANTED
            if (!fineGranted && !coarseGranted) {
                null
            } else {
                val manager = getSystemService(LOCATION_SERVICE) as LocationManager
                val now = System.currentTimeMillis()
                val location = manager.getProviders(true)
                    .mapNotNull { provider ->
                        runCatching { manager.getLastKnownLocation(provider) }.getOrNull()
                    }
                    .filter { now - it.time in 0L..120_000L }
                    .maxByOrNull { it.time }
                location?.let(::locationSnapshot)
            }
        }.getOrNull()
    }

    /**
     * Ask Android for one current fix for overlay transitions. The request is
     * bounded; a recent cached fix is the fallback if no fresh fix arrives.
     */
    private fun captureCurrentLocationSnapshot(onResult: (org.json.JSONObject?) -> Unit) {
        val granted =
            checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!granted || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            onResult(bestEffortLocationSnapshot())
            return
        }

        val manager = getSystemService(LOCATION_SERVICE) as LocationManager
        val provider = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
            .firstOrNull { name -> runCatching { manager.isProviderEnabled(name) }.getOrDefault(false) }
        if (provider == null) {
            onResult(bestEffortLocationSnapshot())
            return
        }

        var completed = false
        val timeout = Runnable {
            if (!completed) {
                completed = true
                onResult(bestEffortLocationSnapshot())
            }
        }
        mainHandler.postDelayed(timeout, 4_000L)
        try {
            manager.getCurrentLocation(provider, null, Executor { task -> mainHandler.post(task) }) { location ->
                if (!completed) {
                    completed = true
                    mainHandler.removeCallbacks(timeout)
                    onResult(location?.let(::locationSnapshot) ?: bestEffortLocationSnapshot())
                }
            }
        } catch (_: SecurityException) {
            if (!completed) {
                completed = true
                mainHandler.removeCallbacks(timeout)
                onResult(bestEffortLocationSnapshot())
            }
        } catch (_: RuntimeException) {
            if (!completed) {
                completed = true
                mainHandler.removeCallbacks(timeout)
                onResult(bestEffortLocationSnapshot())
            }
        }
    }

    private fun requestEngineCommand(
        command: org.json.JSONObject,
        onResult: (org.json.JSONObject) -> Unit,
    ) {
        val requestId = UUID.randomUUID().toString()
        pendingEngineCallbacks[requestId] = onResult
        mainHandler.postDelayed({
            if (pendingEngineCallbacks.remove(requestId) != null) {
                pendingEngineCommands.remove(requestId)
                onResult(
                    org.json.JSONObject()
                        .put("ok", false)
                        .put("reason", "operations-engine-timeout"),
                )
            }
        }, 15_000L)

        val needsLocation =
            command.optString("action") == "swipe" ||
                command.optString("action") == "submitCancellation"
        val dispatch: (org.json.JSONObject?) -> Unit = { location ->
            if (pendingEngineCallbacks.containsKey(requestId)) {
                if (needsLocation && !command.has("location")) {
                    command.put("location", location ?: org.json.JSONObject.NULL)
                }
                val commandJson = command.toString()
                mainHandler.post {
                    if (!pendingEngineCallbacks.containsKey(requestId)) {
                        return@post
                    }
                    if (!::overlayEngineWebView.isInitialized) {
                        pendingEngineCallbacks.remove(requestId)
                        pendingEngineCommands.remove(requestId)
                        onResult(
                            org.json.JSONObject()
                                .put("ok", false)
                                .put("reason", "operations-engine-unavailable"),
                        )
                    } else if (overlayEngineReady) {
                        evaluateOverlayEngine(requestId, commandJson)
                    } else {
                        pendingEngineCommands[requestId] = commandJson
                    }
                }
            }
        }
        if (needsLocation && !command.has("location")) {
            captureCurrentLocationSnapshot(dispatch)
        } else {
            dispatch(null)
        }
    }

    private fun evaluateOverlayEngine(requestId: String, commandJson: String) {
        if (!overlayEngineReady || !::overlayEngineWebView.isInitialized) return
        val script =
            "window.SamTravelsOverlayEngine.execute(" +
                org.json.JSONObject.quote(requestId) + "," +
                org.json.JSONObject.quote(commandJson) +
                ")"
        overlayEngineWebView.evaluateJavascript(script, null)
    }

    private fun showOverlay() {
        // Service start intents may be delivered repeatedly. Never create a
        // second window for the same service instance, and re-check persisted
        // state immediately before publishing a new overlay.
        if (!DriverOverlayWindowPolicy.shouldCreateSwipeBar(overlayView != null, bubbleView != null)) return
        if (!Settings.canDrawOverlays(this)) {
            LocalDiagnostics.record(applicationContext, "overlay.show.permission_unavailable")
            return
        }
        val activeShift = runCatching { database.getActiveShift() }.getOrElse {
            LocalDiagnostics.record(applicationContext, "overlay.show.database_read_failed", it)
            return
        }
        if (!DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(activeShift?.toRecoveryState(), true)) {
            LocalDiagnostics.record(applicationContext, "overlay.show.stale_state_rejected")
            return
        }
        val label = TextView(this).apply {
            text = overlayLabel()
            textSize = 13f
            maxLines = 2
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(dp(72), dp(12), dp(20), dp(12))
        }
        val handle = TextView(this).apply {
            text = "›"
            textSize = 34f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            background = GradientDrawable().apply {
                setColor(0xFF176DA8.toInt())
                shape = GradientDrawable.OVAL
                setStroke(dp(1), 0x99FFFFFF.toInt())
            }
            contentDescription = "Swipe handle. Drag right to perform the current driver action."
            elevation = dp(3).toFloat()
        }
        val swipeBar = FrameLayout(this).apply {
            minimumHeight = dp(SWIPE_BAR_HEIGHT_DP)
            background = stateBackground(currentState(), 0xB8)
            contentDescription = "Full-width swipe bar. Drag the round handle to the right and release to continue."
            // Tap handling is performed by the shared gesture listener below.
            addView(
                label,
                FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                ),
            )
            addView(
                handle,
                FrameLayout.LayoutParams(
                    dp(SWIPE_HANDLE_SIZE_DP),
                    dp(SWIPE_HANDLE_SIZE_DP),
                    Gravity.START or Gravity.CENTER_VERTICAL,
                ).apply {
                    marginStart = dp(8)
                },
            )
        }

        val cancel = Button(this).apply {
            text = "CANCEL PICKUP"
            isAllCaps = true
            setOnClickListener { openCancellationFormSafely() }
            visibility = if (canCancelPickup()) View.VISIBLE else View.GONE
            contentDescription = "Open cancellation entry before Start Ride"
        }

        val actionRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.END or Gravity.CENTER_VERTICAL
            setPadding(dp(8), 0, dp(8), dp(6))
            addView(
                cancel,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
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
                swipeBar,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(SWIPE_BAR_HEIGHT_DP),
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

        attachFullBarGesture(swipeBar, handle, label, container, params)
        windowManager.addView(container, params)
        overlayView = container
        stateLabel = label
        swipeBarView = swipeBar
        cancellationButton = cancel
        startStateRefresh()
    }

    private fun attachFullBarGesture(
        bar: FrameLayout,
        handle: TextView,
        label: TextView,
        windowView: View,
        params: WindowManager.LayoutParams,
    ) {
        var downX = 0f
        var downY = 0f
        var startY = 0
        var gestureMode = GESTURE_NONE
        val touchSlop = android.view.ViewConfiguration.get(this).scaledTouchSlop.toFloat()

        // Android dispatches touches to the deepest child under the finger.
        // Attach the same recognizer to the bar, label and handle so a swipe
        // behaves identically no matter where the driver starts it.
        val gestureListener = View.OnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    startY = params.y
                    gestureMode = GESTURE_NONE
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (gestureMode == GESTURE_NONE &&
                        maxOf(abs(dx), abs(dy)) > touchSlop
                    ) {
                        gestureMode = if (abs(dy) > abs(dx)) {
                            GESTURE_VERTICAL
                        } else {
                            GESTURE_HORIZONTAL
                        }
                    }

                    when (gestureMode) {
                        GESTURE_VERTICAL -> {
                            params.y = startY + dy.toInt()
                            runCatching { windowManager.updateViewLayout(windowView, params) }
                        }
                        GESTURE_HORIZONTAL -> {
                            val maxTranslation =
                                (bar.width - handle.width - dp(16)).coerceAtLeast(0).toFloat()
                            handle.translationX = dx.coerceIn(0f, maxTranslation)
                            label.text =
                                if (dx >= dp(SWIPE_ACTIVATION_DP)) {
                                    "RELEASE TO CONTINUE  →"
                                } else if (dx > 0) {
                                    "SWIPE RIGHT TO CONTINUE"
                                } else {
                                    overlayLabel()
                                }
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    // Decide from the completed gesture's actual displacement,
                    // not only the intermediate MOVE classification. This avoids
                    // a valid quick swipe falling through to a click action.
                    when {
                        dx >= dp(SWIPE_ACTIVATION_DP) && dx > abs(dy) -> {
                            performCurrentStateAction()
                        }
                        gestureMode == GESTURE_VERTICAL && params.y < -dp(28) -> {
                            minimizeOverlay()
                        }
                        abs(dx) <= touchSlop && abs(dy) <= touchSlop &&
                            currentState() == "fare-pending" -> {
                            android.util.Log.d(
                                "DriverOverlay",
                                "Fare-pending tap received; opening shared React fare form.",
                            )
                            openFareFormSafely()
                        }
                        // Taps in other states and incomplete swipes are intentional no-ops.
                        // They must never launch/foreground the PWA MainActivity.
                    }
                    handle.animate().translationX(0f).setDuration(120).start()
                    label.text = overlayLabel()
                    gestureMode = GESTURE_NONE
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    handle.animate().translationX(0f).setDuration(120).start()
                    label.text = overlayLabel()
                    gestureMode = GESTURE_NONE
                    true
                }
                else -> true
            }
        }
        bar.setOnTouchListener(gestureListener)
        handle.setOnTouchListener(gestureListener)
        label.setOnTouchListener(gestureListener)
    }

    private fun minimizeOverlay() {
        val old = overlayView ?: return
        runCatching { windowManager.removeView(old) }
        overlayView = null
        stateLabel = null
        swipeBarView = null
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
        overlayFormWebView?.let { webView ->
            runCatching { webView.removeJavascriptInterface("NativeDriverForm") }
            runCatching { webView.stopLoading() }
            runCatching { webView.destroy() }
        }
        overlayFormWebView = null
        overlayView = null
        bubbleView = null
        stateLabel = null
        swipeBarView = null
        cancellationButton = null
    }

    /**
     * Execute the two in-motion swipe transitions in the foreground service.
     * The database transition methods are the same transactional persistence
     * boundary used by the PWA repository; no Activity is launched, so another
     * app remains in the foreground while the floating control updates.
     */
    private fun performCurrentStateAction() {
        requestEngineCommand(org.json.JSONObject().put("action", "swipe")) { result ->
            if (!result.optBoolean("ok")) {
                android.util.Log.w(
                    "DriverOverlay",
                    "DriverOperationsEngine rejected swipe: ${result.optString("reason")}",
                )
                return@requestEngineCommand
            }
            when (result.optString("nextAction")) {
                "open-fare-form" -> openFareFormSafely()
                else -> {
                    stateLabel?.text = overlayLabel()
                    swipeBarView?.background = stateBackground(currentState(), 0xB8)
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

    private fun fareDraftKey(): String {
        val shift = database.getActiveShift()
        val shiftId = shift?.optString("id", "unknown") ?: "unknown"
        val tripId = shift?.optString("activeTripId", "unknown") ?: "unknown"
        return "draft:$shiftId:$tripId"
    }

    private fun cancellationDraftKey(): String {
        val shift = database.getActiveShift()
        val shiftId = shift?.optString("id", "unknown") ?: "unknown"
        val pickupStartedAt = shift?.optString("pickupLegStartedAt", "unknown") ?: "unknown"
        return "draft:$shiftId:$pickupStartedAt"
    }

    /**
     * Render the exact React form components used by the PWA inside this
     * independent application-overlay WebView. It never launches MainActivity.
     * Drafts are stored by this service and submissions go to the same
     * DriverOperationsEngine/SQLite repository as every other overlay action.
     */
    private fun showSharedForm(formType: String) {
        require(formType == "fare" || formType == "cancellation")
        removeFloatingViews()
        formSubmitting = false

        val shift = database.getActiveShift()
            ?: throw IllegalStateException("There is no active shift for this form.")
        val preferencesName = if (formType == "fare") {
            "driver-fare-drafts"
        } else {
            "driver-cancellation-drafts"
        }
        val preferences = getSharedPreferences(preferencesName, MODE_PRIVATE)
        val draftKey = if (formType == "fare") fareDraftKey() else cancellationDraftKey()
        val initial = org.json.JSONObject().put("formType", formType)
        if (formType == "fare") {
            initial
                .put("fareAmount", preferences.getString("$draftKey:fare", "") ?: "")
                .put("tollAmount", preferences.getString("$draftKey:toll", "") ?: "")
                .put("parkingAmount", preferences.getString("$draftKey:parking", "") ?: "")
            val tripId = shift.optString("activeTripId", "")
            if (tripId.isNotBlank()) {
                database.getTripById(tripId)?.optString("endedAt")?.takeIf { it.isNotBlank() }?.let {
                    initial.put("tripEndedAt", it)
                }
            }
        } else {
            initial
                .put("cancellationType", preferences.getString("$draftKey:type", "") ?: "")
                .put("feeAmount", preferences.getString("$draftKey:fee", "") ?: "")
                .put("arrivedAt", shift.optString("stateEnteredAt", ""))
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler(
                "/assets/",
                WebViewAssetLoader.AssetsPathHandler(applicationContext),
            )
            .build()
        val formWebView = WebView(applicationContext).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            isFocusable = true
            isFocusableInTouchMode = true
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            contentDescription = if (formType == "fare") "Shared fare form" else "Shared cancellation form"
            setBackgroundColor(android.graphics.Color.TRANSPARENT)
            addJavascriptInterface(
                SharedDriverFormBridge(formType, preferences, draftKey, initial),
                "NativeDriverForm",
            )
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: android.webkit.WebResourceRequest,
                ): android.webkit.WebResourceResponse? =
                    assetLoader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: android.webkit.WebResourceRequest,
                ): Boolean = request.url.host != "appassets.androidplatform.net"

                override fun onReceivedError(
                    view: WebView,
                    request: android.webkit.WebResourceRequest,
                    error: android.webkit.WebResourceError,
                ) {
                    if (request.isForMainFrame) {
                        android.util.Log.e(
                            "DriverOverlay",
                            "Shared form page failed to load: ${request.url} - ${error.description}",
                        )
                    }
                }

                override fun onPageFinished(view: WebView, url: String) {
                    android.util.Log.i("DriverOverlay", "Shared form page loaded: $url")
                    view.requestFocus()
                    view.postDelayed({
                        view.evaluateJavascript("document.querySelector('input')?.focus()", null)
                        val keyboard = getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager
                        keyboard.showSoftInput(view, InputMethodManager.SHOW_IMPLICIT)
                    }, 180)
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    android.util.Log.d(
                        "DriverOverlay",
                        "Shared form JS: ${message.message()} (${message.sourceId()}:${message.lineNumber()})",
                    )
                    return true
                }
            }
            loadUrl("https://appassets.androidplatform.net/assets/public/index.html?overlayForm=$formType")
        }
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                WindowManager.LayoutParams.TYPE_PHONE
            },
            0,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.CENTER
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        }
        windowManager.addView(formWebView, params)
        android.util.Log.i("DriverOverlay", "Shared $formType form WebView attached to overlay window")
        overlayView = formWebView
        overlayFormWebView = formWebView
        formWebView.requestFocus()
    }

    inner class SharedDriverFormBridge(
        private val formType: String,
        private val preferences: android.content.SharedPreferences,
        private val draftKey: String,
        private val initialState: org.json.JSONObject,
    ) {
        @JavascriptInterface
        fun getInitialState(): String = initialState.toString()

        @JavascriptInterface
        fun persistDraft(value: String) {
            runCatching {
                val draft = org.json.JSONObject(value)
                val editor = preferences.edit()
                if (formType == "fare") {
                    editor
                        .putString("$draftKey:fare", draft.optString("fareAmount", ""))
                        .putString("$draftKey:toll", draft.optString("tollAmount", ""))
                        .putString("$draftKey:parking", draft.optString("parkingAmount", ""))
                } else {
                    editor
                        .putString("$draftKey:type", draft.optString("cancellationType", ""))
                        .putString("$draftKey:fee", draft.optString("feeAmount", ""))
                }
                check(editor.commit()) { "Shared form draft could not be durably written." }
            }.onFailure {
                android.util.Log.e("DriverOverlay", "Unable to persist shared form draft.", it)
            }
        }

        @JavascriptInterface
        fun submit(value: String) {
            mainHandler.post {
                if (formSubmitting) return@post
                val payload = runCatching { org.json.JSONObject(value) }.getOrNull()
                if (payload == null) {
                    reportFormResult(false, "invalid-form-payload")
                    return@post
                }
                val commandPayload = org.json.JSONObject()
                val command = when (formType) {
                    "fare" -> {
                        val fare = readAmount(payload.optString("fareAmount", ""), required = true)
                        val toll = readAmount(payload.optString("tollAmount", ""), required = false)
                        val parking = readAmount(payload.optString("parkingAmount", ""), required = false)
                        if (fare == null || toll == null || parking == null) {
                            reportFormResult(false, "invalid-fare-amount")
                            return@post
                        }
                        commandPayload
                            .put("fareAmount", fare)
                            .put("tollAmount", toll)
                            .put("parkingAmount", parking)
                        org.json.JSONObject()
                            .put("action", "submitFare")
                            .put("payload", commandPayload)
                    }
                    "cancellation" -> {
                        val type = payload.optString("cancellationType", "")
                        val fee = readAmount(payload.optString("feeAmount", ""), required = true)
                        if ((type != "driver" && type != "passenger") || fee == null) {
                            reportFormResult(false, "invalid-cancellation")
                            return@post
                        }
                        commandPayload
                            .put("cancellationType", type)
                            .put("feeAmount", fee)
                        org.json.JSONObject()
                            .put("action", "submitCancellation")
                            .put("payload", commandPayload)
                    }
                    else -> {
                        reportFormResult(false, "unknown-form")
                        return@post
                    }
                }
                formSubmitting = true
                android.util.Log.i(
                    "DriverOverlay",
                    "Submitting shared $formType form through DriverOperationsEngine.",
                )
                requestEngineCommand(command) { result ->
                    formSubmitting = false
                    if (result.optBoolean("ok")) {
                        android.util.Log.i(
                            "DriverOverlay",
                            "Shared $formType form committed; persisted state=" + currentState() + ".",
                        )
                        if (formType == "fare") {
                            if (!preferences.edit()
                                    .remove("$draftKey:fare")
                                    .remove("$draftKey:toll")
                                    .remove("$draftKey:parking")
                                    .commit()
                            ) {
                                android.util.Log.w("DriverOverlay", "Committed fare draft cleanup was deferred.")
                            }
                        } else {
                            if (!preferences.edit()
                                    .remove("$draftKey:type")
                                    .remove("$draftKey:fee")
                                    .commit()
                            ) {
                                android.util.Log.w("DriverOverlay", "Committed cancellation draft cleanup was deferred.")
                            }
                        }
                        removeFloatingViews()
                        showOverlay()
                    } else {
                        val reason = result.optString("reason", "save-failed")
                        android.util.Log.e(
                            "DriverOverlay",
                            "Shared $formType form rejected: " + reason + "; persisted state=" + currentState() + ".",
                        )
                        reportFormResult(false, reason)
                    }
                }
            }
        }

        @JavascriptInterface
        fun close() {
            mainHandler.post {
                formSubmitting = false
                removeFloatingViews()
                showOverlay()
            }
        }

        private fun readAmount(rawValue: String, required: Boolean): Double? {
            val raw = rawValue.trim()
            if (raw.isEmpty()) return if (required) null else 0.0
            val value = raw.toDoubleOrNull() ?: return null
            return value.takeIf { it.isFinite() && it >= 0.0 }
        }
    }

    private fun reportFormResult(ok: Boolean, reason: String) {
        val result = org.json.JSONObject()
            .put("ok", ok)
            .put("reason", reason)
        overlayFormWebView?.evaluateJavascript(
            "window.__driverFormResult && window.__driverFormResult($result)",
            null,
        )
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

    private fun currentTimer(): String {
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
    private fun elapsedSecondsFor(enteredAt: String): Long {
        if (timerStateEnteredAt != enteredAt || timerElapsedBaselineRealtime == 0L) {
            timerElapsedBaselineSeconds = runCatching {
                Duration.between(BusinessTime.parse(enteredAt), Instant.now()).seconds.coerceAtLeast(0)
            }.getOrDefault(0L)
            timerStateEnteredAt = enteredAt
            timerElapsedBaselineRealtime = SystemClock.elapsedRealtime()
        }
        val monotonicDelta = (SystemClock.elapsedRealtime() - timerElapsedBaselineRealtime)
            .coerceAtLeast(0L)
        return timerElapsedBaselineSeconds + monotonicDelta / 1000L
    }

    private fun stateBackground(state: String, alpha: Int): GradientDrawable {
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
                val updatedTimer = currentTimer()
                val state = activeShift.optString("driverState", "idle")
                mainHandler.post {
                    stateLabel?.let { label ->
                        if (label.text.toString() != overlayLabel()) {
                            label.text = overlayLabel()
                        }
                    }
                    swipeBarView?.background = stateBackground(state, 0xB8)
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
        shift != null &&
            shift.optString("driverState", "idle") == "at-pickup"
    }.getOrDefault(false)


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
        private const val GESTURE_NONE = 0
        private const val GESTURE_HORIZONTAL = 1
        private const val GESTURE_VERTICAL = 2
        // A fixed dp threshold keeps the swipe usable across narrow and wide phones.
        private const val SWIPE_ACTIVATION_DP = 64
        private const val BUBBLE_WIDTH_DP = 76
        private const val BUBBLE_HEIGHT_DP = 56
        private const val SWIPE_BAR_HEIGHT_DP = 72
        private const val SWIPE_HANDLE_SIZE_DP = 52
    }
}

internal object DriverOverlayServiceState {
    @Volatile
    var isRunning: Boolean = false
}

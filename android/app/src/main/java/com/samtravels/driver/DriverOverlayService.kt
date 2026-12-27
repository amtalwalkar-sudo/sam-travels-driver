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
import android.provider.Settings
import android.view.Gravity
import android.view.inputmethod.EditorInfo
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.text.InputType
import android.text.Editable
import android.text.TextWatcher
import androidx.core.app.NotificationCompat
import java.time.Duration
import java.time.Instant
import java.util.UUID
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
    private val driverFormContract: org.json.JSONObject by lazy {
        applicationContext.assets.open("driver-form-contract.json").bufferedReader().use {
            org.json.JSONObject(it.readText())
        }
    }

    private fun formFieldDefinition(section: String, fieldId: String): org.json.JSONObject {
        val form = driverFormContract.getJSONObject(section)
        if (section == "cancellation" && form.getJSONObject("fee").getString("id") == fieldId) {
            return form.getJSONObject("fee")
        }
        val fields = form.getJSONArray("fields")
        for (index in 0 until fields.length()) {
            val field = fields.getJSONObject(index)
            if (field.getString("id") == fieldId) return field
        }
        throw IllegalStateException("Missing $section form field contract: $fieldId")
    }

    private fun formFieldHint(section: String, fieldId: String): String =
        formFieldDefinition(section, fieldId).getString("hint")

    /** Apply the same required/minimum rules declared for both form renderers. */
    private fun readFormAmount(section: String, fieldId: String, input: EditText): Double? {
        val definition = formFieldDefinition(section, fieldId)
        val raw = input.text.toString().trim()
        if (raw.isEmpty()) {
            if (!definition.getBoolean("required")) return 0.0
            input.error = "Enter ${definition.getString("label").lowercase()}."
            return null
        }
        val value = raw.toDoubleOrNull()
        val minimum = definition.getDouble("min")
        if (value == null || !value.isFinite() || value < minimum) {
            input.error = "Enter a valid ${definition.getString("label").lowercase()}."
            return null
        }
        return value
    }

    private fun formContractText(section: String, key: String): String =
        driverFormContract.getJSONObject(section).getString(key)

    private fun cancellationTypeLabel(value: String): String {
        val types = driverFormContract.getJSONObject("cancellation").getJSONArray("types")
        for (index in 0 until types.length()) {
            val type = types.getJSONObject(index)
            if (type.getString("value") == value) return type.getString("label")
        }
        throw IllegalStateException("Missing cancellation type contract: $value")
    }
    private var overlayView: View? = null
    private var bubbleView: TextView? = null
    private var stateLabel: TextView? = null
    private var swipeBarView: FrameLayout? = null
    private var cancellationButton: Button? = null
    private lateinit var refreshThread: HandlerThread
    private lateinit var refreshHandler: Handler
    private val mainHandler = Handler(Looper.getMainLooper())
    private var refreshRunnable: Runnable? = null

    override fun onCreate() {
        super.onCreate()
        database = DriverStateDatabase(applicationContext)
        initializeOverlayEngine()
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

    /**
     * Read a recent cached fix without waiting for GPS hardware or opening the
     * app Activity. Missing permission/provider/fix returns null and never
     * blocks the driver's operational command.
     */
    /**
     * Read a recent cached fix without waiting for GPS hardware or opening the
     * app Activity. Missing permission/provider/fix returns null and never
     * blocks the driver's operational command.
     */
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
                location?.let {
                    org.json.JSONObject()
                        .put("latitude", it.latitude)
                        .put("longitude", it.longitude)
                        .put(
                            "accuracyMeters",
                            if (it.hasAccuracy()) it.accuracy.toDouble()
                            else org.json.JSONObject.NULL,
                        )
                        .put("capturedAt", Instant.ofEpochMilli(it.time).toString())
                }
            }
        }.getOrNull()
    }

    private fun requestEngineCommand(
        command: org.json.JSONObject,
        onResult: (org.json.JSONObject) -> Unit,
    ) {
        val requestId = UUID.randomUUID().toString()
        if (
            command.optString("action") == "swipe" ||
            command.optString("action") == "submitCancellation"
        ) {
            if (!command.has("location")) {
                command.put("location", bestEffortLocationSnapshot() ?: org.json.JSONObject.NULL)
            }
        }
        val commandJson = command.toString()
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
        mainHandler.post {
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
                                "Fare-pending tap received; opening native fare form.",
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
    private fun showNativeForm(
        title: String,
        fields: List<View>,
        primaryAction: View,
        secondaryActions: List<View>,
    ) {
        removeFloatingViews()

        // Keep the primary save action in the fixed header region. Some Android
        // overlay windows do not receive reliable IME resize callbacks, so a
        // bottom-pinned action can be covered even with ADJUST_RESIZE enabled.
        // The data-entry area remains scrollable and secondary actions stay below it.
        val fieldContent = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            fields.forEach { field ->
                addView(field, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(8) })
            }
        }
        val fieldScroll = ScrollView(this).apply {
            isFillViewport = true
            isFocusable = false
            isFocusableInTouchMode = false
            addView(fieldContent, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
            ))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(22), dp(20), dp(22), dp(16))
            background = GradientDrawable().apply {
                setColor(0xFF17232F.toInt())
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), 0x99FFFFFF.toInt())
            }
            isFocusable = true
            isFocusableInTouchMode = true
            addView(TextView(this@DriverOverlayService).apply {
                text = title
                textSize = 22f
                typeface = Typeface.DEFAULT_BOLD
                setTextColor(0xFFFFFFFF.toInt())
                setPadding(0, 0, 0, dp(10))
            }, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ))
            addView(primaryAction, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(4) })
            addView(fieldScroll, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f,
            ))
            secondaryActions.forEach { action ->
                addView(action, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { topMargin = dp(3) })
            }
        }
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                WindowManager.LayoutParams.TYPE_PHONE
            },
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_DIM_BEHIND,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.CENTER
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
            dimAmount = 0.55f
        }
        windowManager.addView(panel, params)
        overlayView = panel
        panel.requestFocus()
    }

    private fun formInput(hintText: String): EditText = EditText(this).apply {
        hint = hintText
        textSize = 19f
        setTextColor(0xFFFFFFFF.toInt())
        setHintTextColor(0xFFB8C3CE.toInt())
        inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_FLAG_DECIMAL
        imeOptions = EditorInfo.IME_ACTION_DONE
        setPadding(dp(14), dp(12), dp(14), dp(12))
        background = GradientDrawable().apply {
            setColor(0xFF263746.toInt())
            cornerRadius = dp(10).toFloat()
            setStroke(dp(1), 0x667F9DB5.toInt())
        }
    }

    private fun formButton(label: String, action: () -> Unit): Button =
        Button(this).apply {
            text = label
            isAllCaps = false
            setOnClickListener { action() }
        }

    /** A form-window failure must not terminate the foreground overlay service. */
    private fun openFareFormSafely() {
        try {
            showFareForm()
        } catch (error: Exception) {
            android.util.Log.e(
                "DriverOverlay",
                "Unable to open fare form; restoring overlay.",
                error,
            )
            runCatching { removeFloatingViews() }
            runCatching { showOverlay() }.onFailure { restoreError ->
                android.util.Log.e(
                    "DriverOverlay",
                    "Unable to restore overlay after fare form failure.",
                    restoreError,
                )
            }
        }
    }

    private fun fareDraftKey(): String {
        val shift = database.getActiveShift()
        val shiftId = shift?.optString("id", "unknown") ?: "unknown"
        val tripId = shift?.optString("activeTripId", "unknown") ?: "unknown"
        return "draft:$shiftId:$tripId"
    }

    private fun attachDraftWatcher(
        input: EditText,
        preferences: android.content.SharedPreferences,
        key: String,
    ) {
        input.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(value: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(value: CharSequence?, start: Int, before: Int, count: Int) {
                preferences.edit().putString(key, value?.toString() ?: "").apply()
            }
            override fun afterTextChanged(value: Editable?) = Unit
        })
    }

    private fun showFareForm() {
        val preferences = getSharedPreferences("driver-fare-drafts", MODE_PRIVATE)
        val draftKey = fareDraftKey()
        val fare = formInput(formFieldHint("fare", "fare-amount"))
        val toll = formInput(formFieldHint("fare", "toll-amount"))
        val parking = formInput(formFieldHint("fare", "parking-amount"))
        fare.setText(preferences.getString("$draftKey:fare", "") ?: "")
        toll.setText(preferences.getString("$draftKey:toll", "") ?: "")
        parking.setText(preferences.getString("$draftKey:parking", "") ?: "")
        attachDraftWatcher(fare, preferences, "$draftKey:fare")
        attachDraftWatcher(toll, preferences, "$draftKey:toll")
        attachDraftWatcher(parking, preferences, "$draftKey:parking")

        val save = formButton(formContractText("fare", "submitLabel")) {
            val fareValue = readFormAmount("fare", "fare-amount", fare)
                ?: return@formButton
            val tollValue = readFormAmount("fare", "toll-amount", toll)
                ?: return@formButton
            val parkingValue = readFormAmount("fare", "parking-amount", parking)
                ?: return@formButton

            requestEngineCommand(
                org.json.JSONObject()
                    .put("action", "submitFare")
                    .put(
                        "payload",
                        org.json.JSONObject()
                            .put("fareAmount", fareValue)
                            .put("tollAmount", tollValue)
                            .put("parkingAmount", parkingValue),
                    ),
            ) { result ->
                if (result.optBoolean("ok")) {
                    preferences.edit()
                        .remove("$draftKey:fare")
                        .remove("$draftKey:toll")
                        .remove("$draftKey:parking")
                        .apply()
                    removeFloatingViews()
                    showOverlay()
                } else {
                    fare.error = "Could not save: ${result.optString("reason")}. Your entries are still here; retry."
                }
            }
        }
        showNativeForm(
            formContractText("fare", "heading"),
            listOf(fare, toll, parking),
            save,
            listOf(formButton(formContractText("fare", "closeLabel")) {
                removeFloatingViews()
                showOverlay()
            }),
        )
        fare.requestFocus()
    }

    private fun cancellationDraftKey(): String {
        val shift = database.getActiveShift()
        val shiftId = shift?.optString("id", "unknown") ?: "unknown"
        val pickupStartedAt = shift?.optString("pickupLegStartedAt", "unknown") ?: "unknown"
        return "draft:$shiftId:$pickupStartedAt"
    }

    /**
     * A WindowManager failure while opening a full-screen form must not crash
     * the foreground service (and therefore the whole Sam Travels process).
     * Keep the operational state untouched and restore the compact overlay.
     */
    private fun openCancellationFormSafely() {
        try {
            showCancellationForm()
        } catch (error: Exception) {
            android.util.Log.e(
                "DriverOverlay",
                "Unable to open cancellation form; restoring overlay.",
                error,
            )
            runCatching { removeFloatingViews() }
            runCatching { showOverlay() }.onFailure { restoreError ->
                android.util.Log.e(
                    "DriverOverlay",
                    "Unable to restore overlay after cancellation form failure.",
                    restoreError,
                )
            }
        }
    }

    private fun showCancellationForm() {
        val preferences = getSharedPreferences("driver-cancellation-drafts", MODE_PRIVATE)
        val draftKey = cancellationDraftKey()
        var cancellationType = preferences.getString("$draftKey:type", "") ?: ""
        lateinit var driverButton: Button
        lateinit var passengerButton: Button
        driverButton = formButton(cancellationTypeLabel("driver")) {
            cancellationType = "driver"
            preferences.edit().putString("$draftKey:type", cancellationType).apply()
            driverButtonLabel(driverButton, selected = true)
            passengerButtonLabel(passengerButton, selected = false)
        }
        passengerButton = formButton(cancellationTypeLabel("passenger")) {
            cancellationType = "passenger"
            preferences.edit().putString("$draftKey:type", cancellationType).apply()
            driverButtonLabel(driverButton, selected = false)
            passengerButtonLabel(passengerButton, selected = true)
        }
        if (cancellationType == "driver") {
            driverButtonLabel(driverButton, selected = true)
        } else if (cancellationType == "passenger") {
            passengerButtonLabel(passengerButton, selected = true)
        }
        val fee = formInput(formFieldHint("cancellation", "cancellation-fee"))
        fee.setText(preferences.getString("$draftKey:fee", "") ?: "")
        fee.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(value: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(value: CharSequence?, start: Int, before: Int, count: Int) {
                preferences.edit().putString("$draftKey:fee", value?.toString() ?: "").apply()
            }
            override fun afterTextChanged(value: Editable?) = Unit
        })
        val save = formButton(formContractText("cancellation", "submitLabel")) {
            if (cancellationType.isBlank()) {
                fee.error = "Choose who cancelled first."
                return@formButton
            }
            val feeValue = readFormAmount("cancellation", "cancellation-fee", fee)
                ?: return@formButton
            requestEngineCommand(
                org.json.JSONObject()
                    .put("action", "submitCancellation")
                    .put(
                        "payload",
                        org.json.JSONObject()
                            .put("cancellationType", cancellationType)
                            .put("feeAmount", feeValue),
                    ),
            ) { result ->
                if (result.optBoolean("ok")) {
                    preferences.edit()
                        .remove("$draftKey:type")
                        .remove("$draftKey:fee")
                        .apply()
                    removeFloatingViews()
                    showOverlay()
                } else {
                    fee.error = "Could not save: ${result.optString("reason")}. Your entries are still here; retry."
                }
            }
        }
        showNativeForm(
            formContractText("cancellation", "heading"),
            listOf(driverButton, passengerButton, fee),
            save,
            listOf(
                formButton(formContractText("cancellation", "zeroFeeLabel")) { fee.setText("0") },
                formButton(formContractText("cancellation", "keepPickupLabel")) {
                    removeFloatingViews()
                    showOverlay()
                },
            ),
        )
        fee.requestFocus()
    }

    private fun driverButtonLabel(driverButton: Button, selected: Boolean) {
        driverButton.text = (if (selected) "✓ " else "") + cancellationTypeLabel("driver")
    }

    private fun passengerButtonLabel(passengerButton: Button, selected: Boolean) {
        passengerButton.text = (if (selected) "✓ " else "") + cancellationTypeLabel("passenger")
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
                val updatedTimer = currentTimer()
                val state = currentState()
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

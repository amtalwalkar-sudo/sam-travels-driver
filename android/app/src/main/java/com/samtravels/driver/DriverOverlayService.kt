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
import android.view.inputmethod.EditorInfo
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.text.InputType
import androidx.core.app.NotificationCompat
import java.time.Duration
import java.time.Instant
import java.util.UUID
import kotlin.math.abs

/**
 * Floating companion to the PWA. It reads the same SQLite state and hands
 * gestures back to the PWA, where the shared TypeScript operations engine runs.
 */
class DriverOverlayService : Service() {
    private lateinit var windowManager: WindowManager
    private lateinit var database: DriverStateDatabase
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
            setOnClickListener { if (currentState() == "fare-pending") showFareForm() /* Never launch MainActivity from the floating swipe surface. */ }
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
            setOnClickListener { showCancellationForm() }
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
                        // A tap or incomplete swipe is intentionally a no-op.
                        // It must never launch/foreground the PWA MainActivity.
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
        refreshHandler.post {
            runCatching {
                val now = Instant.now().toString()
                val shift = database.getActiveShift()
                    ?: throw IllegalStateException("There is no active shift.")
                when (shift.optString("driverState", "idle")) {
                    "idle" -> {
                        shift.put("driverState", "going-to-pickup")
                        shift.put("stateEnteredAt", now)
                        shift.put("pickupLegStartedAt", now)
                        database.saveShift(shift, UUID.randomUUID().toString())
                    }
                    "going-to-pickup", "at-pickup" -> {
                        val tripId = UUID.randomUUID().toString()
                        val pickupStartedAt = shift.optString(
                            "pickupLegStartedAt",
                            shift.optString("stateEnteredAt"),
                        )
                        val arrivedAt = if (shift.optString("driverState") == "at-pickup") {
                            shift.optString("stateEnteredAt")
                        } else null
                        val trip = org.json.JSONObject()
                            .put("id", tripId)
                            .put("shiftId", shift.getString("id"))
                            .put("pickupLegStartedAt", pickupStartedAt)
                            .put("pickupArrivedAt", arrivedAt ?: org.json.JSONObject.NULL)
                            .put("passengerStartedAt", now)
                            .put("endedAt", org.json.JSONObject.NULL)
                            .put("status", "in-progress")
                            .put("fare-amount", org.json.JSONObject.NULL)
                            .put("toll-amount", org.json.JSONObject.NULL)
                            .put("parking-amount", org.json.JSONObject.NULL)
                            .put("fareSubmittedAt", org.json.JSONObject.NULL)
                            .put("locationSnapshots", org.json.JSONObject()
                                .put("pickup", shift.optJSONObject("pickupLocation") ?: org.json.JSONObject.NULL)
                                .put("rideStarted", org.json.JSONObject.NULL)
                                .put("rideEnded", org.json.JSONObject.NULL))
                        shift.put("driverState", "passenger-onboard")
                        shift.put("stateEnteredAt", now)
                        shift.put("pickupLegStartedAt", pickupStartedAt)
                        shift.put("activeTripId", tripId)
                        database.saveTripTransition(shift, trip, UUID.randomUUID().toString())
                    }
                    "passenger-onboard" -> {
                        val tripId = shift.optString("activeTripId")
                        require(tripId.isNotBlank()) { "The active trip reference is missing." }
                        val trip = database.getTripById(tripId)
                            ?: throw IllegalStateException("The active trip record is missing.")
                        trip.put("endedAt", now)
                        trip.put("status", "awaiting-fare")
                        val snapshots = trip.optJSONObject("locationSnapshots")
                            ?: org.json.JSONObject()
                        snapshots.put("rideEnded", org.json.JSONObject.NULL)
                        trip.put("locationSnapshots", snapshots)
                        shift.put("driverState", "fare-pending")
                        shift.put("stateEnteredAt", now)
                        database.saveTripTransition(shift, trip, UUID.randomUUID().toString())
                    }
                    "fare-pending" -> mainHandler.post { showFareForm() }
                }
            }.onFailure {
                android.util.Log.e("DriverOverlay", "Background swipe action failed", it)
            }
        }
    }


    /**
     * Native forms are application-overlay windows. They do not launch or
     * foreground MainActivity; the driver's previous app remains underneath.
     * Successful commits use the same transactional SQLite repository as the
     * floating workflow. Failed commits leave this form and its draft intact.
     */
    private fun showNativeForm(title: String, fields: List<View>, actions: List<View>) {
        removeFloatingViews()
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(22), dp(28), dp(22), dp(28))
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
                setPadding(0, 0, 0, dp(18))
            })
            fields.forEach { field ->
                addView(field, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(10) })
            }
            actions.forEach { action ->
                addView(action, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { topMargin = dp(5) })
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

    private fun showFareForm() {
        val shift = database.getActiveShift() ?: return
        if (shift.optString("driverState") != "fare-pending") return
        val tripId = shift.optString("activeTripId")
        val trip = database.getTripById(tripId) ?: return
        val fare = formInput(formFieldHint("fare", "fare-amount"))
        val toll = formInput(formFieldHint("fare", "toll-amount"))
        val parking = formInput(formFieldHint("fare", "parking-amount"))

        val save = formButton(formContractText("fare", "submitLabel")) {
            val fareValue = readFormAmount("fare", "fare-amount", fare)
                ?: return@formButton
            val tollValue = readFormAmount("fare", "toll-amount", toll)
                ?: return@formButton
            val parkingValue = readFormAmount("fare", "parking-amount", parking)
                ?: return@formButton

            try {
                val submittedAt = Instant.now().toString()
                trip.put("status", "completed")
                    .put("fare-amount", fareValue)
                    .put("toll-amount", tollValue)
                    .put("parking-amount", parkingValue)
                    .put("fareSubmittedAt", submittedAt)
                shift.put("driverState", "idle")
                    .put("stateEnteredAt", submittedAt)
                    .put("pickupLegStartedAt", submittedAt)
                    .put("activeTripId", org.json.JSONObject.NULL)
                database.saveTripTransition(shift, trip, UUID.randomUUID().toString())
                removeFloatingViews()
                showOverlay()
            } catch (error: Exception) {
                android.util.Log.e("DriverOverlay", "Native fare save failed", error)
                fare.error = "Save failed. Your entries are still here; please retry."
            }
        }
        showNativeForm(
            formContractText("fare", "heading"),
            listOf(fare, toll, parking),
            listOf(save, formButton(formContractText("fare", "closeLabel")) {
                removeFloatingViews()
                showOverlay()
            }),
        )
        fare.requestFocus()
    }

    private fun showCancellationForm() {
        val shift = database.getActiveShift() ?: return
        if (shift.optString("driverState") !in setOf("going-to-pickup", "at-pickup")) return
        var cancellationType = ""
        lateinit var driverButton: Button
        lateinit var passengerButton: Button
        driverButton = formButton(cancellationTypeLabel("driver")) {
            cancellationType = "driver"
            driverButtonLabel(driverButton, selected = true)
            passengerButtonLabel(passengerButton, selected = false)
        }
        passengerButton = formButton(cancellationTypeLabel("passenger")) {
            cancellationType = "passenger"
            driverButtonLabel(driverButton, selected = false)
            passengerButtonLabel(passengerButton, selected = true)
        }
        val fee = formInput(driverFormContract.getJSONObject("cancellation").getJSONObject("fee").getString("hint"))
        val save = formButton(formContractText("cancellation", "submitLabel")) {
            if (cancellationType.isBlank()) {
                fee.error = "Choose who cancelled first."
                return@formButton
            }
            val feeValue = readFormAmount("cancellation", "cancellation-fee", fee)
                ?: return@formButton
            try {
                val recordedAt = Instant.now().toString()
                val pickupStartedAt = shift.optString(
                    "pickupLegStartedAt",
                    shift.optString("stateEnteredAt"),
                )
                val cancellation = org.json.JSONObject()
                    .put("id", UUID.randomUUID().toString())
                    .put("shiftId", shift.getString("id"))
                    .put("pickupLegStartedAt", pickupStartedAt)
                    .put(
                        "pickupArrivedAt",
                        if (shift.optString("driverState") == "at-pickup") {
                            shift.getString("stateEnteredAt")
                        } else {
                            org.json.JSONObject.NULL
                        },
                    )
                    .put("cancellationType", cancellationType)
                    .put("cancellation-fee", feeValue)
                    .put("eventAt", recordedAt)
                    .put("recordedAt", recordedAt)
                    .put("location", org.json.JSONObject.NULL)
                shift.put("driverState", "idle")
                    .put("stateEnteredAt", recordedAt)
                    .put("pickupLegStartedAt", recordedAt)
                    .put("activeTripId", org.json.JSONObject.NULL)
                database.saveCancellationTransition(
                    shift,
                    cancellation,
                    UUID.randomUUID().toString(),
                )
                removeFloatingViews()
                showOverlay()
            } catch (error: Exception) {
                android.util.Log.e("DriverOverlay", "Native cancellation save failed", error)
                fee.error = "Save failed. Your entries are still here; please retry."
            }
        }
        showNativeForm(
            formContractText("cancellation", "heading"),
            listOf(driverButton, passengerButton, fee),
            listOf(
                formButton(formContractText("cancellation", "zeroFeeLabel")) { fee.setText("0") },
                save,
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
            "going-to-pickup" -> "GOING TO PICKUP  ·  SWIPE → START RIDE"
            "at-pickup" -> "GOING TO PICKUP  ·  SWIPE → START RIDE"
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
            shift.optString("driverState", "idle") in setOf("going-to-pickup", "at-pickup")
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

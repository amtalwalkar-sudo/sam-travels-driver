package com.samtravels.driver

import android.content.Context
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Owns overlay windows, their view hierarchy and touch/drag presentation.
 * DriverOverlayService remains the foreground-service lifecycle owner and
 * supplies business actions as callbacks.
 */
internal class DriverOverlayWindowPresenter(
    private val context: Context,
    private val windowManager: WindowManager,
    private val database: DriverStateDatabase,
    private val statePresenter: DriverOverlayStatePresenter,
    private val callbacks: Callbacks,
) {
    interface Callbacks {
        fun performCurrentStateAction()
        fun openFareForm()
        fun openCancellationForm()
        fun canCancelPickup(): Boolean
        fun onWindowShown()
    }

    private var overlayView: View? = null
    private var bubbleView: TextView? = null
    private var stateLabel: TextView? = null
    private var swipeBarView: FrameLayout? = null
    private var cancellationButton: Button? = null

    fun hasOverlay(): Boolean = overlayView != null
    fun hasBubble(): Boolean = bubbleView != null
    fun shouldCreateSwipeBar(): Boolean =
        DriverOverlayWindowPolicy.shouldCreateSwipeBar(hasOverlay(), hasBubble())

    fun setFormView(view: View) {
        overlayView = view
    }

    fun render(state: String, timer: String) {
        stateLabel?.let { label ->
            if (label.text.toString() != statePresenter.overlayLabel()) {
                label.text = statePresenter.overlayLabel()
            }
        }
        swipeBarView?.background = statePresenter.stateBackground(state, 0xB8)
        cancellationButton?.visibility =
            if (callbacks.canCancelPickup()) View.VISIBLE else View.GONE
        bubbleView?.let { bubble ->
            bubble.text = timer
            bubble.background = statePresenter.stateBackground(state, 0xE8)
        }
    }

fun showOverlay() {
        // Service start intents may be delivered repeatedly. Never create a
        // second window for the same service instance, and re-check persisted
        // state immediately before publishing a new overlay.
        if (!DriverOverlayWindowPolicy.shouldCreateSwipeBar(overlayView != null, bubbleView != null)) return
        if (!Settings.canDrawOverlays(context)) {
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
        val label = TextView(context).apply {
            text = statePresenter.overlayLabel()
            textSize = 13f
            maxLines = 2
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(dp(72), dp(12), dp(20), dp(12))
        }
        val handle = TextView(context).apply {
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
        val swipeBar = FrameLayout(context).apply {
            minimumHeight = dp(SWIPE_BAR_HEIGHT_DP)
            background = statePresenter.stateBackground(statePresenter.currentState(), 0xB8)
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

        val cancel = Button(context).apply {
            text = "CANCEL PICKUP"
            isAllCaps = true
            setOnClickListener { callbacks.openCancellationForm() }
            visibility = if (callbacks.canCancelPickup()) View.VISIBLE else View.GONE
            contentDescription = "Open cancellation entry before Start Ride"
        }

        val actionRow = LinearLayout(context).apply {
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

        val container = LinearLayout(context).apply {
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
        callbacks.onWindowShown()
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
        val touchSlop = android.view.ViewConfiguration.get(context).scaledTouchSlop.toFloat()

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
                        OverlayGesturePolicy.exceedsTouchSlop(dx, dy, touchSlop)
                    ) {
                        gestureMode = if (OverlayGesturePolicy.isVerticalDrag(dx, dy)) {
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
                                    statePresenter.overlayLabel()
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
                        OverlayGesturePolicy.shouldActivateSwipe(dx, dy, dp(SWIPE_ACTIVATION_DP).toFloat()) -> {
                            callbacks.performCurrentStateAction()
                        }
                        gestureMode == GESTURE_VERTICAL && params.y < -dp(28) -> {
                            minimizeOverlay()
                        }
                        OverlayGesturePolicy.isTap(dx, dy, touchSlop) &&
                            statePresenter.currentState() == "fare-pending" -> {
                            android.util.Log.d(
                                "DriverOverlay",
                                "Fare-pending tap received; opening shared React fare form.",
                            )
                            callbacks.openFareForm()
                        }
                        // Taps in other states and incomplete swipes are intentional no-ops.
                        // They must never launch/foreground the PWA MainActivity.
                    }
                    handle.animate().translationX(0f).setDuration(120).start()
                    label.text = statePresenter.overlayLabel()
                    gestureMode = GESTURE_NONE
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    handle.animate().translationX(0f).setDuration(120).start()
                    label.text = statePresenter.overlayLabel()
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

    fun minimizeOverlay() {
        val old = overlayView ?: return
        runCatching { windowManager.removeView(old) }
        overlayView = null
        stateLabel = null
        swipeBarView = null
        cancellationButton = null
        showBubble()
        callbacks.onWindowShown()
    }

    private fun showBubble() {
        val bubble = TextView(context).apply {
            text = statePresenter.currentTimer()
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(0xFFFFFFFF.toInt())
            gravity = Gravity.CENTER
            setPadding(dp(8), dp(8), dp(8), dp(8))
            background = statePresenter.stateBackground(statePresenter.currentState(), 0xE8)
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
                    if (OverlayGesturePolicy.isBubbleDrag(dx, dy, dp(8).toFloat())) moved = true
                    if (moved) {
                        params.gravity = Gravity.TOP or Gravity.START
                        params.x = OverlayGesturePolicy.bubbleX(
                            event.rawX,
                            dp(BUBBLE_WIDTH_DP),
                            context.context.resources.displayMetrics.widthPixels,
                        )
                        params.y = OverlayGesturePolicy.bubbleY(
                            event.rawY,
                            dp(BUBBLE_HEIGHT_DP),
                        )
                        runCatching { windowManager.updateViewLayout(view, params) }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) {
                        view.performClick()
                    } else {
                        val dockRight = OverlayGesturePolicy.shouldDockRight(event.rawX, context.resources.displayMetrics.widthPixels)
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

    fun expandOverlay() {
        bubbleView?.let { runCatching { windowManager.removeView(it) } }
        bubbleView = null
        showOverlay()
    }

    fun removeFloatingViews() {
        overlayView?.let { runCatching { windowManager.removeView(it) } }
        bubbleView?.let { runCatching { windowManager.removeView(it) } }
        if (::formHost.isInitialized) formHost.destroy()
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
        private const val GESTURE_NONE = 0
        private const val GESTURE_HORIZONTAL = 1
        private const val GESTURE_VERTICAL = 2
        private const val SWIPE_ACTIVATION_DP = 64
        private const val BUBBLE_WIDTH_DP = 76
        private const val BUBBLE_HEIGHT_DP = 56
        private const val SWIPE_BAR_HEIGHT_DP = 72
        private const val SWIPE_HANDLE_SIZE_DP = 52
    }
}

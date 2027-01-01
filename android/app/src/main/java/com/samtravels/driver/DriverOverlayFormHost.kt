package com.samtravels.driver

import android.content.Context
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.ConsoleMessage
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * Owns the overlay-only React form WebView, bridge validation and draft handoff.
 * Business commits are delegated to the shared DriverOperationsEngine callback.
 */
internal class DriverOverlayFormHost(
    private val context: Context,
    private val windowManager: WindowManager,
    private val database: DriverStateDatabase,
    private val mainHandler: Handler,
    private val executeEngineCommand: (JSONObject, (JSONObject) -> Unit) -> Unit,
    private val currentState: () -> String,
    private val onFinished: () -> Unit,
) {
    private var activeWebView: WebView? = null
    private var formSubmitting = false

    fun destroy() {
        activeWebView?.let { webView ->
            runCatching { webView.removeJavascriptInterface("NativeDriverForm") }
            runCatching { webView.stopLoading() }
            runCatching { webView.destroy() }
        }
        activeWebView = null
        formSubmitting = false
    }

fun show(formType: String): WebView {
        require(formType == "fare" || formType == "cancellation")
        formSubmitting = false

        val shift = database.getActiveShift()
            ?: throw IllegalStateException("There is no active shift for this form.")
        val draftStore = OverlayDraftStore(context, formType, shift, database)
        val initial = draftStore.restoreInitialState()
        android.util.Log.i(
            "DriverOverlay",
            "Restoring shared $formType form draft for shift=${shift.optString("id")} trip=${shift.optString("activeTripId")}: " +
                "hasFare=${initial.optString("fareAmount").isNotBlank()}, hasCancellationType=${initial.optString("cancellationType").isNotBlank()}.",
        )

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler(
                "/assets/",
                WebViewAssetLoader.AssetsPathHandler(context),
            )
            .build()
        val formWebView = WebView(context).apply {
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
                SharedDriverFormBridge(formType, draftStore, initial),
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
                        val keyboard = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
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
        activeWebView = formWebView
        formWebView.requestFocus()
        return formWebView
    }

    private inner class SharedDriverFormBridge(
        private val formType: String,
        private val draftStore: OverlayDraftStore,
        private val initialState: org.json.JSONObject,
    ) {
        @JavascriptInterface
        fun getInitialState(): String = initialState.toString()

        @JavascriptInterface
        fun persistDraft(value: String) {
            runCatching { draftStore.persist(value) }.onFailure {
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
                executeEngineCommand(command) { result ->
                    formSubmitting = false
                    if (result.optBoolean("ok")) {
                        android.util.Log.i(
                            "DriverOverlay",
                            "Shared $formType form committed; persisted state=" + currentState() + ".",
                        )
                        if (!draftStore.clearAfterCommit()) {
                            android.util.Log.w("DriverOverlay", "Committed form draft cleanup was deferred.")
                        }
                        onFinished()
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
                onFinished()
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
        // Engine callbacks can arrive on a WebView bridge thread. All WebView
        // evaluation must be marshalled back to Android's main thread.
        mainHandler.post {
            activeWebView?.evaluateJavascript(
                "window.__driverFormResult && window.__driverFormResult($result)",
                null,
            )
        }
    }
}

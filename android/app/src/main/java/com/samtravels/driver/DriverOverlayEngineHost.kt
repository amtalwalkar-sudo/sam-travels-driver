package com.samtravels.driver

import android.content.Context
import android.os.Handler
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONObject

/**
 * Hosts the one authoritative compiled DriverOperationsEngine for overlay use.
 * Owns WebView lifecycle, bridge callbacks, command correlation and timeouts.
 */
internal class DriverOverlayEngineHost(
    private val context: Context,
    private val database: DriverStateDatabase,
    private val mainHandler: Handler,
    private val locationCapture: DriverOverlayLocationCapture,
) {
    private lateinit var overlayEngineWebView: WebView
    @Volatile private var overlayEngineReady = false
    private val pendingEngineCommands = ConcurrentHashMap<String, String>()
    private val pendingEngineCallbacks = ConcurrentHashMap<String, (JSONObject) -> Unit>()

    fun initialize() {
private fun initializeOverlayEngine() {
        overlayEngineWebView = WebView(context).apply {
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
            database.saveShift(JSONObject(shift), operationId).toString()

        @JavascriptInterface fun saveTripTransition(
            shift: String,
            trip: String,
            operationId: String,
        ): String = database.saveTripTransition(
            JSONObject(shift),
            JSONObject(trip),
            operationId,
        ).toString()

        @JavascriptInterface fun saveCancellationTransition(
            shift: String,
            cancellation: String,
            operationId: String,
        ): String = database.saveCancellationTransition(
            JSONObject(shift),
            JSONObject(cancellation),
            operationId,
        ).toString()

        @JavascriptInterface fun saveFuelEntry(entry: String, operationId: String): String =
            database.saveFuelEntry(JSONObject(entry), operationId).toString()

        @JavascriptInterface fun saveCorrection(correction: String, operationId: String): String =
            database.saveCorrection(JSONObject(correction), operationId).toString()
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
                runCatching { JSONObject(resultJson) }
                    .onSuccess(callback)
                    .onFailure {
                        callback(
                            JSONObject()
                                .put("ok", false)
                                .put("reason", "invalid-engine-response"),
                        )
                    }
            }
        }
    }

    
    }

    fun destroy() {
        if (::overlayEngineWebView.isInitialized) {
            overlayEngineWebView.removeJavascriptInterface("NativeDriverState")
            overlayEngineWebView.removeJavascriptInterface("NativeOverlayBridge")
            overlayEngineWebView.stopLoading()
            overlayEngineWebView.destroy()
        }
        pendingEngineCallbacks.clear()
        pendingEngineCommands.clear()
    }

private inner class OverlayEngineRepositoryBridge {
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

    
private inner class OverlayEngineCallbackBridge {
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
                runCatching { JSONObject(resultJson) }
                    .onSuccess(callback)
                    .onFailure {
                        callback(
                            JSONObject()
                                .put("ok", false)
                                .put("reason", "invalid-engine-response"),
                        )
                    }
            }
        }
    }

    

fun requestCommand(
        command: JSONObject,
        onResult: (JSONObject) -> Unit,
    ) {
        val requestId = UUID.randomUUID().toString()
        pendingEngineCallbacks[requestId] = onResult
        mainHandler.postDelayed({
            if (pendingEngineCallbacks.remove(requestId) != null) {
                pendingEngineCommands.remove(requestId)
                onResult(
                    JSONObject()
                        .put("ok", false)
                        .put("reason", "operations-engine-timeout"),
                )
            }
        }, 15_000L)

        val needsLocation =
            command.optString("action") == "swipe" ||
                command.optString("action") == "submitCancellation"
        val dispatch: (JSONObject?) -> Unit = { location ->
            if (pendingEngineCallbacks.containsKey(requestId)) {
                if (needsLocation && !command.has("location")) {
                    command.put("location", location ?: JSONObject.NULL)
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
                            JSONObject()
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
            // Save the event with the best already-known fix immediately. Fresh
            // provider polling continues independently for the next transition.
            val immediate = bestEffortLocationSnapshot()
            command.put("location", immediate ?: JSONObject.NULL)
            dispatch(immediate)
            captureCurrentLocationSnapshot { /* cache is updated by the provider callback */ }
        } else {
            dispatch(null)
        }
    }

    private fun evaluateOverlayEngine(requestId: String, commandJson: String) {
        if (!overlayEngineReady || !::overlayEngineWebView.isInitialized) return
        val script =
            "window.SamTravelsOverlayEngine.execute(" +
                JSONObject.quote(requestId) + "," +
                JSONObject.quote(commandJson) +
                ")"
        overlayEngineWebView.evaluateJavascript(script, null)
    }

    
}

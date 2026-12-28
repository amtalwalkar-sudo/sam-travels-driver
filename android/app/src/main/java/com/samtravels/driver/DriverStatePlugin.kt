package com.samtravels.driver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

/** Narrow bridge to the one native driver-state database. */
@CapacitorPlugin(name = "DriverState")
class DriverStatePlugin : Plugin() {
    private lateinit var database: DriverStateDatabase
    private var stateChangeReceiverRegistered = false
    private val overlayStateChangeReceiver = object : BroadcastReceiver() {
        override fun onReceive(receiverContext: Context?, intent: Intent?) {
            if (intent?.action != DriverOverlayService.ACTION_DRIVER_STATE_CHANGED) return
            val event = JSObject()
                .put("entity", intent.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE_ENTITY) ?: "workflow")
                .put("source", intent.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE_SOURCE) ?: "overlay")
            intent.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE_SHIFT_ID)?.let {
                event.put("shiftId", it)
            }
            intent.getStringExtra(DriverOverlayService.EXTRA_DRIVER_STATE)?.let {
                event.put("driverState", it)
            }
            intent.getStringExtra(DriverOverlayService.EXTRA_STATE_ENTERED_AT)?.let {
                event.put("stateEnteredAt", it)
            }
            notifyListeners("driverStateChanged", event)
        }
    }

    override fun load() {
        val appContext = context.applicationContext
        database = DriverStateDatabase(appContext)
        ContextCompat.registerReceiver(
            appContext,
            overlayStateChangeReceiver,
            IntentFilter(DriverOverlayService.ACTION_DRIVER_STATE_CHANGED),
            ContextCompat.RECEIVER_NOT_EXPORTED,
        )
        stateChangeReceiverRegistered = true
    }

    override fun handleOnDestroy() {
        if (stateChangeReceiverRegistered) {
            context.applicationContext.unregisterReceiver(overlayStateChangeReceiver)
            stateChangeReceiverRegistered = false
        }
        if (::database.isInitialized) database.close()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getActiveShift(call: PluginCall) {
        runSafely(call) {
            val result = JSObject()
            val shift = database.getActiveShift()
            if (shift == null) result.put("shift", JSObject.NULL)
            else result.put("shift", JSObject(shift.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getLatestCompletedShift(call: PluginCall) {
        runSafely(call) {
            val result = JSObject()
            val shift = database.getLatestCompletedShift()
            if (shift == null) result.put("shift", JSObject.NULL)
            else result.put("shift", JSObject(shift.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getShiftById(call: PluginCall) {
        runSafely(call) {
            val id = call.getString("id")?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Shift ID is required.")
            val result = JSObject()
            val shift = database.getShiftById(id)
            if (shift == null) result.put("shift", JSObject.NULL)
            else result.put("shift", JSObject(shift.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getTripById(call: PluginCall) {
        runSafely(call) {
            val id = call.getString("id")?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Trip ID is required.")
            val result = JSObject()
            val trip = database.getTripById(id)
            if (trip == null) result.put("trip", JSObject.NULL)
            else result.put("trip", JSObject(trip.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getCancellationById(call: PluginCall) {
        runSafely(call) {
            val id = call.getString("id")?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("Cancellation ID is required.")
            val cancellation = database.getCancellationById(id)
            val result = JSObject()
            if (cancellation == null) result.put("cancellation", JSObject.NULL) else result.put("cancellation", JSObject(cancellation.toString()))
            call.resolve(result)
        }
    }


    @PluginMethod
    fun getAllShifts(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllShifts().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("shifts", values))
        }
    }

    @PluginMethod
    fun getAllTrips(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllTrips().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("trips", values))
        }
    }

    @PluginMethod
    fun getAllCancellations(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllCancellations().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("cancellations", values))
        }
    }

    @PluginMethod
    fun getAllFuelEntries(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllFuelEntries().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("entries", values))
        }
    }

    @PluginMethod
    fun getAllCorrections(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllCorrections().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("corrections", values))
        }
    }

    @PluginMethod
    fun getLatestFuelEntry(call: PluginCall) {
        runSafely(call) {
            val entry = database.getLatestFuelEntry()
            val result = JSObject()
            if (entry == null) result.put("entry", JSObject.NULL)
            else result.put("entry", JSObject(entry.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun saveCorrection(call: PluginCall) {
        runSafely(call) {
            val correction = call.getObject("correction")
                ?: throw IllegalArgumentException("Correction payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveCorrection(
                JSONObject(correction.toString()),
                operationId,
            )
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "correction"))
        }
    }

    @PluginMethod
    fun saveFuelEntry(call: PluginCall) {
        runSafely(call) {
            val entry = call.getObject("entry")
                ?: throw IllegalArgumentException("Fuel entry payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveFuelEntry(
                JSONObject(entry.toString()),
                operationId,
            )
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "fuel"))
        }
    }

    @PluginMethod
    fun saveCancellationTransition(call: PluginCall) {
        runSafely(call) {
            val shift = call.getObject("shift") ?: throw IllegalArgumentException("Shift payload is required.")
            val cancellation = call.getObject("cancellation") ?: throw IllegalArgumentException("Cancellation payload is required.")
            val operationId = call.getString("operationId")?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveCancellationTransition(JSONObject(shift.toString()), JSONObject(cancellation.toString()), operationId)
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "cancellation"))
        }
    }

    @PluginMethod
    fun saveShift(call: PluginCall) {
        runSafely(call) {
            val shift = call.getObject("shift")
                ?: throw IllegalArgumentException("Shift payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveShift(JSONObject(shift.toString()), operationId)
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "shift"))
        }
    }

    @PluginMethod
    fun saveTripTransition(call: PluginCall) {
        runSafely(call) {
            val shift = call.getObject("shift")
                ?: throw IllegalArgumentException("Shift payload is required.")
            val trip = call.getObject("trip")
                ?: throw IllegalArgumentException("Trip payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveTripTransition(
                JSONObject(shift.toString()),
                JSONObject(trip.toString()),
                operationId,
            )
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "trip"))
        }
    }

    @PluginMethod
    fun shareDiagnostics(call: PluginCall) {
        runSafely(call) {
            val databaseHealth = try {
                database.getHealthSummary()
            } catch (error: Exception) {
                LocalDiagnostics.record(context, "database.health_check.failed", error)
                "unavailable (${error.javaClass.simpleName})"
            }
            val report = LocalDiagnostics.createReport(context, databaseHealth)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, "Sam Travels diagnostic report")
                putExtra(Intent.EXTRA_TEXT, report)
            }
            activity.startActivity(Intent.createChooser(intent, "Share Sam Travels diagnostics"))
            call.resolve()
        }
    }

    private inline fun runSafely(call: PluginCall, action: () -> Unit) {
        try {
            action()
        } catch (error: Exception) {
            LocalDiagnostics.record(context, "native.persistence.command.failed", error)
            call.reject(error.message ?: "Local persistence failed.", "PERSISTENCE_FAILED", error)
        }
    }
}

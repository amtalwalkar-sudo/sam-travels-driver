package com.samtravels.driver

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

    override fun load() {
        database = DriverStateDatabase(context.applicationContext)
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

    private inline fun runSafely(call: PluginCall, action: () -> Unit) {
        try {
            action()
        } catch (error: Exception) {
            call.reject(error.message ?: "Local persistence failed.", "PERSISTENCE_FAILED", error)
        }
    }
}

package com.samtravels.driver

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** User-controlled permission and lifecycle bridge for the native floating bar. */
@CapacitorPlugin(name = "OverlayControl")
class OverlayControlPlugin : Plugin() {
    @PluginMethod
    fun getStatus(call: PluginCall) {
        call.resolve(
            JSObject()
                .put("supported", true)
                .put("permissionGranted", Settings.canDrawOverlays(context))
                .put("running", DriverOverlayServiceState.isRunning),
        )
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (Settings.canDrawOverlays(context)) {
            call.resolve(JSObject().put("permissionGranted", true))
            return
        }
        val intent = Intent(
            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
            Uri.parse("package:${context.packageName}"),
        )
        activity.startActivityForResult(call, intent, "overlayPermission")
    }

    @PluginMethod
    fun start(call: PluginCall) {
        if (!Settings.canDrawOverlays(context)) {
            call.reject("Allow display over other apps before starting the floating bar.")
            return
        }
        val intent = Intent(context, DriverOverlayService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
        call.resolve(JSObject().put("started", true))
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        context.stopService(Intent(context, DriverOverlayService::class.java))
        call.resolve(JSObject().put("stopped", true))
    }
}

/** Process-local indication only; Android may recreate the service after process death. */
internal object DriverOverlayServiceState {
    @Volatile
    var isRunning: Boolean = false
}

package com.samtravels.driver

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/** User-controlled permission and lifecycle bridge for the native floating bar and location capture. */
@CapacitorPlugin(
    name = "OverlayControl",
    permissions = [
        Permission(
            alias = "location",
            strings = [
                Manifest.permission.ACCESS_COARSE_LOCATION,
                Manifest.permission.ACCESS_FINE_LOCATION,
            ],
        ),
    ],
)
class OverlayControlPlugin : Plugin() {
    private fun hasLocationPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    @PluginMethod
    fun getLocationStatus(call: PluginCall) {
        call.resolve(JSObject().put("permissionGranted", hasLocationPermission()))
    }

    @PluginMethod
    fun requestLocationPermission(call: PluginCall) {
        if (hasLocationPermission()) {
            call.resolve(JSObject().put("permissionGranted", true))
            return
        }
        requestPermissionForAlias("location", call, "locationPermissionResult")
    }

    @PermissionCallback
    private fun locationPermissionResult(call: PluginCall) {
        call.resolve(JSObject().put("permissionGranted", hasLocationPermission()))
    }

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
        startActivityForResult(call, intent, "overlayPermissionResult")
    }

    @ActivityCallback
    private fun overlayPermissionResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        call.resolve(
            JSObject().put("permissionGranted", Settings.canDrawOverlays(context)),
        )
    }

    @PluginMethod
    fun consumePendingAction(call: PluginCall) {
        val intent = activity.intent
        val action = intent.getStringExtra(DriverOverlayService.EXTRA_OVERLAY_ACTION)
        intent.removeExtra(DriverOverlayService.EXTRA_OVERLAY_ACTION)
        call.resolve(JSObject().put("action", action ?: JSObject.NULL))
    }

    @PluginMethod
    fun start(call: PluginCall) {
        if (!Settings.canDrawOverlays(context)) {
            call.reject("Allow display over other apps before starting the floating bar.")
            return
        }
        val intent = Intent(context, DriverOverlayService::class.java)
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
        call.resolve(JSObject().put("started", true))
    }

    @PluginMethod
    fun expand(call: PluginCall) {
        if (!Settings.canDrawOverlays(context) || !DriverOverlayServiceState.isRunning) {
            call.resolve(JSObject().put("expanded", false))
            return
        }
        val intent = Intent(context, DriverOverlayService::class.java).apply {
            action = DriverOverlayService.ACTION_EXPAND
        }
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
        call.resolve(JSObject().put("expanded", true))
    }

    @PluginMethod
    fun minimize(call: PluginCall) {
        if (!Settings.canDrawOverlays(context) || !DriverOverlayServiceState.isRunning) {
            call.resolve(JSObject().put("minimized", false))
            return
        }
        val intent = Intent(context, DriverOverlayService::class.java).apply {
            action = DriverOverlayService.ACTION_MINIMIZE
        }
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
        call.resolve(JSObject().put("minimized", true))
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        context.stopService(Intent(context, DriverOverlayService::class.java))
        call.resolve(JSObject().put("stopped", true))
    }
}

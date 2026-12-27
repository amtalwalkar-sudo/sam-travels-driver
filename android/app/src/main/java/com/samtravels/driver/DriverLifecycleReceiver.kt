package com.samtravels.driver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.util.Log

/**
 * Restores the driver overlay after a device reboot or in-place app update.
 * The database remains authoritative; no previous UI action is replayed.
 */
class DriverLifecycleReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        Log.i(TAG, "Received lifecycle recovery broadcast: $action")
        if (
            action != Intent.ACTION_BOOT_COMPLETED &&
            action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) return

        val appContext = context.applicationContext
        ClockIntegrityMonitor.inspect(appContext)
        val activeShift = try {
            val database = DriverStateDatabase(appContext)
            try {
                database.getActiveShift()
            } finally {
                database.close()
            }
        } catch (error: Exception) {
            LocalDiagnostics.record(appContext, "lifecycle.recovery.database_read_failed", error)
            Log.e(TAG, "Could not inspect local driver state during lifecycle recovery.", error)
            null
        }
        val overlayPermission = Settings.canDrawOverlays(appContext)
        Log.i(
            TAG,
            "Recovery prerequisites: overlayPermission=$overlayPermission, " +
                "activeShiftPresent=${activeShift != null}, " +
                "shiftStatus=${activeShift?.optString("status")}, " +
                "driverState=${activeShift?.optString("driverState")}, " +
                "hasActiveTrip=${activeShift?.optString("activeTripId")?.let { it.isNotBlank() && it != "null" } == true}",
        )
        if (!DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(activeShift?.toRecoveryState(), overlayPermission)) {
            Log.i(TAG, "Overlay recovery not required: no eligible active shift or overlay permission.")
            return
        }

        val serviceIntent = Intent(appContext, DriverOverlayService::class.java)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                appContext.startForegroundService(serviceIntent)
                Log.i(TAG, "Requested foreground overlay restoration.")
            } else {
                appContext.startService(serviceIntent)
            }
        } catch (error: Exception) {
            // Android/OEM background-start restrictions are not allowed to affect
            // the committed shift. The next app launch can reconcile the overlay.
            LocalDiagnostics.record(appContext, "lifecycle.recovery.service_start_rejected", error)
            Log.e(TAG, "Android did not permit automatic overlay restoration.", error)
        }
    }

    private fun org.json.JSONObject.toRecoveryState() = PersistedDriverShift(
        status = optString("status"),
        driverState = optString("driverState"),
        activeTripId = optString("activeTripId").takeIf { it.isNotBlank() && it != "null" },
    )

    private companion object {
        const val TAG = "DriverLifecycle"
    }
}

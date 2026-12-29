package com.samtravels.driver

import android.app.Activity
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings

/**
 * Debug-only lifecycle harness entry point. It starts the real foreground
 * service from a foreground Activity, then exits so the host can kill the
 * app process without an attached instrumentation runner.
 */
class LifecycleRecoveryTestActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val database = DriverStateDatabase(applicationContext)
        val activeShift = try {
            database.getActiveShift()
        } finally {
            database.close()
        }
        if (DriverLifecycleRecoveryPolicy.shouldRestoreOverlay(
                activeShift?.toRecoveryState(),
                Settings.canDrawOverlays(applicationContext),
            )
        ) {
            val serviceIntent = Intent(applicationContext, DriverOverlayService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                applicationContext.startForegroundService(serviceIntent)
            } else {
                applicationContext.startService(serviceIntent)
            }
        }
        finish()
    }
}

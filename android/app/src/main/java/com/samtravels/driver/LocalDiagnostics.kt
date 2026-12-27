package com.samtravels.driver

import android.content.Context
import android.os.Build
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Small bounded support log stored separately from business records.
 * It never records payloads, coordinates, fares, odometers, or driver identity.
 */
internal object LocalDiagnostics {
    private const val TAG = "SamTravelsDiagnostics"
    private const val FILE_NAME = "sam-travels-diagnostics.jsonl"
    private const val MAX_LOG_BYTES = 96 * 1024L
    private const val MAX_LOG_LINES = 500
    private val lock = Any()

    fun record(
        context: Context,
        event: String,
        error: Throwable? = null,
        metrics: Map<String, Long> = emptyMap(),
    ) {
        val safeEvent = event.takeIf { it.matches(Regex("[a-z0-9._-]{1,80}")) } ?: "unknown"
        val row = JSONObject()
            .put("at", BusinessTime.now())
            .put("event", safeEvent)
        if (error != null) row.put("errorType", error.javaClass.simpleName)
        if (metrics.isNotEmpty()) {
            val metricObject = JSONObject()
            metrics.forEach { (key, value) ->
                if (key.matches(Regex("[a-zA-Z0-9._-]{1,40}"))) metricObject.put(key, value)
            }
            row.put("metrics", metricObject)
        }

        try {
            synchronized(lock) {
                val file = File(context.filesDir, FILE_NAME)
                file.parentFile?.mkdirs()
                FileOutputStream(file, true).bufferedWriter(Charsets.UTF_8).use { writer ->
                    writer.append(row.toString()).append('\n')
                }
                trimIfNeeded(file)
            }
        } catch (loggingError: Exception) {
            // Diagnostics must never interfere with a driver operation.
            Log.e(TAG, "Could not persist a local diagnostic event.", loggingError)
        }
        Log.w(TAG, "event=$safeEvent errorType=${error?.javaClass?.simpleName ?: "none"}")
    }

    fun createReport(context: Context, databaseHealth: String): String {
        @Suppress("DEPRECATION")
        val packageInfo = context.packageManager.getPackageInfo(context.packageName, 0)
        @Suppress("DEPRECATION")
        val legacyVersionCode = packageInfo.versionCode
        val versionCode = if (Build.VERSION.SDK_INT >= 28) {
            packageInfo.longVersionCode
        } else {
            legacyVersionCode.toLong()
        }
        val log = synchronized(lock) {
            val file = File(context.filesDir, FILE_NAME)
            if (file.exists()) runCatching { file.readText(Charsets.UTF_8) }
                .getOrElse { "(diagnostic log could not be read)" }
            else "(no diagnostic events recorded)"
        }
        return buildString {
            appendLine("Sam Travels Driver Edition diagnostic report")
            appendLine("Generated IST: ${BusinessTime.now()}")
            appendLine("Package: ${context.packageName}")
            appendLine("App version: ${packageInfo.versionName ?: "unknown"} ($versionCode)")
            appendLine("Android API: ${Build.VERSION.SDK_INT}")
            appendLine("Android release: ${Build.VERSION.RELEASE}")
            appendLine("Database: $databaseHealth")
            appendLine()
            appendLine("Recent technical events (no business payloads or coordinates):")
            append(log)
        }
    }

    private fun trimIfNeeded(file: File) {
        if (file.length() <= MAX_LOG_BYTES) return
        val recentLines = file.readLines(Charsets.UTF_8).takeLast(MAX_LOG_LINES)
        val temporary = File(file.parentFile, "$FILE_NAME.tmp")
        temporary.writeText(
            if (recentLines.isEmpty()) "" else recentLines.joinToString("\n", postfix = "\n"),
            Charsets.UTF_8,
        )
        if (!temporary.renameTo(file)) temporary.delete()
    }
}

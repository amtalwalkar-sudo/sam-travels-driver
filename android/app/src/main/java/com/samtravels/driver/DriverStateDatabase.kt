package com.samtravels.driver

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.security.MessageDigest
import java.time.Instant
import org.json.JSONObject

/**
 * The single Android source of truth for driver workflow state.
 * Both the Capacitor WebView and the native overlay use this coordinator.
 */
internal class DriverStateDatabase(context: Context) :
    SQLiteOpenHelper(context, DATABASE_NAME, null, DATABASE_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE shifts (
                id TEXT PRIMARY KEY NOT NULL,
                started_at TEXT NOT NULL,
                start_odometer_km REAL NOT NULL CHECK(start_odometer_km >= 0),
                ended_at TEXT,
                end_odometer_km REAL CHECK(end_odometer_km IS NULL OR end_odometer_km >= 0),
                status TEXT NOT NULL CHECK(status IN ('active', 'completed'))
            )""".trimIndent()
        )
        db.execSQL("CREATE UNIQUE INDEX one_active_shift ON shifts(status) WHERE status = 'active'")
        db.execSQL(
            """CREATE TABLE operations (
                operation_id TEXT PRIMARY KEY NOT NULL,
                payload_sha256 TEXT NOT NULL,
                committed_at TEXT NOT NULL
            )""".trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Schema changes must be additive and versioned. Never silently discard driver records.
        if (oldVersion != DATABASE_VERSION) {
            throw IllegalStateException("No safe migration exists from database version $oldVersion to $newVersion.")
        }
    }

    fun getActiveShift(): JSONObject? = readableDatabase.rawQuery(
        "SELECT * FROM shifts WHERE status = 'active' LIMIT 1",
        null,
    ).use { cursor ->
        if (cursor.moveToFirst()) cursor.toShiftJson() else null
    }

    fun getLatestCompletedShift(): JSONObject? = readableDatabase.rawQuery(
        "SELECT * FROM shifts WHERE status = 'completed' ORDER BY ended_at DESC LIMIT 1",
        null,
    ).use { cursor ->
        if (cursor.moveToFirst()) cursor.toShiftJson() else null
    }

    fun getShiftById(id: String): JSONObject? = readableDatabase.rawQuery(
        "SELECT * FROM shifts WHERE id = ? LIMIT 1",
        arrayOf(id),
    ).use { cursor ->
        if (cursor.moveToFirst()) cursor.toShiftJson() else null
    }

    @Synchronized
    fun saveShift(shift: JSONObject, operationId: String): JSONObject {
        require(operationId.isNotBlank()) { "Operation ID cannot be empty." }
        val id = shift.getString("id")
        val startedAt = shift.getString("startedAt")
        val startOdometer = shift.getDouble("startOdometerKm")
        val status = shift.getString("status")
        require(id.isNotBlank()) { "Shift ID cannot be empty." }
        require(startOdometer.isFinite() && startOdometer >= 0) { "Invalid start odometer." }
        require(status == "active" || status == "completed") { "Invalid shift status." }
        Instant.parse(startedAt)
        val endedAt = shift.optString("endedAt").takeIf { it.isNotBlank() && it != "null" }
        val endOdometer = if (shift.isNull("endOdometerKm")) null else shift.optDouble("endOdometerKm")
        if (status == "completed") {
            require(endedAt != null && endOdometer != null && endOdometer.isFinite()) {
                "Completed shifts require an end time and end odometer."
            }
            require(Instant.parse(endedAt) >= Instant.parse(startedAt)) { "Shift end precedes start." }
            require(endOdometer >= startOdometer) { "End odometer precedes start." }
        } else {
            require(endedAt == null && endOdometer == null) { "Active shifts cannot have end values." }
        }

        val canonical = JSONObject()
            .put("id", id)
            .put("startedAt", startedAt)
            .put("startOdometerKm", startOdometer)
            .put("endedAt", endedAt ?: JSONObject.NULL)
            .put("endOdometerKm", endOdometer ?: JSONObject.NULL)
            .put("status", status)
            .toString()
        val digest = sha256(canonical)
        val db = writableDatabase
        db.beginTransaction()
        try {
            db.rawQuery(
                "SELECT payload_sha256, committed_at FROM operations WHERE operation_id = ?",
                arrayOf(operationId),
            ).use { cursor ->
                if (cursor.moveToFirst()) {
                    require(cursor.getString(0) == digest) {
                        "Operation ID was already used for a different command."
                    }
                    val prior = JSONObject()
                        .put("operationId", operationId)
                        .put("committedAt", cursor.getString(1))
                        .put("outcome", "already-committed")
                    db.setTransactionSuccessful()
                    return prior
                }
            }

            val existingStatus = db.rawQuery(
                "SELECT status FROM shifts WHERE id = ? LIMIT 1",
                arrayOf(id),
            ).use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }
            if (status == "active") {
                require(existingStatus == null) { "A shift with this ID already exists." }
            } else {
                require(existingStatus == "active") { "Only the active shift can be completed." }
            }

            val values = ContentValues().apply {
                put("id", id)
                put("started_at", startedAt)
                put("start_odometer_km", startOdometer)
                if (endedAt == null) putNull("ended_at") else put("ended_at", endedAt)
                if (endOdometer == null) putNull("end_odometer_km") else put("end_odometer_km", endOdometer)
                put("status", status)
            }
            val updated = db.update("shifts", values, "id = ?", arrayOf(id))
            if (updated == 0) {
                check(db.insertOrThrow("shifts", null, values) != -1L) { "Shift could not be saved." }
            }

            val committedAt = Instant.now().toString()
            val operation = ContentValues().apply {
                put("operation_id", operationId)
                put("payload_sha256", digest)
                put("committed_at", committedAt)
            }
            check(db.insertOrThrow("operations", null, operation) != -1L)
            db.setTransactionSuccessful()
            return JSONObject()
                .put("operationId", operationId)
                .put("committedAt", committedAt)
                .put("outcome", "committed")
        } finally {
            db.endTransaction()
        }
    }

    private fun android.database.Cursor.toShiftJson(): JSONObject = JSONObject()
        .put("id", getString(getColumnIndexOrThrow("id")))
        .put("startedAt", getString(getColumnIndexOrThrow("started_at")))
        .put("startOdometerKm", getDouble(getColumnIndexOrThrow("start_odometer_km")))
        .put("endedAt", getString(getColumnIndexOrThrow("ended_at")) ?: JSONObject.NULL)
        .put("endOdometerKm", if (isNull(getColumnIndexOrThrow("end_odometer_km"))) JSONObject.NULL else getDouble(getColumnIndexOrThrow("end_odometer_km")))
        .put("status", getString(getColumnIndexOrThrow("status")))

    private fun sha256(value: String): String = MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }

    companion object {
        private const val DATABASE_NAME = "sam-travels-driver.db"
        private const val DATABASE_VERSION = 1
    }
}

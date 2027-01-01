package com.samtravels.driver

import android.content.ContentValues
import java.time.Instant
import org.json.JSONObject

/** Owns the fuelentry write transaction on the shared driver database. */
internal class DriverFuelWriteOperation(private val database: DriverStateDatabase) {
        fun saveFuelEntry(entry: JSONObject, operationId: String): JSONObject {
            require(operationId.isNotBlank()) { "Operation ID cannot be empty." }
            val id = entry.getString("id")
            val shiftId = entry.optString("shiftId").takeIf { it.isNotBlank() && it != "null" }
            val fuelType = entry.getString("fuelType")
            val quantityKg = entry.getDouble("quantityKg")
            val pricePerKg = entry.getDouble("pricePerKg")
            val totalAmount = entry.getDouble("totalAmount")
            val odometerKm = entry.getDouble("odometerKm")
            val partialTankFill = entry.getBoolean("partialTankFill")
            val location = entry.optJSONObject("location")
            val latitude = location?.optDouble("latitude")?.takeIf { it.isFinite() }
            val longitude = location?.optDouble("longitude")?.takeIf { it.isFinite() }
            val accuracyMeters = location?.optDouble("accuracyMeters")?.takeIf { it.isFinite() && it >= 0 }
            val locationCapturedAt = location?.optString("capturedAt")?.takeIf { !it.isNullOrBlank() && it != "null" }
            val eventAtText = entry.getString("eventAt")
            val recordedAtText = entry.getString("recordedAt")
            val eventAt = BusinessTime.parse(eventAtText)
            val recordedAt = BusinessTime.parse(recordedAtText)
            require(id.isNotBlank()) { "Fuel entry ID cannot be empty." }
            require(fuelType == "cng") { "Unsupported fuel type." }
            require(quantityKg.isFinite() && quantityKg > 0) { "Invalid CNG quantity." }
            require(pricePerKg.isFinite() && pricePerKg > 0) { "Invalid CNG unit price." }
            require(totalAmount.isFinite() && totalAmount > 0) { "Invalid fuel total." }
            require(odometerKm.isFinite() && odometerKm >= 0) { "Invalid fuel odometer." }
            require(recordedAt >= eventAt) { "Fuel recording time precedes the event." }
            require((latitude == null) == (longitude == null)) { "Fuel GPS coordinates are incomplete." }
            if (latitude != null && longitude != null) {
                require(latitude in -90.0..90.0 && longitude in -180.0..180.0) { "Fuel GPS coordinates are invalid." }
                require(locationCapturedAt != null) { "Fuel GPS capture time is missing." }
                BusinessTime.parse(locationCapturedAt)
            }
    
            val legacyDigest = DriverOperationReceipts.sha256(entry.toString())
            val digest = DriverOperationReceipts.sha256(DriverOperationReceipts.canonicalJson(entry))
            val db = database.writableDatabase
            db.beginTransaction()
            try {
                DriverOperationReceipts.priorReceipt(db, operationId, digest, legacyDigest)?.let {
                    db.setTransactionSuccessful()
                    return it
                }
    
                val latestOdometer = db.rawQuery(
                    "SELECT odometer_km, event_at, recorded_at FROM fuel_entries",
                    null,
                ).use { cursor ->
                    var latestEventAt: Instant? = null
                    var latestRecordedAt: Instant? = null
                    var odometer = 0.0
                    while (cursor.moveToNext()) {
                        val eventAt = BusinessTime.parse(cursor.getString(1))
                        val recordedAt = BusinessTime.parse(cursor.getString(2))
                        val isLater = latestEventAt?.let {
                            eventAt > it || (eventAt == it && recordedAt > (latestRecordedAt ?: Instant.MIN))
                        } ?: true
                        if (isLater) {
                            latestEventAt = eventAt
                            latestRecordedAt = recordedAt
                            odometer = cursor.getDouble(0)
                        }
                    }
                    odometer
                }
                var minimumOdometer = latestOdometer
                if (shiftId != null) {
                    val shiftReference = db.rawQuery(
                        "SELECT status, start_odometer_km, started_at FROM shifts WHERE id = ? LIMIT 1",
                        arrayOf(shiftId),
                    ).use { cursor ->
                        if (cursor.moveToFirst()) {
                            Triple(cursor.getString(0), cursor.getDouble(1), BusinessTime.parse(cursor.getString(2)))
                        } else null
                    } ?: throw IllegalArgumentException("The associated shift could not be found.")
                    require(shiftReference.first == "active") {
                        "Fuel entry must reference the currently active shift."
                    }
                    require(eventAt >= shiftReference.third) {
                        "Fuel event cannot precede the associated shift."
                    }
                    minimumOdometer = maxOf(minimumOdometer, shiftReference.second)
                }
                require(odometerKm >= minimumOdometer) {
                    "Fuel odometer cannot be lower than the previous recorded reading."
                }
                val values = ContentValues().apply {
                    put("id", id)
                    if (shiftId == null) putNull("shift_id") else put("shift_id", shiftId)
                    put("fuel_type", fuelType)
                    put("quantity_kg", quantityKg)
                    put("price_per_kg", pricePerKg)
                    put("total_amount", totalAmount)
                    put("odometer_km", odometerKm)
                    put("partial_tank_fill", if (partialTankFill) 1 else 0)
                    put("event_at", eventAtText)
                    put("recorded_at", recordedAtText)
                    if (latitude == null) putNull("location_latitude") else put("location_latitude", latitude)
                    if (longitude == null) putNull("location_longitude") else put("location_longitude", longitude)
                    if (accuracyMeters == null) putNull("location_accuracy_m") else put("location_accuracy_m", accuracyMeters)
                    if (locationCapturedAt == null) putNull("location_captured_at") else put("location_captured_at", locationCapturedAt)
                    if (location == null) putNull("location_snapshot_json") else put("location_snapshot_json", location.toString())
                }
                check(db.insertOrThrow("fuel_entries", null, values) != -1L) {
                    "Fuel entry could not be saved."
                }
                val committedAt = BusinessTime.now()
                DriverOperationReceipts.insert(db, operationId, digest, committedAt)
                db.setTransactionSuccessful()
                return DriverOperationReceipts.receipt(operationId, committedAt, "committed")
            } finally {
                db.endTransaction()
            }
        }
}

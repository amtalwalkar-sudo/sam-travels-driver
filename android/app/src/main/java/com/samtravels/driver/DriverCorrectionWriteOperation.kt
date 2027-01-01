package com.samtravels.driver

import android.content.ContentValues
import org.json.JSONObject

/** Owns the correction write transaction on the shared driver database. */
internal class DriverCorrectionWriteOperation(private val database: DriverStateDatabase) {
        fun saveCorrection(correction: JSONObject, operationId: String): JSONObject {
            require(operationId.isNotBlank()) { "Operation ID cannot be empty." }
            val id = correction.getString("id")
            val targetType = correction.getString("targetType")
            val targetId = correction.getString("targetId")
            val field = correction.getString("field")
            val previousValue = correction.getDouble("previousValue")
            val correctedValue = correction.getDouble("correctedValue")
            val reason = correction.getString("reason")
            val recordedAtText = correction.getString("recordedAt")
            val recordedAt = BusinessTime.parse(recordedAtText)
    
            require(id.isNotBlank() && targetId.isNotBlank()) { "Correction and target IDs are required." }
            require(reason.isNotBlank()) { "correction-reason-required" }
            require(reason.length <= 500) { "correction-reason-too-long" }
            require(
                previousValue.isFinite() && previousValue >= 0 &&
                    correctedValue.isFinite() && correctedValue >= 0 &&
                    correctedValue != previousValue
            ) {
                "Correction values must be finite and non-negative."
            }
    
            val table: String
            val column: String
            val recordedAtColumn: String
            when (targetType) {
                "trip" -> {
                    table = "trips"
                    recordedAtColumn = "fare_submitted_at"
                    column = when (field) {
                        "fareAmount" -> "fare_amount"
                        "tollAmount" -> "toll_amount"
                        "parkingAmount" -> "parking_amount"
                        else -> throw IllegalArgumentException("Unsupported trip correction field.")
                    }
                }
                "cancellation" -> {
                    require(field == "feeAmount") { "Unsupported cancellation correction field." }
                    table = "cancellations"
                    recordedAtColumn = "recorded_at"
                    column = "fee_amount"
                }
                "fuel" -> {
                    table = "fuel_entries"
                    recordedAtColumn = "recorded_at"
                    column = when (field) {
                        "pricePerKg" -> "price_per_kg"
                        "totalAmount" -> "total_amount"
                        "odometerKm" -> "odometer_km"
                        else -> throw IllegalArgumentException("Unsupported fuel correction field.")
                    }
                    if (field != "odometerKm") {
                        require(correctedValue > 0) { "Fuel price and amount must be greater than zero." }
                    }
                }
                else -> throw IllegalArgumentException("Unsupported correction target type.")
            }
    
            val legacyDigest = DriverOperationReceipts.sha256(correction.toString())
            val digest = DriverOperationReceipts.sha256(DriverOperationReceipts.canonicalJson(correction))
            val db = database.writableDatabase
            db.beginTransaction()
            try {
                DriverOperationReceipts.priorReceipt(db, operationId, digest, legacyDigest)?.let {
                    db.setTransactionSuccessful()
                    return it
                }
    
                val targetValues = db.rawQuery(
                    "SELECT $column, $recordedAtColumn FROM $table WHERE id = ? LIMIT 1",
                    arrayOf(targetId),
                ).use { cursor ->
                    if (cursor.moveToFirst() && !cursor.isNull(0) && !cursor.isNull(1)) {
                        Pair(cursor.getDouble(0), BusinessTime.parse(cursor.getString(1)))
                    } else null
                } ?: throw IllegalArgumentException("correction-target-not-found")
                val rawValue = targetValues.first
                require(recordedAt >= targetValues.second) {
                    "correction-recorded-before-target"
                }
    
                val latest = db.rawQuery(
                    "SELECT corrected_value, recorded_at FROM corrections WHERE target_type = ? AND target_id = ? AND field = ? ORDER BY recorded_at DESC, id DESC LIMIT 1",
                    arrayOf(targetType, targetId, field),
                ).use { cursor ->
                    if (cursor.moveToFirst()) Pair(cursor.getDouble(0), BusinessTime.parse(cursor.getString(1))) else null
                }
                val currentValue = latest?.first ?: rawValue
                require(currentValue == previousValue) { "correction-stale-value" }
                require(latest == null || recordedAt > latest.second) {
                    "Correction timestamp must be later than the previous correction."
                }
    
                if (targetType == "fuel" && field != "odometerKm") {
                    fun effectiveFuelValue(fuelField: String, fuelColumn: String): Double {
                        if (field == fuelField) return correctedValue
                        val raw = db.rawQuery(
                            "SELECT $fuelColumn FROM fuel_entries WHERE id = ? LIMIT 1",
                            arrayOf(targetId),
                        ).use { cursor ->
                            if (cursor.moveToFirst()) cursor.getDouble(0) else 0.0
                        }
                        return db.rawQuery(
                            "SELECT corrected_value FROM corrections WHERE target_type = 'fuel' AND target_id = ? AND field = ? ORDER BY recorded_at DESC, id DESC LIMIT 1",
                            arrayOf(targetId, fuelField),
                        ).use { cursor ->
                            if (cursor.moveToFirst()) cursor.getDouble(0) else raw
                        }
                    }
                    val effectivePrice = effectiveFuelValue("pricePerKg", "price_per_kg")
                    val effectiveAmount = effectiveFuelValue("totalAmount", "total_amount")
                    require(
                        effectivePrice.isFinite() && effectivePrice > 0 &&
                            effectiveAmount.isFinite() && effectiveAmount > 0 &&
                            (effectiveAmount / effectivePrice).isFinite()
                    ) { "Corrected fuel price and amount are invalid." }
                }
    
                if (targetType == "fuel" && field == "odometerKm") {
                    var previousOdometer = 0.0
                    db.rawQuery(
                        "SELECT f.id, f.odometer_km, (SELECT c.corrected_value FROM corrections c WHERE c.target_type = 'fuel' AND c.target_id = f.id AND c.field = 'odometerKm' ORDER BY c.recorded_at DESC, c.id DESC LIMIT 1) FROM fuel_entries f ORDER BY f.event_at ASC, f.recorded_at ASC, f.id ASC",
                        null,
                    ).use { cursor ->
                        while (cursor.moveToNext()) {
                            val fuelId = cursor.getString(0)
                            val rawOdometer = cursor.getDouble(1)
                            val existingCorrection = if (cursor.isNull(2)) null else cursor.getDouble(2)
                            val effectiveOdometer = if (fuelId == targetId) {
                                correctedValue
                            } else {
                                existingCorrection ?: rawOdometer
                            }
                            require(effectiveOdometer >= previousOdometer) {
                                "invalid-correction-value"
                            }
                            previousOdometer = effectiveOdometer
                        }
                    }
                }
    
                val values = ContentValues().apply {
                    put("id", id)
                    put("target_type", targetType)
                    put("target_id", targetId)
                    put("field", field)
                    put("previous_value", previousValue)
                    put("corrected_value", correctedValue)
                    put("reason", reason.trim())
                    put("recorded_at", recordedAtText)
                }
                check(db.insertOrThrow("corrections", null, values) != -1L) {
                    "Correction could not be saved."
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

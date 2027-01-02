package com.samtravels.driver

import android.content.ContentValues
import org.json.JSONArray
import org.json.JSONObject

/** Backup dataset serialization and replacement; transaction ownership stays here. */
internal class DriverStateBackupStore(private val database: DriverStateDatabase) {
    @Synchronized
    fun captureBackupDatasets(): JSONObject {
        val db = database.readableDatabase
        val result = JSONObject()
        fun addDataset(id: String, records: List<JSONObject>) {
            val values = JSONArray()
            records.forEach(values::put)
            result.put(
                id,
                JSONObject()
                    .put("schemaVersion", 1)
                    .put("records", values),
            )
        }

        db.beginTransactionNonExclusive()
        try {
            addDataset("shifts", database.getAllShifts())
            addDataset("trips", database.getAllTrips())
            addDataset("cancellations", database.getAllCancellations())
            addDataset("fuel-entries", database.getAllFuelEntries())
            addDataset("corrections", database.getAllCorrections())
            val operations = mutableListOf<JSONObject>()
            db.rawQuery(
                "SELECT operation_id, payload_sha256, committed_at FROM operations ORDER BY operation_id",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    operations.add(
                        JSONObject()
                            .put("operationId", cursor.getString(0))
                            .put("payloadSha256", cursor.getString(1))
                            .put("committedAt", cursor.getString(2)),
                    )
                }
            }
            addDataset("operations", operations)
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        return result
    }

    /**
     * Replaces all SQLite-backed backup datasets in one transaction. Draft files
     * are replaced under their shared lock before commit and have a compensating
     * rollback callback if the SQLite operation fails.
     */
    @Synchronized
    fun replaceBackupDatasets(
        datasets: JSONObject,
        replaceDrafts: () -> (() -> Unit),
    ) {
        val required = listOf(
            "shifts", "trips", "cancellations", "fuel-entries",
            "corrections", "operations", "recoverable-drafts", "pending-commands",
        )
        require(datasets.length() == required.size && required.all(datasets::has)) {
            "Backup dataset inventory is incomplete."
        }
        required.forEach { id ->
            val dataset = datasets.getJSONObject(id)
            require(dataset.getInt("schemaVersion") == 1) {
                "Unsupported backup schema version: $id"
            }
            require(dataset.getJSONArray("records").length() >= 0) {
                "Backup dataset records are invalid: $id"
            }
        }

        val db = database.writableDatabase
        var rollbackDrafts: (() -> Unit)? = null
        try {
            db.beginTransaction()
            listOf(
                "corrections", "operations", "fuel_entries",
                "cancellations", "trips", "shifts",
            ).forEach { db.delete(it, null, null) }

            val shifts = datasets.getJSONObject("shifts").getJSONArray("records")
            for (index in 0 until shifts.length()) {
                val record = shifts.getJSONObject(index)
                db.insertOrThrow("shifts", null, database.shiftValues(record))
            }
            val trips = datasets.getJSONObject("trips").getJSONArray("records")
            for (index in 0 until trips.length()) {
                db.insertOrThrow("trips", null, database.tripValues(trips.getJSONObject(index)))
            }
            val cancellations = datasets.getJSONObject("cancellations").getJSONArray("records")
            for (index in 0 until cancellations.length()) {
                val record = cancellations.getJSONObject(index)
                val values = ContentValues().apply {
                    put("id", record.getString("id"))
                    put("shift_id", record.getString("shiftId"))
                    put("pickup_leg_started_at", record.getString("pickupLegStartedAt"))
                    val arrived = record.optString("pickupArrivedAt").takeIf { it.isNotBlank() && it != "null" }
                    if (arrived == null) putNull("pickup_arrived_at") else put("pickup_arrived_at", arrived)
                    put("cancellation_type", record.getString("cancellationType"))
                    put("fee_amount", record.getDouble("feeAmount"))
                    put("event_at", record.getString("eventAt"))
                    put("recorded_at", record.getString("recordedAt"))
                    listOf(
                        "location" to "location_json",
                        "pickupLocation" to "pickup_location_json",
                        "pickupArrivalLocation" to "pickup_arrival_location_json",
                    ).forEach { (source, target) ->
                        val location = record.optJSONObject(source)
                        if (location == null) putNull(target) else put(target, location.toString())
                    }
                }
                db.insertOrThrow("cancellations", null, values)
            }
            val fuels = datasets.getJSONObject("fuel-entries").getJSONArray("records")
            for (index in 0 until fuels.length()) {
                val record = fuels.getJSONObject(index)
                val location = record.optJSONObject("location")
                val values = ContentValues().apply {
                    put("id", record.getString("id"))
                    val shiftId = record.optString("shiftId").takeIf { it.isNotBlank() && it != "null" }
                    if (shiftId == null) putNull("shift_id") else put("shift_id", shiftId)
                    put("fuel_type", record.getString("fuelType"))
                    put("quantity_kg", record.getDouble("quantityKg"))
                    put("price_per_kg", record.getDouble("pricePerKg"))
                    put("total_amount", record.getDouble("totalAmount"))
                    put("odometer_km", record.getDouble("odometerKm"))
                    put("partial_tank_fill", if (record.getBoolean("partialTankFill")) 1 else 0)
                    put("event_at", record.getString("eventAt"))
                    put("recorded_at", record.getString("recordedAt"))
                    if (location == null) {
                        putNull("location_latitude")
                        putNull("location_longitude")
                        putNull("location_accuracy_m")
                        putNull("location_captured_at")
                        putNull("location_snapshot_json")
                    } else {
                        put("location_latitude", location.getDouble("latitude"))
                        put("location_longitude", location.getDouble("longitude"))
                        if (location.isNull("accuracyMeters")) putNull("location_accuracy_m")
                        else put("location_accuracy_m", location.getDouble("accuracyMeters"))
                        put("location_captured_at", location.getString("capturedAt"))
                        put("location_snapshot_json", location.toString())
                    }
                }
                db.insertOrThrow("fuel_entries", null, values)
            }
            val corrections = datasets.getJSONObject("corrections").getJSONArray("records")
            for (index in 0 until corrections.length()) {
                val record = corrections.getJSONObject(index)
                val values = ContentValues().apply {
                    put("id", record.getString("id"))
                    put("target_type", record.getString("targetType"))
                    put("target_id", record.getString("targetId"))
                    put("field", record.getString("field"))
                    put("previous_value", record.getDouble("previousValue"))
                    put("corrected_value", record.getDouble("correctedValue"))
                    put("reason", record.getString("reason"))
                    put("recorded_at", record.getString("recordedAt"))
                }
                db.insertOrThrow("corrections", null, values)
            }
            val operations = datasets.getJSONObject("operations").getJSONArray("records")
            for (index in 0 until operations.length()) {
                val record = operations.getJSONObject(index)
                val values = ContentValues().apply {
                    put("operation_id", record.getString("operationId"))
                    put("payload_sha256", record.getString("payloadSha256"))
                    put("committed_at", record.getString("committedAt"))
                }
                db.insertOrThrow("operations", null, values)
            }

            rollbackDrafts = replaceDrafts()
            db.setTransactionSuccessful()
            db.endTransaction()
        } catch (error: Exception) {
            if (db.inTransaction()) {
                runCatching { db.endTransaction() }
            }
            runCatching { rollbackDrafts?.invoke() }
            throw error
        }
    }

}

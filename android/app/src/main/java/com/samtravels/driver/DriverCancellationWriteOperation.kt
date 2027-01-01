package com.samtravels.driver

import android.content.ContentValues
import org.json.JSONObject

/** Owns the cancellationtransition write transaction on the shared driver database. */
internal class DriverCancellationWriteOperation(private val database: DriverStateDatabase) {
        fun saveCancellationTransition(shift: JSONObject, cancellation: JSONObject, operationId: String): JSONObject {
            require(operationId.isNotBlank()) { "Operation ID cannot be empty." }
            val shiftId = shift.getString("id")
            val cancellationId = cancellation.getString("id")
            val eventAtText = cancellation.getString("eventAt")
            val recordedAtText = cancellation.getString("recordedAt")
            val pickupStartedAtText = cancellation.getString("pickupLegStartedAt")
            val eventAt = BusinessTime.parse(eventAtText)
            val recordedAt = BusinessTime.parse(recordedAtText)
            val pickupStartedAt = BusinessTime.parse(pickupStartedAtText)
            val feeAmount = cancellation.getDouble("feeAmount")
            val cancellationType = cancellation.getString("cancellationType")
            require(shift.getString("status") == "active" && shift.getString("driverState") == "idle" && shift.isNull("activeTripId")) {
                "Cancellation must return the driver to Idle."
            }
            require(cancellation.getString("shiftId") == shiftId && cancellationId.isNotBlank()) {
                "Cancellation and shift IDs do not match."
            }
            require(cancellationType in setOf("driver", "passenger")) { "Invalid cancellation type." }
            require(feeAmount.isFinite() && feeAmount >= 0) { "Invalid cancellation fee." }
            require(recordedAt >= eventAt) { "Cancellation timestamps are invalid." }
            require(BusinessTime.parse(shift.getString("stateEnteredAt")) == recordedAt && BusinessTime.parse(shift.getString("pickupLegStartedAt")) == recordedAt) {
                "Next pickup timer must start when cancellation is recorded."
            }
            val payload = JSONObject().put("shift", shift).put("cancellation", cancellation).toString()
            val legacyDigest = DriverOperationReceipts.sha256(payload)
            val digest = DriverOperationReceipts.sha256(DriverOperationReceipts.canonicalJson(JSONObject(payload)))
            val db = database.writableDatabase
            db.beginTransaction()
            try {
                DriverOperationReceipts.priorReceipt(db, operationId, digest, legacyDigest)?.let { db.setTransactionSuccessful(); return it }
                val current = db.rawQuery(
                    "SELECT status, driver_state, active_trip_id, state_entered_at, pickup_leg_started_at FROM shifts WHERE id = ? LIMIT 1",
                    arrayOf(shiftId),
                ).use { c ->
                    if (c.moveToFirst()) listOf(c.getString(0), c.getString(1), c.getString(2), c.getString(3), c.getString(4)) else null
                } ?: throw IllegalArgumentException("The active shift could not be found.")
                require(
                    current[0] == "active" &&
                        current[1] in setOf("going-to-pickup", "at-pickup") &&
                        current[2] == null,
                ) { "Cancellation is not valid from the current driver state." }
                require(pickupStartedAt == BusinessTime.parse(current[4] ?: "")) {
                    "Cancellation does not belong to the current pickup leg."
                }
                val pickupArrivedAt = cancellation.optString("pickupArrivedAt")
                    .takeIf { it.isNotBlank() && it != "null" }
                    ?.let { BusinessTime.parse(it) }
                if (current[1] == "at-pickup") {
                    require(
                        pickupArrivedAt != null &&
                            pickupArrivedAt == BusinessTime.parse(current[3] ?: "") &&
                            eventAt >= pickupArrivedAt,
                    ) { "Cancellation does not match the recorded pickup arrival." }
                } else {
                    require(pickupArrivedAt == null && eventAt >= pickupStartedAt) {
                        "Cancellation time precedes the pickup leg."
                    }
                }
                require(!db.rawQuery("SELECT id FROM cancellations WHERE id = ? LIMIT 1", arrayOf(cancellationId)).use { it.moveToFirst() }) {
                    "Cancellation ID already exists."
                }
                check(db.update("shifts", database.shiftValues(shift), "id = ?", arrayOf(shiftId)) == 1) {
                    "The active shift could not be updated."
                }
                val values = ContentValues().apply {
                    put("id", cancellationId); put("shift_id", shiftId)
                    put("pickup_leg_started_at", pickupStartedAtText)
                    val pickupArrivedAt = cancellation.optString("pickupArrivedAt").takeIf { it.isNotBlank() && it != "null" }
                    if (pickupArrivedAt == null) putNull("pickup_arrived_at") else put("pickup_arrived_at", pickupArrivedAt)
                    put("cancellation_type", cancellationType); put("fee_amount", feeAmount)
                    put("event_at", eventAtText); put("recorded_at", recordedAtText)
                    val location = cancellation.optJSONObject("location")
                    if (location == null) putNull("location_json") else put("location_json", location.toString())
                    val pickupLocation = cancellation.optJSONObject("pickupLocation")
                    if (pickupLocation == null) putNull("pickup_location_json")
                    else put("pickup_location_json", pickupLocation.toString())
                    val pickupArrivalLocation = cancellation.optJSONObject("pickupArrivalLocation")
                    if (pickupArrivalLocation == null) putNull("pickup_arrival_location_json")
                    else put("pickup_arrival_location_json", pickupArrivalLocation.toString())
                }
                check(db.insertOrThrow("cancellations", null, values) != -1L) { "Cancellation could not be saved." }
                val committedAt = BusinessTime.now()
                DriverOperationReceipts.insert(db, operationId, digest, committedAt)
                db.setTransactionSuccessful()
                return DriverOperationReceipts.receipt(operationId, committedAt, "committed")
            } finally { db.endTransaction() }
        }
}

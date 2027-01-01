package com.samtravels.driver

import org.json.JSONObject

/** Owns the shift write transaction on the shared driver database. */
internal class DriverShiftWriteOperation(private val database: DriverStateDatabase) {
    fun saveShift(shift: JSONObject, operationId: String): JSONObject {
        require(operationId.isNotBlank()) { "Operation ID cannot be empty." }
        val id = shift.getString("id")
        val startedAt = shift.getString("startedAt")
        val startOdometer = shift.getDouble("startOdometerKm")
        val status = shift.getString("status")
        val driverState = shift.optString("driverState", "going-to-pickup")
        val stateEnteredAt = shift.optString("stateEnteredAt", startedAt)
        val pickupLegStartedAt = shift.optString("pickupLegStartedAt", stateEnteredAt)
        val activeTripId = shift.optString("activeTripId").takeIf { it.isNotBlank() && it != "null" }
        require(id.isNotBlank()) { "Shift ID cannot be empty." }
        require(startOdometer.isFinite() && startOdometer >= 0) { "Invalid start odometer." }
        require(status == "active" || status == "completed") { "Invalid shift status." }
        require(driverState in DriverStateDatabase.DRIVER_STATES) { "Invalid driver state." }
        BusinessTime.parse(startedAt)
        BusinessTime.parse(stateEnteredAt)
        BusinessTime.parse(pickupLegStartedAt)
        require(BusinessTime.parse(stateEnteredAt) >= BusinessTime.parse(startedAt)) {
            "Driver state cannot begin before the shift."
        }
        require(
            (driverState in setOf("idle", "going-to-pickup", "at-pickup") && activeTripId == null) ||
                (driverState in setOf("passenger-onboard", "fare-pending") && activeTripId != null),
        ) { "Driver state and active trip reference do not match." }

        val endedAt = shift.optString("endedAt").takeIf { it.isNotBlank() && it != "null" }
        val endOdometer = if (shift.isNull("endOdometerKm")) null else shift.optDouble("endOdometerKm")
        if (status == "completed") {
            require(endedAt != null && endOdometer != null && endOdometer.isFinite()) {
                "Completed shifts require an end time and end odometer."
            }
            require(driverState == "idle" && activeTripId == null) {
                "A shift can only end while Idle."
            }
            require(BusinessTime.parse(endedAt) >= BusinessTime.parse(startedAt)) { "Shift end precedes start." }
            require(BusinessTime.parse(endedAt) >= BusinessTime.parse(stateEnteredAt)) { "Shift end precedes the latest driver-state transition." }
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
            .put("driverState", driverState)
            .put("stateEnteredAt", stateEnteredAt)
            .put("pickupLegStartedAt", pickupLegStartedAt)
            .put("pickupLocation", shift.optJSONObject("pickupLocation") ?: JSONObject.NULL)
            .put("pickupArrivalLocation", shift.optJSONObject("pickupArrivalLocation") ?: JSONObject.NULL)
            .put("startLocation", shift.optJSONObject("startLocation") ?: JSONObject.NULL)
            .put("endLocation", shift.optJSONObject("endLocation") ?: JSONObject.NULL)
            .put("activeTripId", activeTripId ?: JSONObject.NULL)
            .toString()
        val legacyDigest = DriverOperationReceipts.sha256(canonical)
        val digest = DriverOperationReceipts.sha256(DriverOperationReceipts.canonicalJson(JSONObject(canonical)))
        val db = database.writableDatabase
        db.beginTransaction()
        try {
            DriverOperationReceipts.priorReceipt(db, operationId, digest, legacyDigest)?.let {
                db.setTransactionSuccessful()
                return it
            }

            val existingStatus = db.rawQuery(
                "SELECT status FROM shifts WHERE id = ? LIMIT 1",
                arrayOf(id),
            ).use { cursor ->
                if (cursor.moveToFirst()) cursor.getString(0) else null
            }
            if (status == "active" && existingStatus != null) {
                val current = db.rawQuery(
                    "SELECT status, started_at, start_odometer_km, driver_state, state_entered_at, pickup_leg_started_at, active_trip_id FROM shifts WHERE id = ? LIMIT 1",
                    arrayOf(id),
                ).use { cursor ->
                    if (!cursor.moveToFirst()) null else listOf(
                        cursor.getString(0), cursor.getString(1), cursor.getDouble(2).toString(),
                        cursor.getString(3), cursor.getString(4), cursor.getString(5),
                        cursor.getString(6),
                    )
                } ?: throw IllegalArgumentException("The active shift could not be found.")
                val startsPickupLeg =
                    driverState == "going-to-pickup" &&
                        current[3] == "idle" &&
                        current[6] == null &&
                        BusinessTime.parse(pickupLegStartedAt) == BusinessTime.parse(stateEnteredAt)
                val recordsLegacyArrival =
                    driverState == "at-pickup" &&
                        current[3] == "going-to-pickup" &&
                        current[6] == null &&
                        current[5]?.let(BusinessTime::parse) == BusinessTime.parse(pickupLegStartedAt)
                require(
                    current[0] == "active" &&
                        current[1]?.let(BusinessTime::parse) == BusinessTime.parse(startedAt) &&
                        current[2] == startOdometer.toString() &&
                        (startsPickupLeg || recordsLegacyArrival) &&
                        BusinessTime.parse(stateEnteredAt) >= BusinessTime.parse(current[4] ?: "")
                ) { "Driver state transition is invalid." }
            } else if (status == "active") {
                require(existingStatus == null) { "A shift with this ID already exists." }
                val previousEndedAt = db.rawQuery(
                    "SELECT ended_at FROM shifts WHERE status = 'completed'",
                    null,
                ).use { cursor ->
                    buildList {
                        while (cursor.moveToNext()) add(cursor.getString(0))
                    }.maxByOrNull { BusinessTime.parse(it) }
                }
                require(previousEndedAt == null || BusinessTime.parse(startedAt) >= BusinessTime.parse(previousEndedAt)) {
                    "A shift cannot start before the previous shift ends."
                }
            } else {
                require(existingStatus == "active") { "Only the active shift can be completed." }
                val completedEndedAt = requireNotNull(endedAt) {
                    "A completed shift requires an end timestamp."
                }
                val current = db.rawQuery(
                    "SELECT started_at, start_odometer_km, driver_state, active_trip_id, state_entered_at FROM shifts WHERE id = ? LIMIT 1",
                    arrayOf(id),
                ).use { cursor ->
                    if (!cursor.moveToFirst()) null else listOf(
                        cursor.getString(0), cursor.getDouble(1).toString(),
                        cursor.getString(2), cursor.getString(3), cursor.getString(4),
                    )
                } ?: throw IllegalArgumentException("The active shift could not be found.")
                val currentStateEnteredAt = requireNotNull(current[4]) {
                    "The active shift has no state transition timestamp."
                }
                require(
                    current[0] == startedAt &&
                        current[1] == startOdometer.toString() &&
                        current[2] == "idle" &&
                        current[3] == null &&
                        BusinessTime.parse(completedEndedAt) >= BusinessTime.parse(currentStateEnteredAt),
                ) { "Only the active shift in Idle can be completed." }
            }

            val values = database.shiftValues(shift)
            val updated = db.update("shifts", values, "id = ?", arrayOf(id))
            if (updated == 0) {
                check(db.insertOrThrow("shifts", null, values) != -1L) { "Shift could not be saved." }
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

package com.samtravels.driver

import org.json.JSONObject

/** Owns the triptransition write transaction on the shared driver database. */
internal class DriverTripWriteOperation(private val database: DriverStateDatabase) {
        fun saveTripTransition(shift: JSONObject, trip: JSONObject, operationId: String): JSONObject {
            require(operationId.isNotBlank()) { "Operation ID cannot be empty." }
            val shiftId = shift.getString("id")
            val tripId = trip.getString("id")
            val tripShiftId = trip.getString("shiftId")
            val tripStatus = trip.getString("status")
            val driverState = shift.getString("driverState")
            val activeTripId = shift.optString("activeTripId").takeIf { it.isNotBlank() && it != "null" }
            val stateEnteredAt = BusinessTime.parse(shift.getString("stateEnteredAt"))
            val pickupLegStartedAt = BusinessTime.parse(trip.getString("pickupLegStartedAt"))
            val shiftPickupLegStartedAt = BusinessTime.parse(shift.optString("pickupLegStartedAt", shift.getString("stateEnteredAt")))
            val pickupArrivedAt = trip.optString("pickupArrivedAt").takeIf { it.isNotBlank() && it != "null" }?.let { BusinessTime.parse(it) }
            val passengerStartedAt = BusinessTime.parse(trip.getString("passengerStartedAt"))
            val endedAt = trip.optString("endedAt").takeIf { it.isNotBlank() && it != "null" }
            require(shift.getString("status") == "active") { "Trip transitions require an active shift." }
            require(shiftId == tripShiftId) { "Trip and shift IDs do not match." }
            require(tripStatus in setOf("in-progress", "awaiting-fare", "completed")) {
                "Unsupported trip transition."
            }
            require(
                if (tripStatus == "completed") activeTripId == null
                else activeTripId == tripId,
            ) {
                if (tripStatus == "completed") {
                    "A completed fare must clear the active trip reference."
                } else {
                    "Shift does not reference this trip."
                }
            }
            require(pickupLegStartedAt <= passengerStartedAt) {
                "Passenger boarding cannot precede the pickup leg."
            }
            if (tripStatus == "in-progress") {
                require(
                    pickupArrivedAt == null ||
                        (pickupArrivedAt >= pickupLegStartedAt && pickupArrivedAt <= passengerStartedAt),
                ) { "Pickup arrival time is invalid." }
                require(pickupLegStartedAt == shiftPickupLegStartedAt) { "Trip pickup leg does not match the active shift." }
                require(driverState == "passenger-onboard" && endedAt == null) {
                    "Trip start state is invalid."
                }
                require(stateEnteredAt == passengerStartedAt) {
                    "Passenger state timestamp does not match the trip start."
                }
            } else {
                require(endedAt != null) { "Trip end time is required." }
                val tripEndedAt = BusinessTime.parse(endedAt)
                require(tripEndedAt >= passengerStartedAt) { "Trip end precedes passenger boarding." }
                if (tripStatus == "awaiting-fare") {
                    require(driverState == "fare-pending" && activeTripId == tripId) {
                        "Trip end state is invalid."
                    }
                    require(stateEnteredAt == tripEndedAt) {
                        "Fare-pending state timestamp does not match the trip end."
                    }
                } else {
                    val fareSubmittedAt = BusinessTime.parse(trip.getString("fareSubmittedAt"))
                    require(driverState == "idle" && activeTripId == null) {
                        "Fare submission must return the driver to Idle."
                    }
                    require(fareSubmittedAt >= tripEndedAt && stateEnteredAt == fareSubmittedAt) {
                        "Pickup timer must start when fare is committed."
                    }
                }
            }
    
            val canonical = JSONObject()
                .put("shift", shift)
                .put("trip", trip)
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
    
                val currentState = db.rawQuery(
                    "SELECT status, driver_state, active_trip_id, pickup_leg_started_at FROM shifts WHERE id = ? LIMIT 1",
                    arrayOf(shiftId),
                ).use { cursor ->
                    if (cursor.moveToFirst()) {
                        listOf(cursor.getString(0), cursor.getString(1), cursor.getString(2), cursor.getString(3))
                    } else {
                        null
                    }
                }
                val existingState = currentState
                    ?: throw IllegalArgumentException("The active shift could not be found.")
                require(existingState[0] == "active") { "The active shift could not be found." }
    
                val existingTripStatus = db.rawQuery(
                    "SELECT status FROM trips WHERE id = ? LIMIT 1",
                    arrayOf(tripId),
                ).use { cursor ->
                    if (cursor.moveToFirst()) cursor.getString(0) else null
                }
                if (tripStatus == "in-progress") {
                    val currentPickupInstant = existingState[3]?.let(BusinessTime::parse)
                    require(
                        existingState[1] in setOf("going-to-pickup", "at-pickup") &&
                            existingState[2] == null &&
                            currentPickupInstant == shiftPickupLegStartedAt &&
                            existingTripStatus == null,
                    ) {
                        "A trip cannot start from the current state " +
                            "(state=${existingState[1]}, activeTrip=${existingState[2]}, " +
                            "pickupMatches=${currentPickupInstant == shiftPickupLegStartedAt}, " +
                            "tripStatus=$existingTripStatus)."
                    }
                } else if (tripStatus == "awaiting-fare") {
                    require(
                        existingState[1] == "passenger-onboard" &&
                            existingState[2] == tripId &&
                            existingTripStatus == "in-progress",
                    ) { "A trip cannot end from the current state." }
                } else {
                    val fareAmount = if (trip.isNull("fareAmount")) null else trip.optDouble("fareAmount")
                    val tollAmount = if (trip.isNull("tollAmount")) null else trip.optDouble("tollAmount")
                    val parkingAmount = if (trip.isNull("parkingAmount")) null else trip.optDouble("parkingAmount")
                    val fareSubmittedAt = trip.optString("fareSubmittedAt")
                    require(
                        existingState[1] == "fare-pending" &&
                            existingState[2] == tripId &&
                            existingTripStatus == "awaiting-fare" &&
                            driverState == "idle" &&
                            activeTripId == null,
                    ) { "A fare cannot be submitted from the current state." }
                    require(fareAmount != null && fareAmount.isFinite() && fareAmount >= 0) {
                        "A valid fare amount is required."
                    }
                    require(tollAmount != null && tollAmount.isFinite() && tollAmount >= 0) {
                        "A valid toll amount is required."
                    }
                    require(parkingAmount != null && parkingAmount.isFinite() && parkingAmount >= 0) {
                        "A valid parking amount is required."
                    }
                    val submitted = BusinessTime.parse(fareSubmittedAt)
                    require(submitted >= BusinessTime.parse(endedAt ?: throw IllegalArgumentException("Trip end time is missing."))) {
                        "Fare submission cannot precede trip completion."
                    }
                    require(stateEnteredAt == submitted) { "Pickup timer must start when fare is committed." }
                }
    
                val updatedShift = db.update("shifts", database.shiftValues(shift), "id = ?", arrayOf(shiftId))
                check(updatedShift == 1) { "The active shift could not be updated." }
    
                val tripValues = database.tripValues(trip)
                if (existingTripStatus == null) {
                    check(db.insertOrThrow("trips", null, tripValues) != -1L) { "Trip could not be saved." }
                } else {
                    val updatedTrip = db.update("trips", tripValues, "id = ?", arrayOf(tripId))
                    check(updatedTrip == 1) { "Trip could not be updated." }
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

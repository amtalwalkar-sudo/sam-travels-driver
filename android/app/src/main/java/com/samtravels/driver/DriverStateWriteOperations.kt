package com.samtravels.driver

import android.content.ContentValues
import java.time.Instant
import org.json.JSONObject

/** Validates and commits domain state transitions using the database's shared SQLite connection. */
internal class DriverStateWriteOperations(private val database: DriverStateDatabase) {
    @Synchronized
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

    @Synchronized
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

    @Synchronized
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

    @Synchronized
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
            } else {
                require(existingStatus == "active") { "Only the active shift can be completed." }
                val current = db.rawQuery(
                    "SELECT started_at, start_odometer_km, driver_state, active_trip_id FROM shifts WHERE id = ? LIMIT 1",
                    arrayOf(id),
                ).use { cursor ->
                    if (!cursor.moveToFirst()) null else listOf(
                        cursor.getString(0), cursor.getDouble(1).toString(),
                        cursor.getString(2), cursor.getString(3),
                    )
                } ?: throw IllegalArgumentException("The active shift could not be found.")
                require(
                    current[0] == startedAt &&
                        current[1] == startOdometer.toString() &&
                        current[2] == "idle" &&
                        current[3] == null,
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

    @Synchronized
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

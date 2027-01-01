package com.samtravels.driver

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject

/**
 * The single Android source of truth for driver workflow state.
 * Owns the SQLiteOpenHelper lifecycle and composes focused persistence stores.
 * All stores share this helper's SQLiteDatabase connection and transaction boundary.
 */
internal class DriverStateDatabase(context: Context) :
    SQLiteOpenHelper(context, DATABASE_NAME, null, DATABASE_VERSION) {

    private val backupStore by lazy { DriverStateBackupStore(this) }
    private val locationStore by lazy { DriverStateLocationStore(this) }
    private val writeOperations by lazy { DriverStateWriteOperations(this) }

    override fun onCreate(db: SQLiteDatabase) = DriverStateSchema.onCreate(db)
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) =
        DriverStateSchema.onUpgrade(db, oldVersion, newVersion)

    @Synchronized fun captureBackupDatasets(): JSONObject = backupStore.captureBackupDatasets()
    @Synchronized fun replaceBackupDatasets(datasets: JSONObject, replaceDrafts: () -> (() -> Unit)) =
        backupStore.replaceBackupDatasets(datasets, replaceDrafts)
    @Synchronized fun getPendingLocationSnapshots(limit: Int, excludedSnapshotIds: Set<String> = emptySet()): List<JSONObject> =
        locationStore.getPendingLocationSnapshots(limit, excludedSnapshotIds)
    @Synchronized fun updateLocationSnapshotAddress(snapshotId: String, address: JSONObject): Boolean =
        locationStore.updateLocationSnapshotAddress(snapshotId, address)
    @Synchronized fun updateLocationSnapshotStatus(snapshotId: String, status: String): Boolean =
        locationStore.updateLocationSnapshotStatus(snapshotId, status)
    @Synchronized fun saveCorrection(correction: JSONObject, operationId: String): JSONObject =
        writeOperations.saveCorrection(correction, operationId)
    @Synchronized fun saveFuelEntry(entry: JSONObject, operationId: String): JSONObject =
        writeOperations.saveFuelEntry(entry, operationId)
    @Synchronized fun saveCancellationTransition(shift: JSONObject, cancellation: JSONObject, operationId: String): JSONObject =
        writeOperations.saveCancellationTransition(shift, cancellation, operationId)
    @Synchronized fun saveShift(shift: JSONObject, operationId: String): JSONObject =
        writeOperations.saveShift(shift, operationId)
    @Synchronized fun saveTripTransition(shift: JSONObject, trip: JSONObject, operationId: String): JSONObject =
        writeOperations.saveTripTransition(shift, trip, operationId)

    fun getHealthSummary(): String {
        val db = readableDatabase
        fun pragma(sql: String): String = db.rawQuery(sql, null).use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else "no-result"
        }
        return "integrity=${pragma("PRAGMA quick_check(1)")}; " +
            "journal_mode=${pragma("PRAGMA journal_mode")}; " +
            "synchronous=${pragma("PRAGMA synchronous")}; " +
            "schema_version=$DATABASE_VERSION"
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

    fun getTripById(id: String): JSONObject? = readableDatabase.rawQuery(
        "SELECT * FROM trips WHERE id = ? LIMIT 1",
        arrayOf(id),
    ).use { cursor ->
        if (cursor.moveToFirst()) cursor.toTripJson() else null
    }

    fun getCancellationById(id: String): JSONObject? = readableDatabase.rawQuery(
        "SELECT * FROM cancellations WHERE id = ? LIMIT 1", arrayOf(id),
    ).use { cursor -> if (cursor.moveToFirst()) cursor.toCancellationJson() else null }

    fun getAllShifts(): List<JSONObject> = readableDatabase.rawQuery(
        "SELECT * FROM shifts ORDER BY started_at DESC",
        null,
    ).use { cursor ->
        mutableListOf<JSONObject>().apply {
            while (cursor.moveToNext()) add(cursor.toShiftJson())
        }
    }

    fun getAllTrips(): List<JSONObject> = readableDatabase.rawQuery(
        "SELECT * FROM trips ORDER BY passenger_started_at DESC",
        null,
    ).use { cursor ->
        mutableListOf<JSONObject>().apply {
            while (cursor.moveToNext()) add(cursor.toTripJson())
        }
    }

    fun getAllCancellations(): List<JSONObject> = readableDatabase.rawQuery(
        "SELECT * FROM cancellations ORDER BY event_at DESC, recorded_at DESC",
        null,
    ).use { cursor ->
        mutableListOf<JSONObject>().apply {
            while (cursor.moveToNext()) add(cursor.toCancellationJson())
        }
    }

    fun getAllFuelEntries(): List<JSONObject> = readableDatabase.rawQuery(
        "SELECT * FROM fuel_entries",
        null,
    ).use { cursor ->
        mutableListOf<JSONObject>().apply {
            while (cursor.moveToNext()) add(cursor.toFuelJson())
        }
    }.sortedWith(
        compareByDescending<JSONObject> { BusinessTime.parse(it.getString("eventAt")) }
            .thenByDescending { BusinessTime.parse(it.getString("recordedAt")) },
    )


    fun getAllCorrections(): List<JSONObject> = readableDatabase.rawQuery(
        "SELECT * FROM corrections ORDER BY recorded_at ASC, id ASC",
        null,
    ).use { cursor ->
        mutableListOf<JSONObject>().apply {
            while (cursor.moveToNext()) {
                add(
                    JSONObject()
                        .put("id", cursor.getString(cursor.getColumnIndexOrThrow("id")))
                        .put("targetType", cursor.getString(cursor.getColumnIndexOrThrow("target_type")))
                        .put("targetId", cursor.getString(cursor.getColumnIndexOrThrow("target_id")))
                        .put("field", cursor.getString(cursor.getColumnIndexOrThrow("field")))
                        .put("previousValue", cursor.getDouble(cursor.getColumnIndexOrThrow("previous_value")))
                        .put("correctedValue", cursor.getDouble(cursor.getColumnIndexOrThrow("corrected_value")))
                        .put("reason", cursor.getString(cursor.getColumnIndexOrThrow("reason")))
                        .put("recordedAt", cursor.getString(cursor.getColumnIndexOrThrow("recorded_at")))
                )
            }
        }
    }

    fun getLatestFuelEntry(): JSONObject? = getAllFuelEntries().firstOrNull()


    internal fun shiftValues(shift: JSONObject): ContentValues {
        val values = ContentValues().apply {
            put("id", shift.getString("id"))
            put("started_at", shift.getString("startedAt"))
            put("start_odometer_km", shift.getDouble("startOdometerKm"))
            val endedAt = shift.optString("endedAt").takeIf { it.isNotBlank() && it != "null" }
            val endOdometer = if (shift.isNull("endOdometerKm")) null else shift.optDouble("endOdometerKm")
            if (endedAt == null) putNull("ended_at") else put("ended_at", endedAt)
            if (endOdometer == null) putNull("end_odometer_km") else put("end_odometer_km", endOdometer)
            put("status", shift.getString("status"))
            put("driver_state", shift.getString("driverState"))
            put("state_entered_at", shift.getString("stateEnteredAt"))
            put("pickup_leg_started_at", shift.optString("pickupLegStartedAt", shift.getString("stateEnteredAt")))
            val pickupLocation = shift.optJSONObject("pickupLocation")
            if (pickupLocation == null) putNull("pickup_location_json")
            else put("pickup_location_json", pickupLocation.toString())
            val pickupArrivalLocation = shift.optJSONObject("pickupArrivalLocation")
            if (pickupArrivalLocation == null) putNull("pickup_arrival_location_json")
            else put("pickup_arrival_location_json", pickupArrivalLocation.toString())
            val startLocation = shift.optJSONObject("startLocation")
            if (startLocation == null) putNull("start_location_json")
            else put("start_location_json", startLocation.toString())
            val endLocation = shift.optJSONObject("endLocation")
            if (endLocation == null) putNull("end_location_json")
            else put("end_location_json", endLocation.toString())
            val activeTripId = shift.optString("activeTripId").takeIf { it.isNotBlank() && it != "null" }
            if (activeTripId == null) putNull("active_trip_id") else put("active_trip_id", activeTripId)
        }
        return values
    }

    internal fun tripValues(trip: JSONObject): ContentValues = ContentValues().apply {
        put("id", trip.getString("id"))
        put("shift_id", trip.getString("shiftId"))
        put("pickup_leg_started_at", trip.getString("pickupLegStartedAt"))
        val pickupArrivedAt = trip.optString("pickupArrivedAt").takeIf { it.isNotBlank() && it != "null" }
        if (pickupArrivedAt == null) putNull("pickup_arrived_at") else put("pickup_arrived_at", pickupArrivedAt)
        val locationSnapshots = trip.optJSONObject("locationSnapshots")
        if (locationSnapshots == null) putNull("location_snapshots_json")
        else put("location_snapshots_json", locationSnapshots.toString())
        put("passenger_started_at", trip.getString("passengerStartedAt"))
        val endedAt = trip.optString("endedAt").takeIf { it.isNotBlank() && it != "null" }
        if (endedAt == null) putNull("ended_at") else put("ended_at", endedAt)
        put("status", trip.getString("status"))
        val fareAmount = if (trip.isNull("fareAmount")) null else trip.optDouble("fareAmount")
        val tollAmount = if (trip.isNull("tollAmount")) null else trip.optDouble("tollAmount")
        val parkingAmount = if (trip.isNull("parkingAmount")) null else trip.optDouble("parkingAmount")
        val fareSubmittedAt = trip.optString("fareSubmittedAt").takeIf { it.isNotBlank() && it != "null" }
        if (fareAmount == null) putNull("fare_amount") else put("fare_amount", fareAmount)
        if (tollAmount == null) putNull("toll_amount") else put("toll_amount", tollAmount)
        if (parkingAmount == null) putNull("parking_amount") else put("parking_amount", parkingAmount)
        if (fareSubmittedAt == null) putNull("fare_submitted_at") else put("fare_submitted_at", fareSubmittedAt)
    }

    private fun android.database.Cursor.toFuelJson(): JSONObject = JSONObject()
        .put("id", getString(getColumnIndexOrThrow("id")))
        .put("shiftId", getString(getColumnIndexOrThrow("shift_id")) ?: JSONObject.NULL)
        .put("fuelType", getString(getColumnIndexOrThrow("fuel_type")))
        .put("quantityKg", getDouble(getColumnIndexOrThrow("quantity_kg")))
        .put("pricePerKg", getDouble(getColumnIndexOrThrow("price_per_kg")))
        .put("totalAmount", getDouble(getColumnIndexOrThrow("total_amount")))
        .put("odometerKm", getDouble(getColumnIndexOrThrow("odometer_km")))
        .put("partialTankFill", getInt(getColumnIndexOrThrow("partial_tank_fill")) == 1)
        .put("eventAt", getString(getColumnIndexOrThrow("event_at")))
        .put("recordedAt", getString(getColumnIndexOrThrow("recorded_at")))
        .put("location", getString(getColumnIndexOrThrow("location_snapshot_json"))?.let { JSONObject(it) } ?: if (isNull(getColumnIndexOrThrow("location_latitude")) || isNull(getColumnIndexOrThrow("location_longitude")) || isNull(getColumnIndexOrThrow("location_captured_at"))) JSONObject.NULL else JSONObject()
            .put("latitude", getDouble(getColumnIndexOrThrow("location_latitude")))
            .put("longitude", getDouble(getColumnIndexOrThrow("location_longitude")))
            .put("accuracyMeters", if (isNull(getColumnIndexOrThrow("location_accuracy_m"))) JSONObject.NULL else getDouble(getColumnIndexOrThrow("location_accuracy_m")))
            .put("capturedAt", getString(getColumnIndexOrThrow("location_captured_at"))))

    private fun android.database.Cursor.toCancellationJson(): JSONObject = JSONObject()
        .put("id", getString(getColumnIndexOrThrow("id")))
        .put("shiftId", getString(getColumnIndexOrThrow("shift_id")))
        .put("pickupLegStartedAt", getString(getColumnIndexOrThrow("pickup_leg_started_at")))
        .put("pickupArrivedAt", getString(getColumnIndexOrThrow("pickup_arrived_at")) ?: JSONObject.NULL)
        .put("cancellationType", getString(getColumnIndexOrThrow("cancellation_type")))
        .put("feeAmount", getDouble(getColumnIndexOrThrow("fee_amount")))
        .put("eventAt", getString(getColumnIndexOrThrow("event_at")))
        .put("recordedAt", getString(getColumnIndexOrThrow("recorded_at")))
        .put("location", getString(getColumnIndexOrThrow("location_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)
        .put("pickupLocation", getString(getColumnIndexOrThrow("pickup_location_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)
        .put("pickupArrivalLocation", getString(getColumnIndexOrThrow("pickup_arrival_location_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)

    private fun android.database.Cursor.toShiftJson(): JSONObject = JSONObject()
        .put("id", getString(getColumnIndexOrThrow("id")))
        .put("startedAt", getString(getColumnIndexOrThrow("started_at")))
        .put("startOdometerKm", getDouble(getColumnIndexOrThrow("start_odometer_km")))
        .put("endedAt", getString(getColumnIndexOrThrow("ended_at")) ?: JSONObject.NULL)
        .put("endOdometerKm", if (isNull(getColumnIndexOrThrow("end_odometer_km"))) JSONObject.NULL else getDouble(getColumnIndexOrThrow("end_odometer_km")))
        .put("status", getString(getColumnIndexOrThrow("status")))
        .put("driverState", getString(getColumnIndexOrThrow("driver_state")))
        .put("stateEnteredAt", getString(getColumnIndexOrThrow("state_entered_at")))
        .put("pickupLegStartedAt", getString(getColumnIndexOrThrow("pickup_leg_started_at")))
        .put("pickupLocation", getString(getColumnIndexOrThrow("pickup_location_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)
        .put("pickupArrivalLocation", getString(getColumnIndexOrThrow("pickup_arrival_location_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)
        .put("startLocation", getString(getColumnIndexOrThrow("start_location_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)
        .put("endLocation", getString(getColumnIndexOrThrow("end_location_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)
        .put("activeTripId", getString(getColumnIndexOrThrow("active_trip_id")) ?: JSONObject.NULL)

    private fun android.database.Cursor.toTripJson(): JSONObject = JSONObject()
        .put("id", getString(getColumnIndexOrThrow("id")))
        .put("shiftId", getString(getColumnIndexOrThrow("shift_id")))
        .put("pickupLegStartedAt", getString(getColumnIndexOrThrow("pickup_leg_started_at")))
        .put("pickupArrivedAt", getString(getColumnIndexOrThrow("pickup_arrived_at")) ?: JSONObject.NULL)
        .put("passengerStartedAt", getString(getColumnIndexOrThrow("passenger_started_at")))
        .put("endedAt", getString(getColumnIndexOrThrow("ended_at")) ?: JSONObject.NULL)
        .put("status", getString(getColumnIndexOrThrow("status")))
        .put("fareAmount", if (isNull(getColumnIndexOrThrow("fare_amount"))) JSONObject.NULL else getDouble(getColumnIndexOrThrow("fare_amount")))
        .put("tollAmount", if (isNull(getColumnIndexOrThrow("toll_amount"))) JSONObject.NULL else getDouble(getColumnIndexOrThrow("toll_amount")))
        .put("parkingAmount", if (isNull(getColumnIndexOrThrow("parking_amount"))) JSONObject.NULL else getDouble(getColumnIndexOrThrow("parking_amount")))
        .put("fareSubmittedAt", getString(getColumnIndexOrThrow("fare_submitted_at")) ?: JSONObject.NULL)
        .put("locationSnapshots", getString(getColumnIndexOrThrow("location_snapshots_json"))?.let { JSONObject(it) } ?: JSONObject.NULL)


    companion object {
        private const val DATABASE_NAME = "sam-travels-driver.db"
        internal const val DATABASE_VERSION = 15
        internal val DRIVER_STATES = setOf("idle", "going-to-pickup", "at-pickup", "passenger-onboard", "fare-pending")
    }
}

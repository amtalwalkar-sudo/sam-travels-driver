package com.samtravels.driver

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.time.Instant
import org.json.JSONArray
import org.json.JSONObject

/**
 * The single Android source of truth for driver workflow state.
 * The PWA bridge and native overlay read the same database coordinator.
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
                status TEXT NOT NULL CHECK(status IN ('active', 'completed')),
                driver_state TEXT NOT NULL CHECK(driver_state IN ('idle', 'going-to-pickup', 'at-pickup', 'passenger-onboard', 'fare-pending')),
                state_entered_at TEXT NOT NULL,
                pickup_leg_started_at TEXT NOT NULL,
                pickup_location_json TEXT,
                pickup_arrival_location_json TEXT,
                start_location_json TEXT,
                end_location_json TEXT,
                active_trip_id TEXT
            )""".trimIndent()
        )
        db.execSQL("CREATE UNIQUE INDEX one_active_shift ON shifts(status) WHERE status = 'active'")
        createTripsTable(db)
        createCancellationsTable(db)
        createFuelEntriesTable(db)
        createCorrectionsTable(db)
        createOperationsTable(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) {
            db.execSQL("ALTER TABLE shifts ADD COLUMN driver_state TEXT NOT NULL DEFAULT 'going-to-pickup'")
            db.execSQL("ALTER TABLE shifts ADD COLUMN state_entered_at TEXT")
            db.execSQL("ALTER TABLE shifts ADD COLUMN active_trip_id TEXT")
            db.execSQL("UPDATE shifts SET state_entered_at = started_at WHERE state_entered_at IS NULL")
            createTripsTable(db)
        }
        if (oldVersion >= 2 && oldVersion < 3) {
            db.execSQL("ALTER TABLE trips ADD COLUMN fare_amount REAL")
            db.execSQL("ALTER TABLE trips ADD COLUMN toll_amount REAL")
            db.execSQL("ALTER TABLE trips ADD COLUMN parking_amount REAL")
            db.execSQL("ALTER TABLE trips ADD COLUMN fare_submitted_at TEXT")
        }
        if (oldVersion < 4) createCancellationsTable(db)
        if (oldVersion < 5) {
            db.execSQL("DROP INDEX IF EXISTS one_active_shift")
            db.execSQL("ALTER TABLE shifts RENAME TO shifts_v4")
            db.execSQL(
                """CREATE TABLE shifts (
                    id TEXT PRIMARY KEY NOT NULL,
                    started_at TEXT NOT NULL,
                    start_odometer_km REAL NOT NULL CHECK(start_odometer_km >= 0),
                    ended_at TEXT,
                    end_odometer_km REAL CHECK(end_odometer_km IS NULL OR end_odometer_km >= 0),
                    status TEXT NOT NULL CHECK(status IN ('active', 'completed')),
                    driver_state TEXT NOT NULL CHECK(driver_state IN ('idle', 'going-to-pickup', 'at-pickup', 'passenger-onboard', 'fare-pending')),
                    state_entered_at TEXT NOT NULL,
                    pickup_leg_started_at TEXT NOT NULL,
                    active_trip_id TEXT
                )""".trimIndent()
            )
            db.execSQL(
                """INSERT INTO shifts (
                    id, started_at, start_odometer_km, ended_at, end_odometer_km,
                    status, driver_state, state_entered_at, pickup_leg_started_at, active_trip_id
                )
                SELECT id, started_at, start_odometer_km, ended_at, end_odometer_km,
                    status, driver_state, state_entered_at, state_entered_at, active_trip_id
                FROM shifts_v4""".trimIndent()
            )
            db.execSQL(
                """UPDATE shifts
                SET pickup_leg_started_at = (
                    SELECT pickup_leg_started_at FROM trips WHERE trips.id = shifts.active_trip_id
                )
                WHERE active_trip_id IS NOT NULL
                    AND EXISTS (SELECT 1 FROM trips WHERE trips.id = shifts.active_trip_id)""".trimIndent()
            )
            db.execSQL("DROP TABLE shifts_v4")
            db.execSQL("CREATE UNIQUE INDEX one_active_shift ON shifts(status) WHERE status = 'active'")
        }
        if (oldVersion < 6) createFuelEntriesTable(db)
        if (oldVersion >= 6 && oldVersion < 7) {
            db.execSQL("ALTER TABLE fuel_entries ADD COLUMN location_latitude REAL")
            db.execSQL("ALTER TABLE fuel_entries ADD COLUMN location_longitude REAL")
            db.execSQL("ALTER TABLE fuel_entries ADD COLUMN location_accuracy_m REAL")
            db.execSQL("ALTER TABLE fuel_entries ADD COLUMN location_captured_at TEXT")
        }
        if (oldVersion >= 2 && oldVersion < 8) {
            db.execSQL("ALTER TABLE trips ADD COLUMN pickup_arrived_at TEXT")
        }
        if (oldVersion >= 4 && oldVersion < 8) {
            db.execSQL("ALTER TABLE cancellations ADD COLUMN pickup_arrived_at TEXT")
        }
        if (oldVersion < 9) createCorrectionsTable(db)
        if (oldVersion < 10) {
            db.execSQL("DROP INDEX IF EXISTS one_active_shift")
            db.execSQL("ALTER TABLE shifts RENAME TO shifts_v9")
            db.execSQL(
                """CREATE TABLE shifts (
                    id TEXT PRIMARY KEY NOT NULL,
                    started_at TEXT NOT NULL,
                    start_odometer_km REAL NOT NULL CHECK(start_odometer_km >= 0),
                    ended_at TEXT,
                    end_odometer_km REAL CHECK(end_odometer_km IS NULL OR end_odometer_km >= 0),
                    status TEXT NOT NULL CHECK(status IN ('active', 'completed')),
                    driver_state TEXT NOT NULL CHECK(driver_state IN ('idle', 'going-to-pickup', 'at-pickup', 'passenger-onboard', 'fare-pending')),
                    state_entered_at TEXT NOT NULL,
                    pickup_leg_started_at TEXT NOT NULL,
                    active_trip_id TEXT
                )""".trimIndent()
            )
            db.execSQL(
                """INSERT INTO shifts (
                    id, started_at, start_odometer_km, ended_at, end_odometer_km,
                    status, driver_state, state_entered_at, pickup_leg_started_at, active_trip_id
                )
                SELECT id, started_at, start_odometer_km, ended_at, end_odometer_km,
                    status, driver_state, state_entered_at, pickup_leg_started_at, active_trip_id
                FROM shifts_v9""".trimIndent()
            )
            db.execSQL("DROP TABLE shifts_v9")
            db.execSQL("CREATE UNIQUE INDEX one_active_shift ON shifts(status) WHERE status = 'active'")
        }
        if (oldVersion < 11) {
            if (!hasColumn(db, "shifts", "pickup_location_json")) {
                db.execSQL("ALTER TABLE shifts ADD COLUMN pickup_location_json TEXT")
            }
            if (!hasColumn(db, "trips", "location_snapshots_json")) {
                db.execSQL("ALTER TABLE trips ADD COLUMN location_snapshots_json TEXT")
            }
            if (!hasColumn(db, "cancellations", "location_json")) {
                db.execSQL("ALTER TABLE cancellations ADD COLUMN location_json TEXT")
            }
        }
        if (oldVersion < 12) {
            if (!hasColumn(db, "shifts", "pickup_arrival_location_json")) {
                db.execSQL("ALTER TABLE shifts ADD COLUMN pickup_arrival_location_json TEXT")
            }
            if (!hasColumn(db, "shifts", "start_location_json")) {
                db.execSQL("ALTER TABLE shifts ADD COLUMN start_location_json TEXT")
            }
            if (!hasColumn(db, "shifts", "end_location_json")) {
                db.execSQL("ALTER TABLE shifts ADD COLUMN end_location_json TEXT")
            }
            if (!hasColumn(db, "cancellations", "pickup_arrival_location_json")) {
                db.execSQL("ALTER TABLE cancellations ADD COLUMN pickup_arrival_location_json TEXT")
            }
        }
        // Operation receipts are required by every transactional write. Earlier
        // schemas created this table only on fresh installs, so explicitly ensure
        // it exists when upgrading any pre-v13 database.
        if (oldVersion < 13) createOperationsTable(db)
        if (oldVersion < 14 && !hasColumn(db, "fuel_entries", "location_snapshot_json")) {
            db.execSQL("ALTER TABLE fuel_entries ADD COLUMN location_snapshot_json TEXT")
        }
        if (oldVersion < 15 && !hasColumn(db, "cancellations", "pickup_location_json")) {
            db.execSQL("ALTER TABLE cancellations ADD COLUMN pickup_location_json TEXT")
        }
        if (newVersion > DATABASE_VERSION) {
            throw IllegalStateException("Database version $newVersion is newer than this app supports.")
        }
    }

    private fun hasColumn(db: SQLiteDatabase, table: String, column: String): Boolean =
        db.rawQuery("PRAGMA table_info($table)", null).use { cursor ->
            val nameIndex = cursor.getColumnIndexOrThrow("name")
            var found = false
            while (cursor.moveToNext()) {
                if (cursor.getString(nameIndex) == column) found = true
            }
            found
        }

    private fun createTripsTable(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE trips (
                id TEXT PRIMARY KEY NOT NULL,
                shift_id TEXT NOT NULL,
                pickup_leg_started_at TEXT NOT NULL,
                pickup_arrived_at TEXT,
                passenger_started_at TEXT NOT NULL,
                ended_at TEXT,
                status TEXT NOT NULL CHECK(status IN ('in-progress', 'awaiting-fare', 'completed')),
                fare_amount REAL CHECK(fare_amount IS NULL OR fare_amount >= 0),
                toll_amount REAL CHECK(toll_amount IS NULL OR toll_amount >= 0),
                parking_amount REAL CHECK(parking_amount IS NULL OR parking_amount >= 0),
                fare_submitted_at TEXT,
                location_snapshots_json TEXT
            )""".trimIndent()
        )
    }

    private fun createCancellationsTable(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE cancellations (
                id TEXT PRIMARY KEY NOT NULL,
                shift_id TEXT NOT NULL,
                pickup_leg_started_at TEXT NOT NULL,
                pickup_arrived_at TEXT,
                cancellation_type TEXT NOT NULL CHECK(cancellation_type IN ('driver', 'passenger')),
                fee_amount REAL NOT NULL CHECK(fee_amount >= 0),
                event_at TEXT NOT NULL,
                recorded_at TEXT NOT NULL,
                location_json TEXT,
                pickup_location_json TEXT,
                pickup_arrival_location_json TEXT
            )""".trimIndent()
        )
    }

    private fun createFuelEntriesTable(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE fuel_entries (
                id TEXT PRIMARY KEY NOT NULL,
                shift_id TEXT,
                fuel_type TEXT NOT NULL CHECK(fuel_type = 'cng'),
                quantity_kg REAL NOT NULL CHECK(quantity_kg > 0),
                price_per_kg REAL NOT NULL CHECK(price_per_kg > 0),
                total_amount REAL NOT NULL CHECK(total_amount >= 0),
                odometer_km REAL NOT NULL CHECK(odometer_km >= 0),
                partial_tank_fill INTEGER NOT NULL CHECK(partial_tank_fill IN (0, 1)),
                event_at TEXT NOT NULL,
                recorded_at TEXT NOT NULL,
                location_latitude REAL,
                location_longitude REAL,
                location_accuracy_m REAL,
                location_captured_at TEXT,
                location_snapshot_json TEXT
            )""".trimIndent()
        )
        db.execSQL(
            "CREATE INDEX fuel_entries_event_at ON fuel_entries(event_at DESC, recorded_at DESC)"
        )
        db.execSQL("CREATE INDEX fuel_entries_shift_id ON fuel_entries(shift_id)")
    }

    private fun createCorrectionsTable(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE corrections (
                id TEXT PRIMARY KEY NOT NULL,
                target_type TEXT NOT NULL CHECK(target_type IN ('trip', 'cancellation', 'fuel')),
                target_id TEXT NOT NULL,
                field TEXT NOT NULL,
                previous_value REAL NOT NULL,
                corrected_value REAL NOT NULL,
                reason TEXT NOT NULL CHECK(length(trim(reason)) > 0),
                recorded_at TEXT NOT NULL
            )""".trimIndent()
        )
        db.execSQL(
            "CREATE INDEX corrections_target ON corrections(target_type, target_id, field, recorded_at, id)"
        )
    }

    /**
     * Reads every SQLite-backed backup dataset inside one SQLite transaction.
     * Android's SQLiteDatabase transaction reads committed WAL state through
     * SQLite itself; the main database file is never copied directly.
     */
    @Synchronized
    fun captureBackupDatasets(): JSONObject {
        val db = readableDatabase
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
            addDataset("shifts", getAllShifts())
            addDataset("trips", getAllTrips())
            addDataset("cancellations", getAllCancellations())
            addDataset("fuel-entries", getAllFuelEntries())
            addDataset("corrections", getAllCorrections())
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

        val db = writableDatabase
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
                db.insertOrThrow("shifts", null, shiftValues(record))
            }
            val trips = datasets.getJSONObject("trips").getJSONArray("records")
            for (index in 0 until trips.length()) {
                db.insertOrThrow("trips", null, tripValues(trips.getJSONObject(index)))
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

    private fun createOperationsTable(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE IF NOT EXISTS operations (
                operation_id TEXT PRIMARY KEY NOT NULL,
                payload_sha256 TEXT NOT NULL,
                committed_at TEXT NOT NULL
            )""".trimIndent()
        )
    }

    /** Lightweight, on-demand SQLite health information for a support report. */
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

    @Synchronized
    fun getPendingLocationSnapshots(
        limit: Int,
        excludedSnapshotIds: Set<String> = emptySet(),
    ): List<JSONObject> {
        val maximum = limit.coerceIn(1, 100)
        val found = LinkedHashMap<String, JSONObject>()
        fun add(snapshot: JSONObject?) {
            if (snapshot == null || found.size >= maximum) return
            val id = snapshot.optString("id").takeIf { it.isNotBlank() && it != "null" } ?: return
            if (id in excludedSnapshotIds || id in found) return
            if (snapshot.optString("addressStatus") != "pending") return
            found[id] = snapshot
        }

        getAllShifts().forEach { shift ->
            listOf("startLocation", "endLocation", "pickupLocation", "pickupArrivalLocation")
                .forEach { add(shift.optJSONObject(it)) }
        }
        getAllTrips().forEach { trip ->
            val locations = trip.optJSONObject("locationSnapshots") ?: return@forEach
            listOf("pickup", "pickupArrived", "rideStarted", "rideEnded")
                .forEach { add(locations.optJSONObject(it)) }
        }
        getAllCancellations().forEach { cancellation ->
            add(cancellation.optJSONObject("location"))
            add(cancellation.optJSONObject("pickupLocation"))
            add(cancellation.optJSONObject("pickupArrivalLocation"))
        }
        getAllFuelEntries().forEach { fuel -> add(fuel.optJSONObject("location")) }
        return found.values.take(maximum)
    }

    @Synchronized
    fun updateLocationSnapshotAddress(
        snapshotId: String,
        address: JSONObject,
    ): Boolean {
        require(snapshotId.isNotBlank()) { "GPS snapshot ID cannot be empty." }
        require(address.optString("primaryAddress").isNotBlank()) {
            "Primary address is required."
        }
        val db = writableDatabase
        db.beginTransaction()
        try {
            var updated = false
            fun markResolved(snapshot: JSONObject?): Boolean {
                if (snapshot == null) return false
                if (snapshot.optString("id") != snapshotId) return false
                if (snapshot.optString("addressStatus") != "pending") return false
                snapshot.put("address", address)
                snapshot.put("addressStatus", "resolved")
                return true
            }

            db.rawQuery(
                """SELECT id, pickup_location_json, pickup_arrival_location_json,
                    start_location_json, end_location_json FROM shifts""".trimIndent(),
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val rowId = cursor.getString(0)
                    val columns = listOf(
                        "pickup_location_json",
                        "pickup_arrival_location_json",
                        "start_location_json",
                        "end_location_json",
                    )
                    columns.forEachIndexed { index, column ->
                        val raw = cursor.getString(index + 1) ?: return@forEachIndexed
                        val snapshot = JSONObject(raw)
                        if (markResolved(snapshot)) values.put(column, snapshot.toString())
                    }
                    if (values.size() > 0) {
                        db.update("shifts", values, "id = ?", arrayOf(rowId))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshots_json FROM trips WHERE location_snapshots_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshots = JSONObject(cursor.getString(1))
                    var changed = false
                    listOf("pickup", "pickupArrived", "rideStarted", "rideEnded").forEach { key ->
                        changed = markResolved(snapshots.optJSONObject(key)) || changed
                    }
                    if (changed) {
                        val values = ContentValues().apply {
                            put("location_snapshots_json", snapshots.toString())
                        }
                        db.update(
                            "trips",
                            values,
                            "id = ?",
                            arrayOf(cursor.getString(0)),
                        )
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_json, pickup_location_json, pickup_arrival_location_json FROM cancellations",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val location = cursor.getString(1)?.let { JSONObject(it) }
                    val pickup = cursor.getString(2)?.let { JSONObject(it) }
                    val arrival = cursor.getString(3)?.let { JSONObject(it) }
                    if (markResolved(location)) values.put("location_json", location.toString())
                    if (markResolved(pickup)) values.put("pickup_location_json", pickup.toString())
                    if (markResolved(arrival)) values.put("pickup_arrival_location_json", arrival.toString())
                    if (values.size() > 0) {
                        db.update("cancellations", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshot_json FROM fuel_entries WHERE location_snapshot_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshot = JSONObject(cursor.getString(1))
                    if (markResolved(snapshot)) {
                        val values = ContentValues().apply {
                            put("location_snapshot_json", snapshot.toString())
                        }
                        db.update(
                            "fuel_entries",
                            values,
                            "id = ?",
                            arrayOf(cursor.getString(0)),
                        )
                        updated = true
                    }
                }
            }

            db.setTransactionSuccessful()
            return updated
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun updateLocationSnapshotStatus(snapshotId: String, status: String): Boolean {
        require(snapshotId.isNotBlank()) { "GPS snapshot ID cannot be empty." }
        require(status == "not-found" || status == "invalid") {
            "GPS snapshot status is invalid."
        }
        val db = writableDatabase
        db.beginTransaction()
        try {
            var updated = false
            fun markStatus(snapshot: JSONObject?): Boolean {
                if (snapshot == null) return false
                if (snapshot.optString("id") != snapshotId) return false
                if (snapshot.optString("addressStatus") != "pending") return false
                snapshot.put("addressStatus", status)
                return true
            }

            db.rawQuery(
                """SELECT id, pickup_location_json, pickup_arrival_location_json,
                    start_location_json, end_location_json FROM shifts""".trimIndent(),
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val columns = listOf(
                        "pickup_location_json",
                        "pickup_arrival_location_json",
                        "start_location_json",
                        "end_location_json",
                    )
                    columns.forEachIndexed { index, column ->
                        val raw = cursor.getString(index + 1) ?: return@forEachIndexed
                        val snapshot = JSONObject(raw)
                        if (markStatus(snapshot)) values.put(column, snapshot.toString())
                    }
                    if (values.size() > 0) {
                        db.update("shifts", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshots_json FROM trips WHERE location_snapshots_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshots = JSONObject(cursor.getString(1))
                    var changed = false
                    listOf("pickup", "pickupArrived", "rideStarted", "rideEnded").forEach { key ->
                        changed = markStatus(snapshots.optJSONObject(key)) || changed
                    }
                    if (changed) {
                        val values = ContentValues().apply {
                            put("location_snapshots_json", snapshots.toString())
                        }
                        db.update("trips", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_json, pickup_location_json, pickup_arrival_location_json FROM cancellations",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val location = cursor.getString(1)?.let { JSONObject(it) }
                    val pickup = cursor.getString(2)?.let { JSONObject(it) }
                    val arrival = cursor.getString(3)?.let { JSONObject(it) }
                    if (markStatus(location)) values.put("location_json", location.toString())
                    if (markStatus(pickup)) values.put("pickup_location_json", pickup.toString())
                    if (markStatus(arrival)) values.put("pickup_arrival_location_json", arrival.toString())
                    if (values.size() > 0) {
                        db.update("cancellations", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshot_json FROM fuel_entries WHERE location_snapshot_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshot = JSONObject(cursor.getString(1))
                    if (markStatus(snapshot)) {
                        val values = ContentValues().apply {
                            put("location_snapshot_json", snapshot.toString())
                        }
                        db.update("fuel_entries", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.setTransactionSuccessful()
            return updated
        } finally {
            db.endTransaction()
        }
    }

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

    /** Persist immutable audit data; corrected values remain derived projections. */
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
        val db = writableDatabase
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
        val db = writableDatabase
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
        val db = writableDatabase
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
            check(db.update("shifts", shiftValues(shift), "id = ?", arrayOf(shiftId)) == 1) {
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
        require(driverState in DRIVER_STATES) { "Invalid driver state." }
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
        val db = writableDatabase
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

            val values = shiftValues(shift)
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
        val db = writableDatabase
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

            val updatedShift = db.update("shifts", shiftValues(shift), "id = ?", arrayOf(shiftId))
            check(updatedShift == 1) { "The active shift could not be updated." }

            val tripValues = tripValues(trip)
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

    private fun shiftValues(shift: JSONObject): ContentValues {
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

    private fun tripValues(trip: JSONObject): ContentValues = ContentValues().apply {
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
        private val DRIVER_STATES = setOf("idle", "going-to-pickup", "at-pickup", "passenger-onboard", "fare-pending")
    }
}

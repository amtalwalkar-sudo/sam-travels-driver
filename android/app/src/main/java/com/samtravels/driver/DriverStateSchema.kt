package com.samtravels.driver

import android.database.sqlite.SQLiteDatabase

/** Owns the Android SQLite schema and ordered, in-place migrations. */
internal object DriverStateSchema {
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
        if (newVersion > DriverStateDatabase.DATABASE_VERSION) {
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

    private fun createOperationsTable(db: SQLiteDatabase) {
        db.execSQL(
            """CREATE TABLE IF NOT EXISTS operations (
                operation_id TEXT PRIMARY KEY NOT NULL,
                payload_sha256 TEXT NOT NULL,
                committed_at TEXT NOT NULL
            )""".trimIndent()
        )
    }

}

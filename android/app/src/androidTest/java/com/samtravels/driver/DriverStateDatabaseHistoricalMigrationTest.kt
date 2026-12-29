package com.samtravels.driver

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateDatabaseHistoricalMigrationTest {
    @Test
    fun upgradesVersion8To15AndPreservesOperationalRecordsAndReceipts() {
        verifyUpgradeFrom(8)
    }

    @Test
    fun upgradesVersion12To15AndPreservesOperationalRecordsCorrectionsAndReceipts() {
        verifyUpgradeFrom(12)
    }


    @Test
    fun upgradesVersion13To15AndPreservesExistingFuelLocation() {
        verifyUpgradeFrom(13)
    }

    @Test
    fun upgradesVersion14To15AndAddsCancellationPickupLocation() {
        verifyUpgradeFrom(14)
    }

    @Test
    fun seedVersion12OperationalDatabaseAndDraftsForSignedInPlaceUpdate() {
        requireSignedUpdatePhase("seed")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(DATABASE_NAME)
        createHistoricalFixture(context, 12)

        val seeded = context.openOrCreateDatabase(DATABASE_NAME, Context.MODE_PRIVATE, null)
        try {
            assertEquals("The published v16 baseline uses schema version 12.", 12, seeded.version)
            assertOperationalRecordsPreserved(seeded, 12)
        } finally {
            seeded.close()
        }

        val fareDrafts = context.getSharedPreferences("driver-fare-drafts", Context.MODE_PRIVATE)
        assertTrue(
            fareDrafts.edit()
                .putString("draft:legacy-active-shift:legacy-trip:fare", "123.45")
                .putString("draft:legacy-active-shift:legacy-trip:toll", "10")
                .commit(),
        )
        val cancellationDrafts = context.getSharedPreferences("driver-cancellation-drafts", Context.MODE_PRIVATE)
        assertTrue(
            cancellationDrafts.edit()
                .putString("draft:legacy-active-shift:2026-12-26T08:15:00.000+05:30:type", "driver")
                .putString("draft:legacy-active-shift:2026-12-26T08:15:00.000+05:30:fee", "0")
                .commit(),
        )
    }

    @Test
    fun verifyVersion15DatabaseActiveWorkflowAndDraftsAfterSignedInPlaceUpdate() {
        requireSignedUpdatePhase("verify")
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val helper = DriverStateDatabase(context)
        try {
            val upgraded = helper.writableDatabase
            assertEquals(15, upgraded.version)
            assertOperationalRecordsPreserved(upgraded, 12)
        } finally {
            helper.close()
        }

        val upgradedHelper = DriverStateDatabase(context)
        try {
            val activeShift = upgradedHelper.getActiveShift()
            assertNotNull("The active v12 shift must survive the signed update.", activeShift)
            assertEquals("fare-pending", activeShift!!.getString("driverState"))

            // The v16 release stores form drafts in SharedPreferences. Opening
            // the production draft stores migrates both namespaces into
            // AtomicFile JSON before the old preferences are cleared.
            val fareDraft = OverlayDraftStore(context, "fare", activeShift, upgradedHelper)
                .restoreInitialState()
            assertEquals("123.45", fareDraft.getString("fareAmount"))
            assertEquals("10", fareDraft.getString("tollAmount"))
            val cancellationDraft = OverlayDraftStore(
                context,
                "cancellation",
                activeShift,
                upgradedHelper,
            ).restoreInitialState()
            assertEquals("driver", cancellationDraft.getString("cancellationType"))
            assertEquals("0", cancellationDraft.getString("feeAmount"))

            val fareJson = org.json.JSONObject(
                context.filesDir.resolve("driver-fare-drafts.json").readText(),
            )
            assertEquals(
                "123.45",
                fareJson.getJSONObject("draft:legacy-active-shift:legacy-trip").getString("fareAmount"),
            )
            val cancellationJson = org.json.JSONObject(
                context.filesDir.resolve("driver-cancellation-drafts.json").readText(),
            )
            assertEquals(
                "0",
                cancellationJson.getJSONObject(
                    "draft:legacy-active-shift:2026-12-26T08:15:00.000+05:30",
                ).getString("feeAmount"),
            )
            assertTrue(context.getSharedPreferences("driver-fare-drafts", 0).all.isEmpty())
            assertTrue(context.getSharedPreferences("driver-cancellation-drafts", 0).all.isEmpty())
        } finally {
            upgradedHelper.close()
        }
    }

    @Test
    fun failedVersion8UpgradeRollsBackEarlierSchemaChanges() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.deleteDatabase(DATABASE_NAME)
        createHistoricalFixture(context, 8, includeCancellations = false)

        val failure = runCatching {
            val helper = DriverStateDatabase(context)
            try {
                helper.writableDatabase
            } finally {
                helper.close()
            }
        }.exceptionOrNull()
        assertNotNull("An incomplete historical schema must fail instead of partially upgrading.", failure)

        val original = context.openOrCreateDatabase(DATABASE_NAME, Context.MODE_PRIVATE, null)
        try {
            assertEquals("A failed upgrade must retain the original schema version.", 8, original.version)
            assertTrue("The original shifts table must survive rollback.", tableExists(original, "shifts"))
            assertFalse("The temporary rebuilt table must be rolled back.", tableExists(original, "shifts_v9"))
            assertFalse("The corrections table created earlier in the upgrade must be rolled back.", tableExists(original, "corrections"))
            assertFalse("Columns added before the failure must be rolled back.", hasColumn(original, "shifts", "pickup_location_json"))
            assertEquals(2, rowCount(original, "shifts"))
            assertEquals("legacy-active-shift", scalarString(original, "SELECT id FROM shifts WHERE status = 'active'"))
        } finally {
            original.close()
            context.deleteDatabase(DATABASE_NAME)
        }
    }

    private fun verifyUpgradeFrom(version: Int) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(android.content.Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase(DATABASE_NAME)
        createHistoricalFixture(context, version)

        val helper = DriverStateDatabase(context)
        try {
            val upgraded = helper.writableDatabase
            assertEquals("The helper must finish at the current schema version.", 15, upgraded.version)
            assertOperationalRecordsPreserved(upgraded, version)
        } finally {
            helper.close()
        }

        val reopenedHelper = DriverStateDatabase(context)
        try {
            val reopened = reopenedHelper.writableDatabase
            assertEquals(15, reopened.version)
            assertOperationalRecordsPreserved(reopened, version)
        } finally {
            reopenedHelper.close()
            context.deleteDatabase(DATABASE_NAME)
        }
    }

    private fun assertOperationalRecordsPreserved(db: SQLiteDatabase, sourceVersion: Int) {
        assertEquals(2, rowCount(db, "shifts"))
        assertEquals("legacy-active-shift", scalarString(db, "SELECT id FROM shifts WHERE status = 'active'"))
        assertEquals(
            "fare-pending",
            scalarString(db, "SELECT driver_state FROM shifts WHERE id = 'legacy-active-shift'"),
        )
        assertEquals(
            "2026-12-26T08:15:00.000+05:30",
            scalarString(db, "SELECT pickup_leg_started_at FROM shifts WHERE id = 'legacy-active-shift'"),
        )
        assertEquals(
            "legacy-trip",
            scalarString(db, "SELECT active_trip_id FROM shifts WHERE id = 'legacy-active-shift'"),
        )
        assertEquals(1, rowCount(db, "trips"))
        assertEquals(
            "2026-12-26T09:35:00.000+05:30",
            scalarString(db, "SELECT ended_at FROM trips WHERE id = 'legacy-trip'"),
        )
        assertEquals(
            525.0,
            scalarDouble(db, "SELECT fare_amount FROM trips WHERE id = 'legacy-trip'"),
            0.0,
        )
        assertEquals(1, rowCount(db, "cancellations"))
        assertEquals(
            "legacy-cancellation",
            scalarString(db, "SELECT id FROM cancellations WHERE shift_id = 'legacy-completed-shift'"),
        )
        assertEquals(
            "2026-12-25T09:10:01.000+05:30",
            scalarString(db, "SELECT recorded_at FROM cancellations WHERE id = 'legacy-cancellation'"),
        )
        assertEquals(1, rowCount(db, "fuel_entries"))
        assertEquals(
            "2026-12-26T11:05:00.000+05:30",
            scalarString(db, "SELECT recorded_at FROM fuel_entries WHERE id = 'legacy-fuel'"),
        )
        assertEquals(
            19.076,
            scalarDouble(db, "SELECT location_latitude FROM fuel_entries WHERE id = 'legacy-fuel'"),
            0.000001,
        )
        assertEquals(
            72.8777,
            scalarDouble(db, "SELECT location_longitude FROM fuel_entries WHERE id = 'legacy-fuel'"),
            0.000001,
        )
        if (db.version >= 15) {
            assertTrue(hasColumn(db, "fuel_entries", "location_snapshot_json"))
            assertNull(
                scalarString(db, "SELECT location_snapshot_json FROM fuel_entries WHERE id = 'legacy-fuel'"),
            )
            assertTrue(hasColumn(db, "cancellations", "pickup_location_json"))
            assertNull(
                scalarString(db, "SELECT pickup_location_json FROM cancellations WHERE id = 'legacy-cancellation'"),
            )
        }

        assertEquals(1, rowCount(db, "operations"))
        assertEquals(
            "legacy-operation-receipt",
            scalarString(db, "SELECT operation_id FROM operations"),
        )
        assertEquals(
            "legacy-payload-sha256",
            scalarString(db, "SELECT payload_sha256 FROM operations WHERE operation_id = 'legacy-operation-receipt'"),
        )
        assertEquals(
            "2026-12-26T11:06:00.000+05:30",
            scalarString(db, "SELECT committed_at FROM operations WHERE operation_id = 'legacy-operation-receipt'"),
        )

        if (sourceVersion == 8) {
            assertEquals(0, rowCount(db, "corrections"))
            assertNull(scalarString(db, "SELECT pickup_location_json FROM shifts WHERE id = 'legacy-active-shift'"))
            assertNull(scalarString(db, "SELECT location_snapshots_json FROM trips WHERE id = 'legacy-trip'"))
            assertNull(scalarString(db, "SELECT location_json FROM cancellations WHERE id = 'legacy-cancellation'"))
        } else {
            assertEquals(1, rowCount(db, "corrections"))
            assertEquals(
                "legacy-fuel-correction",
                scalarString(db, "SELECT id FROM corrections"),
            )
            assertEquals(
                410.0,
                scalarDouble(db, "SELECT corrected_value FROM corrections WHERE id = 'legacy-fuel-correction'"),
                0.0,
            )
            assertEquals(
                """{"latitude":19.076,"longitude":72.8777}""",
                scalarString(db, "SELECT pickup_location_json FROM shifts WHERE id = 'legacy-active-shift'"),
            )
            assertEquals(
                """{"rideStarted":{"latitude":19.08,"longitude":72.88}}""",
                scalarString(db, "SELECT location_snapshots_json FROM trips WHERE id = 'legacy-trip'"),
            )
            assertEquals(
                """{"latitude":19.077,"longitude":72.878}""",
                scalarString(db, "SELECT location_json FROM cancellations WHERE id = 'legacy-cancellation'"),
            )
        }
    }

    private fun createHistoricalFixture(
        context: Context,
        version: Int,
        includeCancellations: Boolean = true,
    ) {
        val db = context.openOrCreateDatabase(DATABASE_NAME, Context.MODE_PRIVATE, null)
        try {
            val shiftLocationColumns = if (version >= 12) {
                ", pickup_location_json TEXT, pickup_arrival_location_json TEXT, start_location_json TEXT, end_location_json TEXT"
            } else {
                ""
            }
            db.execSQL(
                """
                CREATE TABLE shifts (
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
                    ${shiftLocationColumns}
                )
                """.trimIndent(),
            )
            db.execSQL("CREATE UNIQUE INDEX one_active_shift ON shifts(status) WHERE status = 'active'")

            val tripLocationColumn = if (version >= 11) ", location_snapshots_json TEXT" else ""
            db.execSQL(
                """
                CREATE TABLE trips (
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
                    fare_submitted_at TEXT
                    ${tripLocationColumn}
                )
                """.trimIndent(),
            )

            if (includeCancellations) {
                val cancellationLocationColumn = if (version >= 11) ", location_json TEXT" else ""
                val cancellationArrivalColumn = if (version >= 12) ", pickup_arrival_location_json TEXT" else ""
                db.execSQL(
                    """
                    CREATE TABLE cancellations (
                        id TEXT PRIMARY KEY NOT NULL,
                        shift_id TEXT NOT NULL,
                        pickup_leg_started_at TEXT NOT NULL,
                        pickup_arrived_at TEXT,
                        cancellation_type TEXT NOT NULL CHECK(cancellation_type IN ('driver', 'passenger')),
                        fee_amount REAL NOT NULL CHECK(fee_amount >= 0),
                        event_at TEXT NOT NULL,
                        recorded_at TEXT NOT NULL
                        ${cancellationLocationColumn}
                        ${cancellationArrivalColumn}
                    )
                    """.trimIndent(),
                )
            }

            db.execSQL(
                """
                CREATE TABLE fuel_entries (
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
                    location_captured_at TEXT
                    ${if (version >= 14) ", location_snapshot_json TEXT" else ""}
                )
                """.trimIndent(),
            )
            db.execSQL("CREATE INDEX fuel_entries_event_at ON fuel_entries(event_at DESC, recorded_at DESC)")
            db.execSQL("CREATE INDEX fuel_entries_shift_id ON fuel_entries(shift_id)")

            if (version >= 9) {
                db.execSQL(
                    """
                    CREATE TABLE corrections (
                        id TEXT PRIMARY KEY NOT NULL,
                        target_type TEXT NOT NULL CHECK(target_type IN ('trip', 'cancellation', 'fuel')),
                        target_id TEXT NOT NULL,
                        field TEXT NOT NULL,
                        previous_value REAL NOT NULL,
                        corrected_value REAL NOT NULL,
                        reason TEXT NOT NULL CHECK(length(trim(reason)) > 0),
                        recorded_at TEXT NOT NULL
                    )
                    """.trimIndent(),
                )
                db.execSQL("CREATE INDEX corrections_target ON corrections(target_type, target_id, field, recorded_at, id)")
            }

            db.execSQL(
                """
                CREATE TABLE operations (
                    operation_id TEXT PRIMARY KEY NOT NULL,
                    payload_sha256 TEXT NOT NULL,
                    committed_at TEXT NOT NULL
                )
                """.trimIndent(),
            )

            db.execSQL(
                """
                INSERT INTO shifts (
                    id, started_at, start_odometer_km, ended_at, end_odometer_km,
                    status, driver_state, state_entered_at, pickup_leg_started_at, active_trip_id
                ) VALUES (
                    'legacy-completed-shift', '2026-12-25T08:00:00.000+05:30', 11900,
                    '2026-12-25T18:00:00.000+05:30', 12000, 'completed', 'idle',
                    '2026-12-25T18:00:00.000+05:30', '2026-12-25T08:00:00.000+05:30', NULL
                )
                """.trimIndent(),
            )

            val shiftColumns = if (version >= 12) {
                ", pickup_location_json, pickup_arrival_location_json, start_location_json, end_location_json"
            } else {
                ""
            }
            val shiftValues = if (version >= 12) {
                """, '{"latitude":19.076,"longitude":72.8777}', NULL, NULL, NULL"""
            } else {
                ""
            }
            db.execSQL(
                """
                INSERT INTO shifts (
                    id, started_at, start_odometer_km, ended_at, end_odometer_km,
                    status, driver_state, state_entered_at, pickup_leg_started_at, active_trip_id
                    ${shiftColumns}
                ) VALUES (
                    'legacy-active-shift', '2026-12-26T08:00:00.000+05:30', 12000,
                    NULL, NULL, 'active', 'fare-pending', '2026-12-26T09:35:00.000+05:30',
                    '2026-12-26T08:15:00.000+05:30', 'legacy-trip'
                    ${shiftValues}
                )
                """.trimIndent(),
            )

            val tripColumns = if (version >= 11) ", location_snapshots_json" else ""
            val tripValues = if (version >= 11) {
                """, '{"rideStarted":{"latitude":19.08,"longitude":72.88}}'"""
            } else {
                ""
            }
            db.execSQL(
                """
                INSERT INTO trips (
                    id, shift_id, pickup_leg_started_at, pickup_arrived_at, passenger_started_at,
                    ended_at, status, fare_amount, toll_amount, parking_amount, fare_submitted_at
                    ${tripColumns}
                ) VALUES (
                    'legacy-trip', 'legacy-active-shift', '2026-12-26T08:15:00.000+05:30',
                    '2026-12-26T08:25:00.000+05:30', '2026-12-26T08:30:00.000+05:30',
                    '2026-12-26T09:35:00.000+05:30', 'awaiting-fare', 525, 20, 10,
                    '2026-12-26T09:35:00.000+05:30'
                    ${tripValues}
                )
                """.trimIndent(),
            )

            if (includeCancellations) {
                val cancellationColumns = if (version >= 11) ", location_json" else ""
                val cancellationValues = if (version >= 11) {
                    """, '{"latitude":19.077,"longitude":72.878}'"""
                } else {
                    ""
                }
                val arrivalColumns = if (version >= 12) ", pickup_arrival_location_json" else ""
                val arrivalValues = if (version >= 12) ", NULL" else ""
                db.execSQL(
                    """
                    INSERT INTO cancellations (
                        id, shift_id, pickup_leg_started_at, pickup_arrived_at,
                        cancellation_type, fee_amount, event_at, recorded_at
                        ${cancellationColumns}
                        ${arrivalColumns}
                    ) VALUES (
                        'legacy-cancellation', 'legacy-completed-shift',
                        '2026-12-25T09:00:00.000+05:30', '2026-12-25T09:05:00.000+05:30',
                        'driver', 25, '2026-12-25T09:10:00.000+05:30',
                        '2026-12-25T09:10:01.000+05:30'
                        ${cancellationValues}
                        ${arrivalValues}
                    )
                    """.trimIndent(),
                )
            }

            db.execSQL(
                """
                INSERT INTO fuel_entries (
                    id, shift_id, fuel_type, quantity_kg, price_per_kg, total_amount,
                    odometer_km, partial_tank_fill, event_at, recorded_at,
                    location_latitude, location_longitude, location_accuracy_m, location_captured_at
                ) VALUES (
                    'legacy-fuel', 'legacy-active-shift', 'cng', 5, 80, 400,
                    12010, 0, '2026-12-26T11:00:00.000+05:30',
                    '2026-12-26T11:05:00.000+05:30', 19.076, 72.8777, 8,
                    '2026-12-26T11:04:59.000+05:30'
                )
                """.trimIndent(),
            )

            if (version >= 9) {
                db.execSQL(
                    """
                    INSERT INTO corrections (
                        id, target_type, target_id, field, previous_value, corrected_value,
                        reason, recorded_at
                    ) VALUES (
                        'legacy-fuel-correction', 'fuel', 'legacy-fuel', 'totalAmount',
                        400, 410, 'Verified legacy receipt', '2026-12-26T11:10:00.000+05:30'
                    )
                    """.trimIndent(),
                )
            }

            db.execSQL(
                """
                INSERT INTO operations (operation_id, payload_sha256, committed_at)
                VALUES (
                    'legacy-operation-receipt', 'legacy-payload-sha256',
                    '2026-12-26T11:06:00.000+05:30'
                )
                """.trimIndent(),
            )
            db.version = version
        } finally {
            db.close()
        }
    }

    private fun tableExists(db: SQLiteDatabase, table: String): Boolean =
        scalarInt(
            db,
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?",
            arrayOf(table),
        ) == 1

    private fun hasColumn(db: SQLiteDatabase, table: String, column: String): Boolean =
        db.rawQuery("PRAGMA table_info(" + table + ")", null).use { cursor ->
            val nameIndex = cursor.getColumnIndexOrThrow("name")
            var found = false
            while (cursor.moveToNext()) {
                if (cursor.getString(nameIndex) == column) found = true
            }
            found
        }

    private fun rowCount(db: SQLiteDatabase, table: String): Int =
        scalarInt(db, "SELECT COUNT(*) FROM " + table)

    private fun scalarInt(
        db: SQLiteDatabase,
        sql: String,
        args: Array<String>? = null,
    ): Int = db.rawQuery(sql, args).use { cursor ->
        cursor.moveToFirst()
        cursor.getInt(0)
    }

    private fun scalarString(db: SQLiteDatabase, sql: String): String? =
        db.rawQuery(sql, null).use { cursor ->
            if (cursor.moveToFirst() && !cursor.isNull(0)) cursor.getString(0) else null
        }

    private fun scalarDouble(db: SQLiteDatabase, sql: String): Double =
        db.rawQuery(sql, null).use { cursor ->
            cursor.moveToFirst()
            cursor.getDouble(0)
        }

    companion object {
        private const val DATABASE_NAME = "sam-travels-driver.db"
    }
    private fun requireSignedUpdatePhase(expected: String) {
        val actual = InstrumentationRegistry.getArguments().getString("signedUpdatePhase")
        assumeTrue(
            "This historical database fixture is run only by the signed in-place update gate.",
            actual == expected,
        )
    }


}

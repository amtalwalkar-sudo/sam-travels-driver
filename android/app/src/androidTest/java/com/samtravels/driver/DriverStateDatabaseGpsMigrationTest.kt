package com.samtravels.driver

import android.database.sqlite.SQLiteDatabase
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateDatabaseGpsMigrationTest {
    @Test
    fun upgradesVersionElevenWithoutLosingExistingOperationalRecords() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.deleteDatabase(databaseName)
        // Context.openOrCreateDatabase creates the app's private databases directory
        // before opening the legacy file. getDatabasePath() alone does not create it.
        val legacyDatabase = context.openOrCreateDatabase(
            databaseName,
            android.content.Context.MODE_PRIVATE,
            null,
        )
        legacyDatabase.execSQL(
            """CREATE TABLE shifts (
                id TEXT PRIMARY KEY NOT NULL,
                started_at TEXT NOT NULL,
                start_odometer_km REAL NOT NULL,
                ended_at TEXT,
                end_odometer_km REAL,
                status TEXT NOT NULL,
                driver_state TEXT NOT NULL,
                state_entered_at TEXT NOT NULL,
                pickup_leg_started_at TEXT NOT NULL,
                pickup_location_json TEXT,
                active_trip_id TEXT
            )""".trimIndent(),
        )
        legacyDatabase.execSQL(
            """CREATE TABLE cancellations (
                id TEXT PRIMARY KEY NOT NULL,
                shift_id TEXT NOT NULL,
                pickup_leg_started_at TEXT NOT NULL,
                pickup_arrived_at TEXT,
                cancellation_type TEXT NOT NULL,
                fee_amount REAL NOT NULL,
                event_at TEXT NOT NULL,
                recorded_at TEXT NOT NULL,
                location_json TEXT
            )""".trimIndent(),
        )
        legacyDatabase.execSQL(
            """INSERT INTO shifts (
                id, started_at, start_odometer_km, status, driver_state,
                state_entered_at, pickup_leg_started_at
            ) VALUES (
                'shift-legacy', '2026-12-25T08:00:00.000Z', 12000,
                'active', 'idle', '2026-12-25T08:00:00.000Z',
                '2026-12-25T08:00:00.000Z'
            )""".trimIndent(),
        )
        legacyDatabase.execSQL(
            """INSERT INTO cancellations (
                id, shift_id, pickup_leg_started_at, pickup_arrived_at,
                cancellation_type, fee_amount, event_at, recorded_at
            ) VALUES (
                'cancel-legacy', 'shift-legacy',
                '2026-12-25T07:00:00.000Z', '2026-12-25T07:05:00.000Z',
                'passenger', 0, '2026-12-25T07:06:00.000Z',
                '2026-12-25T07:06:01.000Z'
            )""".trimIndent(),
        )
        legacyDatabase.version = 11
        legacyDatabase.close()

        val upgradedDatabase = DriverStateDatabase(context)
        val upgradedShift = upgradedDatabase.getActiveShift()
        assertNotNull(upgradedShift)
        assertEquals("shift-legacy", upgradedShift?.getString("id"))
        assertTrue(upgradedShift?.isNull("startLocation") == true)
        assertTrue(upgradedShift?.isNull("endLocation") == true)
        assertTrue(upgradedShift?.isNull("pickupArrivalLocation") == true)

        val cancellations = upgradedDatabase.getAllCancellations()
        assertEquals(1, cancellations.size)
        assertEquals("cancel-legacy", cancellations.first().getString("id"))
        assertEquals("passenger", cancellations.first().getString("cancellationType"))
        assertTrue(cancellations.first().isNull("pickupArrivalLocation"))

        val operationsTable = upgradedDatabase.writableDatabase.rawQuery(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'operations'",
            null,
        ).use { cursor -> cursor.moveToFirst() }
        assertTrue("Upgraded databases must contain the operation receipt table.", operationsTable)

        val operationColumns = upgradedDatabase.writableDatabase.rawQuery(
            "PRAGMA table_info(operations)",
            null,
        ).use { cursor ->
            buildSet {
                val nameIndex = cursor.getColumnIndexOrThrow("name")
                while (cursor.moveToNext()) add(cursor.getString(nameIndex))
            }
        }
        assertTrue(operationColumns.containsAll(setOf("operation_id", "payload_sha256", "committed_at")))

        upgradedDatabase.writableDatabase.execSQL(
            "INSERT INTO operations (operation_id, payload_sha256, committed_at) VALUES (?, ?, ?)",
            arrayOf("migration-receipt", "test-digest", "2026-12-27T00:00:00Z"),
        )
        val duplicateReceiptRejected = runCatching {
            upgradedDatabase.writableDatabase.execSQL(
                "INSERT INTO operations (operation_id, payload_sha256, committed_at) VALUES (?, ?, ?)",
                arrayOf("migration-receipt", "test-digest", "2026-12-27T00:00:01Z"),
            )
        }.isFailure
        assertTrue("Operation IDs must remain unique after an upgrade.", duplicateReceiptRejected)

        val fuelEntry = org.json.JSONObject()
            .put("id", "fuel-idempotency-test")
            .put("fuelType", "cng")
            .put("quantityKg", 5.0)
            .put("pricePerKg", 80.0)
            .put("totalAmount", 400.0)
            .put("odometerKm", 12001.0)
            .put("partialTankFill", false)
            .put("eventAt", "2026-12-25T09:00:00Z")
            .put("recordedAt", "2026-12-25T09:00:01Z")
        val firstReceipt = upgradedDatabase.saveFuelEntry(fuelEntry, "fuel-operation-id")
        val retryReceipt = upgradedDatabase.saveFuelEntry(fuelEntry, "fuel-operation-id")
        assertEquals("committed", firstReceipt.getString("outcome"))
        assertEquals("already-committed", retryReceipt.getString("outcome"))
        assertEquals(1, upgradedDatabase.getAllFuelEntries().count {
            it.getString("id") == "fuel-idempotency-test"
        })

        val changedPayloadRejected = runCatching {
            fuelEntry.put("totalAmount", 450.0)
            upgradedDatabase.saveFuelEntry(fuelEntry, "fuel-operation-id")
        }.isFailure
        assertTrue("Reusing an operation ID with a different payload must be rejected.", changedPayloadRejected)

        upgradedDatabase.close()
        context.deleteDatabase(databaseName)
    }
}

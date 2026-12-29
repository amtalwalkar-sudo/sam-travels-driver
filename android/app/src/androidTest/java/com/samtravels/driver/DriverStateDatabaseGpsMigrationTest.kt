package com.samtravels.driver

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateDatabaseGpsMigrationTest {
    @Test
    fun freshDatabaseCreatesEveryOperationalTableAndIdempotencyReceipts() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val databaseName = "sam-travels-driver.db"
        context.deleteDatabase(databaseName)

        val database = DriverStateDatabase(context)
        try {
            val requiredTables = setOf(
                "shifts",
                "trips",
                "cancellations",
                "fuel_entries",
                "corrections",
                "operations",
            )
            val actualTables = database.writableDatabase.rawQuery(
                "SELECT name FROM sqlite_master WHERE type = 'table'",
                null,
            ).use { cursor ->
                buildSet {
                    while (cursor.moveToNext()) add(cursor.getString(0))
                }
            }
            assertTrue(
                "A fresh install must create all operational tables before accepting writes.",
                actualTables.containsAll(requiredTables),
            )

            val operationColumns = database.writableDatabase.rawQuery(
                "PRAGMA table_info(operations)",
                null,
            ).use { cursor ->
                buildSet {
                    val nameIndex = cursor.getColumnIndexOrThrow("name")
                    while (cursor.moveToNext()) add(cursor.getString(nameIndex))
                }
            }
            assertTrue(
                "The operation receipt schema must be complete on first launch.",
                operationColumns.containsAll(setOf("operation_id", "payload_sha256", "committed_at")),
            )

            val fuelColumns = database.writableDatabase.rawQuery(
                "PRAGMA table_info(fuel_entries)",
                null,
            ).use { cursor ->
                buildSet {
                    val nameIndex = cursor.getColumnIndexOrThrow("name")
                    while (cursor.moveToNext()) add(cursor.getString(nameIndex))
                }
            }
            assertTrue(
                "Fresh databases must persist the complete optional GPS snapshot.",
                fuelColumns.contains("location_snapshot_json"),
            )

            val fuelEntry = JSONObject()
                .put("id", "fuel-idempotency-test")
                .put("fuelType", "cng")
                .put("quantityKg", 5.0)
                .put("pricePerKg", 80.0)
                .put("totalAmount", 400.0)
                .put("odometerKm", 12001.0)
                .put("partialTankFill", false)
                .put("eventAt", "2026-12-25T14:30:00.000+05:30")
                .put("recordedAt", "2026-12-25T14:30:01.000+05:30")

            val firstReceipt = database.saveFuelEntry(fuelEntry, "fuel-operation-id")
            val retryReceipt = database.saveFuelEntry(fuelEntry, "fuel-operation-id")
            assertEquals("committed", firstReceipt.getString("outcome"))
            assertEquals("already-committed", retryReceipt.getString("outcome"))
            assertEquals(
                "An idempotent retry must not duplicate the fuel entry.",
                1,
                database.getAllFuelEntries().count {
                    it.getString("id") == "fuel-idempotency-test"
                },
            )

            val changedPayloadRejected = runCatching {
                fuelEntry.put("totalAmount", 450.0)
                database.saveFuelEntry(fuelEntry, "fuel-operation-id")
            }.isFailure
            assertTrue(
                "Reusing an operation ID with a different payload must be rejected.",
                changedPayloadRejected,
            )
        } finally {
            database.close()
            context.deleteDatabase(databaseName)
        }
    }
}

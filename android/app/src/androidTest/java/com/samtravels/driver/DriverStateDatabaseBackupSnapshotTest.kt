package com.samtravels.driver

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class DriverStateDatabaseBackupSnapshotTest {
    @Test
    fun exportsEverySqliteDatasetFromOneCommittedSnapshotIncludingOperationReceipts() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase("sam-travels-driver.db")
        val database = DriverStateDatabase(context)
        try {
            val startedAt = "2026-12-29T08:00:00.000+05:30"
            database.saveShift(
                JSONObject()
                    .put("id", "backup-snapshot-shift")
                    .put("startedAt", startedAt)
                    .put("startOdometerKm", 12000.0)
                    .put("endedAt", JSONObject.NULL)
                    .put("endOdometerKm", JSONObject.NULL)
                    .put("status", "active")
                    .put("driverState", "idle")
                    .put("stateEnteredAt", startedAt)
                    .put("pickupLegStartedAt", startedAt)
                    .put("pickupLocation", JSONObject.NULL)
                    .put("pickupArrivalLocation", JSONObject.NULL)
                    .put("startLocation", JSONObject.NULL)
                    .put("endLocation", JSONObject.NULL)
                    .put("activeTripId", JSONObject.NULL),
                "backup-snapshot-shift-operation",
            )

            val snapshot = database.captureBackupDatasets()
            val expected = listOf(
                "shifts",
                "trips",
                "cancellations",
                "fuel-entries",
                "corrections",
                "operations",
            )
            assertEquals(expected.toSet(), snapshot.keys().asSequence().toSet())
            expected.forEach { id ->
                val dataset = snapshot.getJSONObject(id)
                assertEquals(1, dataset.getInt("schemaVersion"))
                assertNotNull(dataset.getJSONArray("records"))
            }
            assertEquals(
                "backup-snapshot-shift",
                snapshot.getJSONObject("shifts").getJSONArray("records")
                    .getJSONObject(0).getString("id"),
            )
            val receipts = snapshot.getJSONObject("operations").getJSONArray("records")
            assertEquals(1, receipts.length())
            assertEquals(
                "backup-snapshot-shift-operation",
                receipts.getJSONObject(0).getString("operationId"),
            )
            assertNotNull(receipts.getJSONObject(0).getString("payloadSha256"))
        } finally {
            database.close()
            context.deleteDatabase("sam-travels-driver.db")
        }
    }

    @Test
    fun exportsNativeAtomicFileDraftsWithoutClearingThem() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val database = DriverStateDatabase(context)
        val fareFile = android.util.AtomicFile(context.filesDir.resolve("driver-fare-drafts.json"))
        val cancellationFile = android.util.AtomicFile(context.filesDir.resolve("driver-cancellation-drafts.json"))
        fareFile.delete()
        cancellationFile.delete()
        try {
            OverlayDraftStore(
                context,
                "fare",
                JSONObject().put("id", "backup-draft-shift").put("activeTripId", "backup-draft-trip"),
                database,
            ).persist("""{"fareAmount":"456","tollAmount":"12","parkingAmount":"0"}""")
            OverlayDraftStore(
                context,
                "cancellation",
                JSONObject().put("id", "backup-draft-shift")
                    .put("pickupLegStartedAt", "2026-12-29T08:15:00.000+05:30"),
                database,
            ).persist("""{"cancellationType":"passenger","feeAmount":"0"}""")

            val records = OverlayDraftStore.captureBackupDrafts(context)
            assertEquals(2, records.length())
            val fareRecord = (0 until records.length())
                .map(records::getJSONObject)
                .single { it.getString("key") == "sam-travels:fare-draft:backup-draft-shift:backup-draft-trip" }
            val cancellationRecord = (0 until records.length())
                .map(records::getJSONObject)
                .single { it.getString("key") == "sam-travels:cancellation-draft:backup-draft-shift:2026-12-29T08:15:00.000+05:30" }
            assertEquals(
                "456",
                JSONObject(fareRecord.getString("value")).getString("fareAmount"),
            )
            assertEquals(
                "passenger",
                JSONObject(cancellationRecord.getString("value"))
                    .getString("cancellationType"),
            )
            assertEquals("456", JSONObject(fareFile.baseFile.readText())
                .getJSONObject("draft:backup-draft-shift:backup-draft-trip")
                .getString("fareAmount"))
        } finally {
            database.close()
            fareFile.delete()
            cancellationFile.delete()
        }
    }
}

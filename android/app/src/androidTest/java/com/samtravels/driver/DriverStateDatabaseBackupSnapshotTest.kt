package com.samtravels.driver

import android.content.Intent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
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

    @Test
    fun restoresPortableDatasetsAndOperationReceiptsInOneSqliteTransaction() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase("sam-travels-driver.db")
        val database = DriverStateDatabase(context)
        try {
            val startedAt = "2026-12-29T08:00:00.000+05:30"
            fun shift(id: String) = JSONObject()
                .put("id", id)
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
                .put("activeTripId", JSONObject.NULL)
            database.saveShift(shift("old-shift"), "old-shift-operation")

            fun dataset(records: JSONArray) = JSONObject()
                .put("schemaVersion", 1)
                .put("records", records)
            val datasets = JSONObject()
                .put("shifts", dataset(JSONArray().put(shift("restored-shift"))))
                .put("trips", dataset(JSONArray()))
                .put("cancellations", dataset(JSONArray()))
                .put("fuel-entries", dataset(JSONArray()))
                .put("corrections", dataset(JSONArray()))
                .put(
                    "operations",
                    dataset(
                        JSONArray().put(
                            JSONObject()
                                .put("operationId", "restored-operation")
                                .put("payloadSha256", "a".repeat(64))
                                .put("committedAt", startedAt),
                        ),
                    ),
                )
                .put("recoverable-drafts", dataset(JSONArray()))
                .put("pending-commands", dataset(JSONArray()))

            database.replaceBackupDatasets(datasets) { {} }

            val restored = database.captureBackupDatasets()
            val shifts = restored.getJSONObject("shifts").getJSONArray("records")
            assertEquals(1, shifts.length())
            assertEquals("restored-shift", shifts.getJSONObject(0).getString("id"))
            val receipts = restored.getJSONObject("operations").getJSONArray("records")
            assertEquals(1, receipts.length())
            assertEquals(
                "restored-operation",
                receipts.getJSONObject(0).getString("operationId"),
            )
        } finally {
            database.close()
            context.deleteDatabase("sam-travels-driver.db")
        }
    }

    @Test
    fun invalidRestoreRollsBackAllSqliteDatasetDeletes() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase("sam-travels-driver.db")
        val database = DriverStateDatabase(context)
        try {
            val startedAt = "2026-12-29T08:00:00.000+05:30"
            database.saveShift(
                JSONObject()
                    .put("id", "preserved-shift")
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
                "preserved-operation",
            )
            val before = database.captureBackupDatasets()
            fun dataset(records: JSONArray) = JSONObject()
                .put("schemaVersion", 1)
                .put("records", records)
            val invalid = JSONObject()
                .put("shifts", dataset(JSONArray().put(JSONObject().put("id", "invalid"))))
                .put("trips", dataset(JSONArray()))
                .put("cancellations", dataset(JSONArray()))
                .put("fuel-entries", dataset(JSONArray()))
                .put("corrections", dataset(JSONArray()))
                .put("operations", dataset(JSONArray()))
                .put("recoverable-drafts", dataset(JSONArray()))
                .put("pending-commands", dataset(JSONArray()))

            var rejected = false
            try {
                database.replaceBackupDatasets(invalid) { {} }
            } catch (_: Exception) {
                rejected = true
            }

            assertEquals(true, rejected)
            assertEquals(before.toString(), database.captureBackupDatasets().toString())
        } finally {
            database.close()
            context.deleteDatabase("sam-travels-driver.db")
        }
    }

    @Test
    fun nativeDraftRestoreReturnsACompensatingRollback() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val fareFile = android.util.AtomicFile(context.filesDir.resolve("driver-fare-drafts.json"))
        val cancellationFile = android.util.AtomicFile(context.filesDir.resolve("driver-cancellation-drafts.json"))
        fareFile.delete()
        cancellationFile.delete()
        val records = JSONArray().put(
            JSONObject()
                .put(
                    "key",
                    "sam-travels:fare-draft:restored-shift:restored-trip",
                )
                .put(
                    "value",
                    JSONObject().put("fareAmount", "321").toString(),
                ),
        )

        val rollback = OverlayDraftStore.replaceBackupDrafts(context, records)
        try {
            val captured = OverlayDraftStore.captureBackupDrafts(context)
            assertEquals(1, captured.length())
            assertEquals(
                "sam-travels:fare-draft:restored-shift:restored-trip",
                captured.getJSONObject(0).getString("key"),
            )
        } finally {
            rollback()
            fareFile.delete()
            cancellationFile.delete()
        }
        assertEquals(0, OverlayDraftStore.captureBackupDrafts(context).length())
    }

    @Test
    fun restoreJournalSurvivesRecreationAndRecordsRollbackState() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val journalFile = android.util.AtomicFile(
            context.filesDir.resolve("driver-restore-recovery.json"),
        )
        journalFile.delete()
        val safety = JSONObject()
            .put("shifts", JSONObject().put("schemaVersion", 1).put("records", JSONArray()))
            .put("recoverable-drafts", JSONObject().put("schemaVersion", 1).put("records", JSONArray()))
        val incoming = JSONObject()
            .put("shifts", JSONObject().put("schemaVersion", 1).put("records", JSONArray().put(JSONObject().put("id", "incoming"))))

        RestoreRecoveryJournal(context).begin(safety, incoming)

        val restarted = RestoreRecoveryJournal(context)
        val applying = restarted.read()
        assertNotNull(applying)
        assertEquals("applying", applying!!.getString("state"))
        assertEquals(safety.toString(), applying.getJSONObject("safety").toString())
        assertEquals(incoming.toString(), applying.getJSONObject("incoming").toString())

        restarted.markRolledBack()
        assertEquals(
            "rolled-back",
            RestoreRecoveryJournal(context).read()!!.getString("state"),
        )
        restarted.clear()
        assertEquals(null, RestoreRecoveryJournal(context).read())

        val committedJournal = RestoreRecoveryJournal(context)
        committedJournal.begin(safety, incoming)
        committedJournal.commit()
        assertEquals(
            "committed",
            RestoreRecoveryJournal(context).read()!!.getString("state"),
        )
        committedJournal.clear()
        assertEquals(null, RestoreRecoveryJournal(context).read())
        journalFile.delete()
    }



    @Test
    fun interruptedNativeRestoreIsRolledBackByARecreatedDatabase() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        context.stopService(Intent(context, DriverOverlayService::class.java))
        context.deleteDatabase("sam-travels-driver.db")
        val journalFile = android.util.AtomicFile(
            context.filesDir.resolve("driver-restore-recovery.json"),
        )
        val fareFile = android.util.AtomicFile(
            context.filesDir.resolve("driver-fare-drafts.json"),
        )
        val cancellationFile = android.util.AtomicFile(
            context.filesDir.resolve("driver-cancellation-drafts.json"),
        )
        journalFile.delete()
        fareFile.delete()
        cancellationFile.delete()
        var database: DriverStateDatabase? = DriverStateDatabase(context)
        try {
            val startedAt = "2026-12-29T08:00:00.000+05:30"
            fun shift(id: String) = JSONObject()
                .put("id", id)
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
                .put("activeTripId", JSONObject.NULL)
            fun dataset(records: JSONArray) = JSONObject()
                .put("schemaVersion", 1)
                .put("records", records)

            val activeDatabase = database!!
            OverlayDraftStore(
                context,
                "fare",
                JSONObject().put("id", "safety-shift").put("activeTripId", "safety-trip"),
                activeDatabase,
            ).persist("""{"fareAmount":"78","tollAmount":"2","parkingAmount":"0"}""")
            val safety = OverlayDraftStore.captureBackupSnapshot(context) {
                activeDatabase.saveShift(shift("safety-shift"), "safety-operation")
                activeDatabase.captureBackupDatasets()
            }.put("pending-commands", dataset(JSONArray()))
            val incoming = JSONObject(safety.toString())
                .put("shifts", dataset(JSONArray().put(shift("incoming-shift"))))
                .put("recoverable-drafts", dataset(JSONArray()))

            val journal = RestoreRecoveryJournal(context)
            journal.begin(safety, incoming)
            activeDatabase.replaceBackupDatasets(incoming) {
                OverlayDraftStore.replaceBackupDrafts(
                    context,
                    incoming.getJSONObject("recoverable-drafts").getJSONArray("records"),
                )
            }
            assertEquals(
                "incoming-shift",
                activeDatabase.getAllShifts().single().getString("id"),
            )
            assertEquals(0, OverlayDraftStore.captureBackupDrafts(context).length())

            activeDatabase.close()
            database = DriverStateDatabase(context)
            val restartedDatabase = database!!
            val pending = RestoreRecoveryJournal(context).read()!!
            assertEquals("applying", pending.getString("state"))
            val durableSafety = pending.getJSONObject("safety")
            val incomingRecords = pending.getJSONObject("incoming")
                .getJSONObject("shifts").getJSONArray("records")
            assertEquals(1, incomingRecords.length())
            assertEquals("incoming-shift", incomingRecords.getJSONObject(0).getString("id"))
            assertEquals(
                "safety-operation",
                pending.getJSONObject("incoming").getJSONObject("operations")
                    .getJSONArray("records").getJSONObject(0).getString("operationId"),
            )
            restartedDatabase.replaceBackupDatasets(durableSafety) {
                OverlayDraftStore.replaceBackupDrafts(
                    context,
                    durableSafety.getJSONObject("recoverable-drafts").getJSONArray("records"),
                )
            }
            RestoreRecoveryJournal(context).markRolledBack()

            assertEquals(
                "safety-shift",
                restartedDatabase.getAllShifts().single().getString("id"),
            )
            assertEquals(
                "safety-operation",
                restartedDatabase.captureBackupDatasets()
                    .getJSONObject("operations").getJSONArray("records")
                    .getJSONObject(0).getString("operationId"),
            )
            val restoredDrafts = OverlayDraftStore.captureBackupDrafts(context)
            assertEquals(1, restoredDrafts.length())
            assertEquals(
                "78",
                JSONObject(restoredDrafts.getJSONObject(0).getString("value"))
                    .getString("fareAmount"),
            )
            assertEquals(
                "rolled-back",
                RestoreRecoveryJournal(context).read()!!.getString("state"),
            )
        } finally {
            database?.close()
            RestoreRecoveryJournal(context).clear()
            journalFile.delete()
            fareFile.delete()
            cancellationFile.delete()
            context.deleteDatabase("sam-travels-driver.db")
        }
    }


}

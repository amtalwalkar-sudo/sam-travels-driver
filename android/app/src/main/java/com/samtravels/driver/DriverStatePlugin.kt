package com.samtravels.driver

import android.content.Intent
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject

/** Narrow bridge to the one native driver-state database. */
@CapacitorPlugin(name = "DriverState")
class DriverStatePlugin : Plugin() {
    private lateinit var database: DriverStateDatabase
    private lateinit var restoreJournal: RestoreRecoveryJournal
    private var startupRecoveryFailure: Exception? = null

    override fun load() {
        database = DriverStateDatabase(context.applicationContext)
        restoreJournal = RestoreRecoveryJournal(context.applicationContext)
        try {
            val pending = restoreJournal.read()
            if (pending != null) {
                when (pending.optString("state")) {
                    "applying" -> {
                        val safety = pending.getJSONObject("safety")
                        replaceNativeDatasets(safety)
                        verifyNativeRecovery(safety)
                        restoreJournal.markRolledBack()
                    }
                    "committed", "rolled-back" -> Unit
                    else -> throw IllegalStateException("Restore journal is invalid; driver data is locked.")
                }
            }
        } catch (error: Exception) {
            startupRecoveryFailure = error
            LocalDiagnostics.record(context, "backup.restore_recovery.failed", error)
        }
    }

    @PluginMethod
    fun getPendingLocationSnapshots(call: PluginCall) {
        runSafely(call) {
            val limit = (call.getInt("limit") ?: 24).coerceIn(1, 100)
            val excluded = mutableSetOf<String>()
            call.getArray("excludeSnapshotIds")?.let { values ->
                for (index in 0 until values.length()) {
                    values.optString(index).takeIf { it.isNotBlank() && it != "null" }?.let(excluded::add)
                }
            }
            val snapshots = JSArray()
            database.getPendingLocationSnapshots(limit, excluded).forEach {
                snapshots.put(JSObject(it.toString()))
            }
            call.resolve(JSObject().put("snapshots", snapshots))
        }
    }

    @PluginMethod
    fun updateLocationSnapshotAddress(call: PluginCall) {
        runSafely(call) {
            val snapshotId = call.getString("snapshotId")?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("GPS snapshot ID is required.")
            val address = call.getObject("address")
                ?: throw IllegalArgumentException("Address payload is required.")
            val updated = database.updateLocationSnapshotAddress(
                snapshotId,
                JSONObject(address.toString()),
            )
            call.resolve(JSObject().put("updated", updated))
        }
    }

    @PluginMethod
    fun updateLocationSnapshotStatus(call: PluginCall) {
        runSafely(call) {
            val snapshotId = call.getString("snapshotId")?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("GPS snapshot ID is required.")
            val status = call.getString("status")
                ?.takeIf { it == "not-found" || it == "invalid" }
                ?: throw IllegalArgumentException("GPS snapshot status is invalid.")
            val updated = database.updateLocationSnapshotStatus(snapshotId, status)
            call.resolve(JSObject().put("updated", updated))
        }
    }

    @PluginMethod
    fun getActiveShift(call: PluginCall) {
        runSafely(call) {
            val result = JSObject()
            val shift = database.getActiveShift()
            if (shift == null) result.put("shift", JSObject.NULL)
            else result.put("shift", JSObject(shift.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getLatestCompletedShift(call: PluginCall) {
        runSafely(call) {
            val result = JSObject()
            val shift = database.getLatestCompletedShift()
            if (shift == null) result.put("shift", JSObject.NULL)
            else result.put("shift", JSObject(shift.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getShiftById(call: PluginCall) {
        runSafely(call) {
            val id = call.getString("id")?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Shift ID is required.")
            val result = JSObject()
            val shift = database.getShiftById(id)
            if (shift == null) result.put("shift", JSObject.NULL)
            else result.put("shift", JSObject(shift.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getTripById(call: PluginCall) {
        runSafely(call) {
            val id = call.getString("id")?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Trip ID is required.")
            val result = JSObject()
            val trip = database.getTripById(id)
            if (trip == null) result.put("trip", JSObject.NULL)
            else result.put("trip", JSObject(trip.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun getCancellationById(call: PluginCall) {
        runSafely(call) {
            val id = call.getString("id")?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("Cancellation ID is required.")
            val cancellation = database.getCancellationById(id)
            val result = JSObject()
            if (cancellation == null) result.put("cancellation", JSObject.NULL) else result.put("cancellation", JSObject(cancellation.toString()))
            call.resolve(result)
        }
    }


    @PluginMethod
    fun getAllShifts(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllShifts().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("shifts", values))
        }
    }

    @PluginMethod
    fun getAllTrips(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllTrips().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("trips", values))
        }
    }

    @PluginMethod
    fun getAllCancellations(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllCancellations().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("cancellations", values))
        }
    }

    @PluginMethod
    fun getAllFuelEntries(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllFuelEntries().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("entries", values))
        }
    }

    @PluginMethod
    fun getAllCorrections(call: PluginCall) {
        runSafely(call) {
            val values = JSArray()
            database.getAllCorrections().forEach { values.put(JSObject(it.toString())) }
            call.resolve(JSObject().put("corrections", values))
        }
    }

    @PluginMethod
    fun getLatestFuelEntry(call: PluginCall) {
        runSafely(call) {
            val entry = database.getLatestFuelEntry()
            val result = JSObject()
            if (entry == null) result.put("entry", JSObject.NULL)
            else result.put("entry", JSObject(entry.toString()))
            call.resolve(result)
        }
    }

    @PluginMethod
    fun saveCorrection(call: PluginCall) {
        runSafely(call) {
            val correction = call.getObject("correction")
                ?: throw IllegalArgumentException("Correction payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveCorrection(
                JSONObject(correction.toString()),
                operationId,
            )
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "correction"))
        }
    }

    @PluginMethod
    fun saveFuelEntry(call: PluginCall) {
        runSafely(call) {
            val entry = call.getObject("entry")
                ?: throw IllegalArgumentException("Fuel entry payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveFuelEntry(
                JSONObject(entry.toString()),
                operationId,
            )
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "fuel"))
        }
    }

    @PluginMethod
    fun saveCancellationTransition(call: PluginCall) {
        runSafely(call) {
            val shift = call.getObject("shift") ?: throw IllegalArgumentException("Shift payload is required.")
            val cancellation = call.getObject("cancellation") ?: throw IllegalArgumentException("Cancellation payload is required.")
            val operationId = call.getString("operationId")?.takeIf { it.isNotBlank() } ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveCancellationTransition(JSONObject(shift.toString()), JSONObject(cancellation.toString()), operationId)
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "cancellation"))
        }
    }

    @PluginMethod
    fun saveShift(call: PluginCall) {
        runSafely(call) {
            val shift = call.getObject("shift")
                ?: throw IllegalArgumentException("Shift payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveShift(JSONObject(shift.toString()), operationId)
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "shift"))
        }
    }

    @PluginMethod
    fun saveTripTransition(call: PluginCall) {
        runSafely(call) {
            val shift = call.getObject("shift")
                ?: throw IllegalArgumentException("Shift payload is required.")
            val trip = call.getObject("trip")
                ?: throw IllegalArgumentException("Trip payload is required.")
            val operationId = call.getString("operationId")
                ?.takeIf { it.isNotBlank() }
                ?: throw IllegalArgumentException("Operation ID is required.")
            val receipt = database.saveTripTransition(
                JSONObject(shift.toString()),
                JSONObject(trip.toString()),
                operationId,
            )
            call.resolve(JSObject().put("receipt", JSObject(receipt.toString())))
            notifyListeners("driverStateChanged", JSObject().put("entity", "trip"))
        }
    }

    // Snapshot export is intentionally local-only; provider credentials never enter this bridge.
    @PluginMethod
    fun exportBackupSnapshot(call: PluginCall) {
        runSafely(call) {
            // AtomicFile writes are independently atomic. Comparing the complete
            // draft inventory before and after the SQLite read rejects a mixed
            // snapshot if an overlay draft changes while SQLite is being read.
            val datasets = OverlayDraftStore.captureBackupSnapshot(context) {
                database.captureBackupDatasets()
            }
            call.resolve(JSObject().put("datasets", JSObject(datasets.toString())))
        }
    }

    @PluginMethod
    fun restoreBackupSnapshot(call: PluginCall) {
        runSafely(call) {
            val datasets = call.getObject("datasets")
                ?: throw IllegalArgumentException("Backup datasets are required.")
            val jsonDatasets = JSONObject(datasets.toString())
            val suppliedSafety = call.getObject("safetyDatasets")
            val safety = if (suppliedSafety != null) {
                JSONObject(suppliedSafety.toString())
            } else {
                OverlayDraftStore.captureBackupSnapshot(context) {
                    database.captureBackupDatasets()
                }.put(
                    "pending-commands",
                    JSONObject().put("schemaVersion", 1).put("records", org.json.JSONArray()),
                )
            }
            check(restoreJournal.read() == null) {
                "A previous restore must be recovered before another restore can start."
            }
            restoreJournal.begin(safety, jsonDatasets)
            replaceNativeDatasets(jsonDatasets)
            call.resolve(JSObject().put("restored", true))
            notifyListeners("driverStateChanged", JSObject().put("entity", "restore"))
        }
    }

    @PluginMethod
    fun getBackupRestoreState(call: PluginCall) {
        runSafely(call) {
            val journal = restoreJournal.read()
            val result = JSObject().put(
                "state",
                journal?.optString("state") ?: JSObject.NULL,
            )
            journal?.optJSONObject("safety")?.let {
                result.put("safetyDatasets", JSObject(it.toString()))
            }
            journal?.optJSONObject("incoming")?.let {
                result.put("incomingDatasets", JSObject(it.toString()))
            }
            call.resolve(result)
        }
    }

    @PluginMethod
    fun commitBackupRestore(call: PluginCall) {
        runSafely(call) {
            restoreJournal.commit()
            call.resolve(JSObject().put("committed", true))
        }
    }

    @PluginMethod
    fun rollbackBackupRestore(call: PluginCall) {
        runSafely(call) {
            val pending = restoreJournal.read()
                ?: throw IllegalStateException("No pending restore journal exists.")
            try {
                replaceNativeDatasets(pending.getJSONObject("safety"))
                verifyNativeRecovery(pending.getJSONObject("safety"))
                restoreJournal.markRolledBack()
                call.resolve(JSObject().put("rolledBack", true))
            } catch (error: Exception) {
                startupRecoveryFailure = error
                throw error
            }
        }
    }

    @PluginMethod
    fun clearBackupRestoreJournal(call: PluginCall) {
        runSafely(call) {
            restoreJournal.clear()
            call.resolve(JSObject().put("cleared", true))
        }
    }

    private fun verifyNativeRecovery(expected: JSONObject) {
        val actual = OverlayDraftStore.captureBackupSnapshot(context) {
            database.captureBackupDatasets()
        }
        val nativeDatasetIds = listOf(
            "shifts",
            "trips",
            "cancellations",
            "fuel-entries",
            "corrections",
            "operations",
            "recoverable-drafts",
        )
        nativeDatasetIds.forEach { id ->
            val expectedDataset = expected.getJSONObject(id)
            val actualDataset = actual.getJSONObject(id)
            check(expectedDataset.getInt("schemaVersion") == actualDataset.getInt("schemaVersion")) {
                "Native restore recovery schema verification failed: $id"
            }
            val expectedRecords = canonicalNativeRecords(
                expectedDataset.getJSONArray("records"),
            )
            val actualRecords = canonicalNativeRecords(
                actualDataset.getJSONArray("records"),
            )
            check(expectedRecords == actualRecords) {
                "Native restore recovery verification failed: $id"
            }
        }
    }

    private fun canonicalNativeRecords(records: org.json.JSONArray): List<String> =
        (0 until records.length()).map { index ->
            val record = org.json.JSONObject(records.getJSONObject(index).toString())
            if (record.has("value") && !record.isNull("value")) {
                val raw = record.optString("value")
                record.put("value", org.json.JSONObject(raw))
            }
            canonicalNativeJson(record)
        }.sorted()

    private fun canonicalNativeJson(value: Any?): String = when (value) {
        is org.json.JSONObject -> value.keys().asSequence().toList().sorted().joinToString(
            prefix = "{",
            postfix = "}",
        ) { key ->
            org.json.JSONObject.quote(key) + ":" + canonicalNativeJson(value.get(key))
        }
        is org.json.JSONArray -> (0 until value.length()).joinToString(
            prefix = "[",
            postfix = "]",
        ) { index -> canonicalNativeJson(value.get(index)) }
        org.json.JSONObject.NULL -> "null"
        is String -> org.json.JSONObject.quote(value)
        else -> value.toString()
    }

    private fun replaceNativeDatasets(datasets: JSONObject) {
        database.replaceBackupDatasets(datasets) {
            OverlayDraftStore.replaceBackupDrafts(
                context,
                datasets.getJSONObject("recoverable-drafts").getJSONArray("records"),
            )
        }
    }

    @PluginMethod
    fun shareDiagnostics(call: PluginCall) {
        runSafely(call) {
            val databaseHealth = try {
                database.getHealthSummary()
            } catch (error: Exception) {
                LocalDiagnostics.record(context, "database.health_check.failed", error)
                "unavailable (${error.javaClass.simpleName})"
            }
            val report = LocalDiagnostics.createReport(context, databaseHealth)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, "Sam Travels diagnostic report")
                putExtra(Intent.EXTRA_TEXT, report)
            }
            activity.startActivity(Intent.createChooser(intent, "Share Sam Travels diagnostics"))
            call.resolve()
        }
    }

    private inline fun runSafely(call: PluginCall, action: () -> Unit) {
        try {
            startupRecoveryFailure?.let {
                throw IllegalStateException("Driver data is locked because restore recovery failed.", it)
            }
            action()
        } catch (error: Exception) {
            LocalDiagnostics.record(context, "native.persistence.command.failed", error)
            call.reject(error.message ?: "Local persistence failed.", "PERSISTENCE_FAILED", error)
        }
    }
}

package com.samtravels.driver

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import org.json.JSONArray
import org.json.JSONObject

/** Shared lock used by draft writes and backup capture across store instances. */
private object OverlayDraftStoreLock

/**
 * Owns only the durable fare/cancellation draft lifecycle for the overlay.
 * It never submits business operations or owns the SQLite transaction.
 *
 * AtomicFile is used because the overlay service can be recreated independently
 * of the Activity/instrumentation processes. The first read also migrates legacy
 * v16 SharedPreferences drafts, writing the new file before clearing old keys.
 * Every restore reads the app-private file from disk.
 */
internal class OverlayDraftStore(
    private val context: Context,
    private val formType: String,
    shift: JSONObject,
    private val database: DriverStateDatabase,
) {
    private val draftFile = AtomicFile(
        File(
            context.filesDir,
            if (formType == "fare") "driver-fare-drafts.json"
            else "driver-cancellation-drafts.json",
        ),
    )
    private val activeTripId = shift.optString("activeTripId", "")
    private val arrivedAt = shift.optString("stateEnteredAt", "")
    private val draftKey: String = when (formType) {
        "fare" -> "draft:${shift.optString("id", "unknown")}:${shift.optString("activeTripId", "unknown")}"
        "cancellation" -> "draft:${shift.optString("id", "unknown")}:${shift.optString("pickupLegStartedAt", "unknown")}"
        else -> throw IllegalArgumentException("Unsupported overlay form type.")
    }

    fun restoreInitialState(): JSONObject {
        val initial = JSONObject().put("formType", formType)
        val savedDraft = readDrafts().optJSONObject(draftKey) ?: JSONObject()
        if (formType == "fare") {
            initial
                .put("fareAmount", savedDraft.optString("fareAmount", ""))
                .put("tollAmount", savedDraft.optString("tollAmount", ""))
                .put("parkingAmount", savedDraft.optString("parkingAmount", ""))
            if (activeTripId.isNotBlank() && activeTripId != "null" && activeTripId != "unknown") {
                database.getTripById(activeTripId)?.optString("endedAt")?.takeIf { it.isNotBlank() }?.let {
                    initial.put("tripEndedAt", it)
                }
            }
        } else {
            initial
                .put("cancellationType", savedDraft.optString("cancellationType", ""))
                .put("feeAmount", savedDraft.optString("feeAmount", ""))
                .put("arrivedAt", arrivedAt)
        }
        return initial
    }

    fun persist(value: String) = synchronized(OverlayDraftStoreLock) {
        val draft = JSONObject(value)
        val drafts = readDrafts()
        val savedDraft = JSONObject()
        if (formType == "fare") {
            savedDraft
                .put("fareAmount", draft.optString("fareAmount", ""))
                .put("tollAmount", draft.optString("tollAmount", ""))
                .put("parkingAmount", draft.optString("parkingAmount", ""))
        } else {
            savedDraft
                .put("cancellationType", draft.optString("cancellationType", ""))
                .put("feeAmount", draft.optString("feeAmount", ""))
        }
        drafts.put(draftKey, savedDraft)
        writeDrafts(drafts)
    }

    /** Called only after the engine has confirmed the business commit. */
    fun clearAfterCommit(): Boolean = synchronized(OverlayDraftStoreLock) {
        runCatching {
            val drafts = readDrafts()
            drafts.remove(draftKey)
            if (drafts.length() == 0) {
                draftFile.delete()
            } else {
                writeDrafts(drafts)
            }
            true
        }.getOrDefault(false)
    }

    private fun readDrafts(): JSONObject = synchronized(OverlayDraftStoreLock) {
        val drafts = try {
            draftFile.openRead().bufferedReader(Charsets.UTF_8).use { reader ->
                val content = reader.readText()
                if (content.isBlank()) JSONObject() else JSONObject(content)
            }
        } catch (_: FileNotFoundException) {
            JSONObject()
        }

        if (importLegacyDrafts(drafts)) {
            // Do not clear the v16 keys until the AtomicFile replacement is
            // complete. A failed write leaves the old values available.
            writeDrafts(drafts)
            val legacyPreferencesName = if (formType == "fare") {
                "driver-fare-drafts"
            } else {
                "driver-cancellation-drafts"
            }
            context.getSharedPreferences(legacyPreferencesName, Context.MODE_PRIVATE)
                .edit().clear().commit()
        }
        drafts
    }

    private fun importLegacyDrafts(drafts: JSONObject): Boolean {
        var importedAny = false

        fun importStore(
            preferencesName: String,
            fieldsBySuffix: Map<String, String>,
        ) {
            val preferences = context.getSharedPreferences(
                preferencesName,
                Context.MODE_PRIVATE,
            )
            preferences.all.forEach { (legacyKey, rawValue) ->
                val suffix = fieldsBySuffix.keys.firstOrNull { legacyKey.endsWith(":$it") }
                    ?: return@forEach
                val draftKey = legacyKey.removeSuffix(":$suffix")
                if (!draftKey.startsWith("draft:")) return@forEach

                val savedDraft = drafts.optJSONObject(draftKey) ?: JSONObject()
                val field = fieldsBySuffix.getValue(suffix)
                if (!savedDraft.has(field)) {
                    savedDraft.put(field, rawValue?.toString() ?: "")
                    drafts.put(draftKey, savedDraft)
                }
                importedAny = true
            }
        }

        if (formType == "fare") {
            importStore(
                "driver-fare-drafts",
                mapOf(
                    "fare" to "fareAmount",
                    "toll" to "tollAmount",
                    "parking" to "parkingAmount",
                ),
            )
        } else {
            importStore(
                "driver-cancellation-drafts",
                mapOf(
                    "type" to "cancellationType",
                    "fee" to "feeAmount",
                ),
            )
        }
        return importedAny
    }

    private fun writeDrafts(drafts: JSONObject) {
        val output: FileOutputStream = draftFile.startWrite()
        try {
            output.write(drafts.toString().toByteArray(Charsets.UTF_8))
            draftFile.finishWrite(output)
        } catch (error: Exception) {
            draftFile.failWrite(output)
            throw error
        }
    }
    companion object {
        /**
         * Captures both AtomicFile draft stores plus legacy preference values.
         * It deliberately does not migrate or clear legacy preferences.
         */
        fun captureBackupSnapshot(
            context: Context,
            captureSqlite: () -> JSONObject,
        ): JSONObject = synchronized(OverlayDraftStoreLock) {
            val drafts = captureBackupDrafts(context)
            val datasets = captureSqlite()
            datasets.put(
                "recoverable-drafts",
                JSONObject()
                    .put("schemaVersion", 1)
                    .put("records", drafts),
            )
            datasets
        }

        // Match the PWA's stable localStorage key/value envelope for portable restore.
        fun captureBackupDrafts(context: Context): JSONArray =
            synchronized(OverlayDraftStoreLock) {
                val draftsByKey = sortedMapOf<String, JSONObject>()

                fun readFile(name: String): JSONObject {
                    val file = AtomicFile(File(context.filesDir, name))
                    return try {
                        file.openRead().bufferedReader(Charsets.UTF_8).use { reader ->
                            val content = reader.readText()
                            if (content.isBlank()) JSONObject() else JSONObject(content)
                        }
                    } catch (_: FileNotFoundException) {
                        JSONObject()
                    }
                }

                fun addAtomicFile(name: String, draftType: String) {
                    val storedDrafts = readFile(name)
                    val keys = storedDrafts.keys()
                    while (keys.hasNext()) {
                        val draftKey = keys.next()
                        require(draftKey.startsWith("draft:")) {
                            "Unsupported native overlay draft key."
                        }
                        val value = storedDrafts.optJSONObject(draftKey)
                            ?: throw IllegalStateException("Native overlay draft is not an object.")
                        val localStorageKey =
                            "sam-travels:$draftType-draft:${draftKey.removePrefix("draft:")}"
                        draftsByKey[localStorageKey] = JSONObject(value.toString())
                    }
                }

                addAtomicFile("driver-fare-drafts.json", "fare")
                addAtomicFile("driver-cancellation-drafts.json", "cancellation")

                fun mergeLegacyPreferences(
                    preferencesName: String,
                    draftType: String,
                    fieldsBySuffix: Map<String, String>,
                ) {
                    context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE)
                        .all.toSortedMap()
                        .forEach { (legacyKey, rawValue) ->
                            val suffix = fieldsBySuffix.keys.firstOrNull {
                                legacyKey.endsWith(":$it")
                            } ?: return@forEach
                            val draftKey = legacyKey.removeSuffix(":$suffix")
                            if (!draftKey.startsWith("draft:")) return@forEach
                            val localStorageKey =
                                "sam-travels:$draftType-draft:${draftKey.removePrefix("draft:")}"
                            val value = draftsByKey.getOrPut(localStorageKey) { JSONObject() }
                            val field = fieldsBySuffix.getValue(suffix)
                            if (!value.has(field)) {
                                value.put(field, rawValue?.toString() ?: "")
                            }
                        }
                }

                mergeLegacyPreferences(
                    "driver-fare-drafts",
                    "fare",
                    mapOf(
                        "fare" to "fareAmount",
                        "toll" to "tollAmount",
                        "parking" to "parkingAmount",
                    ),
                )
                mergeLegacyPreferences(
                    "driver-cancellation-drafts",
                    "cancellation",
                    mapOf(
                        "type" to "cancellationType",
                        "fee" to "feeAmount",
                    ),
                )

                JSONArray().also { records ->
                    draftsByKey.forEach { (key, value) ->
                        records.put(
                            JSONObject()
                                .put("key", key)
                                .put("value", value.toString()),
                        )
                    }
                }
            }
    }
}

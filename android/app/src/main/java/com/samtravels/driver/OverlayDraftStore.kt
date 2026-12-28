package com.samtravels.driver

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import org.json.JSONObject

/**
 * Owns only the durable fare/cancellation draft lifecycle for the overlay.
 * It never submits business operations or owns the SQLite transaction.
 *
 * AtomicFile is used instead of SharedPreferences because the overlay service
 * can be recreated independently of the Activity/instrumentation processes.
 * Every restore reads the app-private file from disk; it does not depend on a
 * process-local SharedPreferences cache.
 */
internal class OverlayDraftStore(
    context: Context,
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

    fun persist(value: String) {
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
    fun clearAfterCommit(): Boolean {
        return runCatching {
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

    private fun readDrafts(): JSONObject {
        return try {
            draftFile.openRead().bufferedReader(Charsets.UTF_8).use { reader ->
                val content = reader.readText()
                if (content.isBlank()) JSONObject() else JSONObject(content)
            }
        } catch (_: FileNotFoundException) {
            JSONObject()
        }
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
}

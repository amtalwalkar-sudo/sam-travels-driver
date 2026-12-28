package com.samtravels.driver

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONObject

/**
 * Owns only the durable fare/cancellation draft lifecycle for the overlay.
 * It never submits business operations or owns the SQLite transaction.
 */
internal class OverlayDraftStore(
    context: Context,
    private val formType: String,
    shift: JSONObject,
    private val database: DriverStateDatabase,
) {
    private val preferences: SharedPreferences = context.getSharedPreferences(
        if (formType == "fare") "driver-fare-drafts" else "driver-cancellation-drafts",
        Context.MODE_PRIVATE,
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
        if (formType == "fare") {
            initial
                .put("fareAmount", preferences.getString("$draftKey:fare", "") ?: "")
                .put("tollAmount", preferences.getString("$draftKey:toll", "") ?: "")
                .put("parkingAmount", preferences.getString("$draftKey:parking", "") ?: "")
            if (activeTripId.isNotBlank() && activeTripId != "null" && activeTripId != "unknown") {
                database.getTripById(activeTripId)?.optString("endedAt")?.takeIf { it.isNotBlank() }?.let {
                    initial.put("tripEndedAt", it)
                }
            }
        } else {
            initial
                .put("cancellationType", preferences.getString("$draftKey:type", "") ?: "")
                .put("feeAmount", preferences.getString("$draftKey:fee", "") ?: "")
                .put("arrivedAt", arrivedAt)
        }
        return initial
    }

    fun persist(value: String) {
        val draft = JSONObject(value)
        val editor = preferences.edit()
        if (formType == "fare") {
            editor
                .putString("$draftKey:fare", draft.optString("fareAmount", ""))
                .putString("$draftKey:toll", draft.optString("tollAmount", ""))
                .putString("$draftKey:parking", draft.optString("parkingAmount", ""))
        } else {
            editor
                .putString("$draftKey:type", draft.optString("cancellationType", ""))
                .putString("$draftKey:fee", draft.optString("feeAmount", ""))
        }
        check(editor.commit()) { "Shared form draft could not be durably written." }
    }

    /** Called only after the engine has confirmed the business commit. */
    fun clearAfterCommit(): Boolean {
        val editor = preferences.edit()
        if (formType == "fare") {
            editor
                .remove("$draftKey:fare")
                .remove("$draftKey:toll")
                .remove("$draftKey:parking")
        } else {
            editor
                .remove("$draftKey:type")
                .remove("$draftKey:fee")
        }
        return editor.commit()
    }
}

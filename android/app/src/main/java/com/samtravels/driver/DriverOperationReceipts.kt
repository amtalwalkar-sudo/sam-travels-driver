package com.samtravels.driver

import android.content.ContentValues
import android.database.sqlite.SQLiteDatabase
import org.json.JSONArray
import org.json.JSONObject

/**
 * Operation receipt persistence shared by every business write.
 *
 * The caller supplies the active transaction connection: this helper never
 * opens a database or transaction of its own, so record and receipt writes
 * remain atomic on the same SQLite connection.
 */
internal object DriverOperationReceipts {
    fun priorReceipt(
        db: SQLiteDatabase,
        operationId: String,
        digest: String,
        legacyDigest: String,
    ): JSONObject? =
        db.rawQuery(
            "SELECT payload_sha256, committed_at FROM operations WHERE operation_id = ?",
            arrayOf(operationId),
        ).use { cursor ->
            if (!cursor.moveToFirst()) return@use null
            require(
                cursor.getString(0) == digest || cursor.getString(0) == legacyDigest,
            ) {
                "Operation ID was already used for a different command."
            }
            receipt(operationId, cursor.getString(1), "already-committed")
        }

    fun insert(
        db: SQLiteDatabase,
        operationId: String,
        digest: String,
        committedAt: String,
    ) {
        val operation = ContentValues().apply {
            put("operation_id", operationId)
            put("payload_sha256", digest)
            put("committed_at", committedAt)
        }
        check(db.insertOrThrow("operations", null, operation) != -1L)
    }

    fun receipt(operationId: String, committedAt: String, outcome: String): JSONObject =
        JSONObject()
            .put("operationId", operationId)
            .put("committedAt", committedAt)
            .put("outcome", outcome)

    fun canonicalJson(value: Any?): String = when (value) {
        null, JSONObject.NULL -> "null"
        is JSONObject -> value.keys().asSequence().toList().sorted().joinToString(
            prefix = "{", postfix = "}", separator = ",",
        ) { key -> JSONObject.quote(key) + ":" + canonicalJson(value.get(key)) }
        is JSONArray -> (0 until value.length()).joinToString(
            prefix = "[", postfix = "]", separator = ",",
        ) { index -> canonicalJson(value.get(index)) }
        is String -> JSONObject.quote(value)
        is Number -> JSONObject.numberToString(value)
        is Boolean -> value.toString()
        else -> JSONObject.quote(value.toString())
    }

    fun sha256(value: String): String = java.security.MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }
}

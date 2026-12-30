package com.samtravels.driver

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.io.FileOutputStream
import org.json.JSONObject

/**
 * Durable write-ahead record for native restore. The safety and incoming
 * datasets are written together before SQLite or AtomicFile draft mutation.
 * An applying record is rolled back on the next plugin start.
 */
internal class RestoreRecoveryJournal(context: Context) {
    private val file = AtomicFile(File(context.filesDir, "driver-restore-recovery.json"))

    @Synchronized
    fun read(): JSONObject? = try {
        file.openRead().bufferedReader(Charsets.UTF_8).use { reader ->
            val content = reader.readText()
            if (content.isBlank()) null else JSONObject(content)
        }
    } catch (_: FileNotFoundException) {
        null
    }

    @Synchronized
    fun begin(safety: JSONObject, incoming: JSONObject) {
        write(
            JSONObject()
                .put("version", 1)
                .put("state", "applying")
                .put("safety", JSONObject(safety.toString()))
                .put("incoming", JSONObject(incoming.toString()))
                .put("updatedAt", System.currentTimeMillis()),
        )
    }

    @Synchronized
    fun commit() {
        val current = read() ?: throw IllegalStateException("Restore journal disappeared before commit.")
        check(current.optInt("version") == 1 && current.optString("state") == "applying") {
            "Restore journal cannot transition to committed."
        }
        current.put("state", "committed")
        current.put("updatedAt", System.currentTimeMillis())
        write(current)
    }

    @Synchronized
    fun markRolledBack() {
        val current = read() ?: throw IllegalStateException("Restore journal disappeared during rollback.")
        current.put("state", "rolled-back")
        current.put("updatedAt", System.currentTimeMillis())
        write(current)
    }

    @Synchronized
    fun clear() {
        file.delete()
    }

    private fun write(value: JSONObject) {
        val output: FileOutputStream = file.startWrite()
        try {
            output.write(value.toString().toByteArray(Charsets.UTF_8))
            output.fd.sync()
            file.finishWrite(output)
        } catch (error: Exception) {
            file.failWrite(output)
            throw error
        }
    }
}

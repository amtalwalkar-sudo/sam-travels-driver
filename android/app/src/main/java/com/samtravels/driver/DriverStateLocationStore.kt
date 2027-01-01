package com.samtravels.driver

import android.content.ContentValues
import org.json.JSONObject

/** Reads and updates GPS snapshot address metadata without changing snapshot identity or coordinates. */
internal class DriverStateLocationStore(private val database: DriverStateDatabase) {
    @Synchronized
    fun getPendingLocationSnapshots(
        limit: Int,
        excludedSnapshotIds: Set<String> = emptySet(),
    ): List<JSONObject> {
        val maximum = limit.coerceIn(1, 100)
        val found = LinkedHashMap<String, JSONObject>()
        fun add(snapshot: JSONObject?) {
            if (snapshot == null || found.size >= maximum) return
            val id = snapshot.optString("id").takeIf { it.isNotBlank() && it != "null" } ?: return
            if (id in excludedSnapshotIds || id in found) return
            if (snapshot.optString("addressStatus") != "pending") return
            found[id] = snapshot
        }

        database.getAllShifts().forEach { shift ->
            listOf("startLocation", "endLocation", "pickupLocation", "pickupArrivalLocation")
                .forEach { add(shift.optJSONObject(it)) }
        }
        database.getAllTrips().forEach { trip ->
            val locations = trip.optJSONObject("locationSnapshots") ?: return@forEach
            listOf("pickup", "pickupArrived", "rideStarted", "rideEnded")
                .forEach { add(locations.optJSONObject(it)) }
        }
        database.getAllCancellations().forEach { cancellation ->
            add(cancellation.optJSONObject("location"))
            add(cancellation.optJSONObject("pickupLocation"))
            add(cancellation.optJSONObject("pickupArrivalLocation"))
        }
        database.getAllFuelEntries().forEach { fuel -> add(fuel.optJSONObject("location")) }
        return found.values.take(maximum)
    }

    @Synchronized
    fun updateLocationSnapshotAddress(
        snapshotId: String,
        address: JSONObject,
    ): Boolean {
        require(snapshotId.isNotBlank()) { "GPS snapshot ID cannot be empty." }
        require(address.optString("primaryAddress").isNotBlank()) {
            "Primary address is required."
        }
        val db = database.writableDatabase
        db.beginTransaction()
        try {
            var updated = false
            fun markResolved(snapshot: JSONObject?): Boolean {
                if (snapshot == null) return false
                if (snapshot.optString("id") != snapshotId) return false
                if (snapshot.optString("addressStatus") != "pending") return false
                snapshot.put("address", address)
                snapshot.put("addressStatus", "resolved")
                return true
            }

            db.rawQuery(
                """SELECT id, pickup_location_json, pickup_arrival_location_json,
                    start_location_json, end_location_json FROM shifts""".trimIndent(),
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val rowId = cursor.getString(0)
                    val columns = listOf(
                        "pickup_location_json",
                        "pickup_arrival_location_json",
                        "start_location_json",
                        "end_location_json",
                    )
                    columns.forEachIndexed { index, column ->
                        val raw = cursor.getString(index + 1) ?: return@forEachIndexed
                        val snapshot = JSONObject(raw)
                        if (markResolved(snapshot)) values.put(column, snapshot.toString())
                    }
                    if (values.size() > 0) {
                        db.update("shifts", values, "id = ?", arrayOf(rowId))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshots_json FROM trips WHERE location_snapshots_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshots = JSONObject(cursor.getString(1))
                    var changed = false
                    listOf("pickup", "pickupArrived", "rideStarted", "rideEnded").forEach { key ->
                        changed = markResolved(snapshots.optJSONObject(key)) || changed
                    }
                    if (changed) {
                        val values = ContentValues().apply {
                            put("location_snapshots_json", snapshots.toString())
                        }
                        db.update(
                            "trips",
                            values,
                            "id = ?",
                            arrayOf(cursor.getString(0)),
                        )
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_json, pickup_location_json, pickup_arrival_location_json FROM cancellations",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val location = cursor.getString(1)?.let { JSONObject(it) }
                    val pickup = cursor.getString(2)?.let { JSONObject(it) }
                    val arrival = cursor.getString(3)?.let { JSONObject(it) }
                    if (markResolved(location)) values.put("location_json", location.toString())
                    if (markResolved(pickup)) values.put("pickup_location_json", pickup.toString())
                    if (markResolved(arrival)) values.put("pickup_arrival_location_json", arrival.toString())
                    if (values.size() > 0) {
                        db.update("cancellations", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshot_json FROM fuel_entries WHERE location_snapshot_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshot = JSONObject(cursor.getString(1))
                    if (markResolved(snapshot)) {
                        val values = ContentValues().apply {
                            put("location_snapshot_json", snapshot.toString())
                        }
                        db.update(
                            "fuel_entries",
                            values,
                            "id = ?",
                            arrayOf(cursor.getString(0)),
                        )
                        updated = true
                    }
                }
            }

            db.setTransactionSuccessful()
            return updated
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun updateLocationSnapshotStatus(snapshotId: String, status: String): Boolean {
        require(snapshotId.isNotBlank()) { "GPS snapshot ID cannot be empty." }
        require(status == "not-found" || status == "invalid") {
            "GPS snapshot status is invalid."
        }
        val db = database.writableDatabase
        db.beginTransaction()
        try {
            var updated = false
            fun markStatus(snapshot: JSONObject?): Boolean {
                if (snapshot == null) return false
                if (snapshot.optString("id") != snapshotId) return false
                if (snapshot.optString("addressStatus") != "pending") return false
                snapshot.put("addressStatus", status)
                return true
            }

            db.rawQuery(
                """SELECT id, pickup_location_json, pickup_arrival_location_json,
                    start_location_json, end_location_json FROM shifts""".trimIndent(),
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val columns = listOf(
                        "pickup_location_json",
                        "pickup_arrival_location_json",
                        "start_location_json",
                        "end_location_json",
                    )
                    columns.forEachIndexed { index, column ->
                        val raw = cursor.getString(index + 1) ?: return@forEachIndexed
                        val snapshot = JSONObject(raw)
                        if (markStatus(snapshot)) values.put(column, snapshot.toString())
                    }
                    if (values.size() > 0) {
                        db.update("shifts", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshots_json FROM trips WHERE location_snapshots_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshots = JSONObject(cursor.getString(1))
                    var changed = false
                    listOf("pickup", "pickupArrived", "rideStarted", "rideEnded").forEach { key ->
                        changed = markStatus(snapshots.optJSONObject(key)) || changed
                    }
                    if (changed) {
                        val values = ContentValues().apply {
                            put("location_snapshots_json", snapshots.toString())
                        }
                        db.update("trips", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_json, pickup_location_json, pickup_arrival_location_json FROM cancellations",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val values = ContentValues()
                    val location = cursor.getString(1)?.let { JSONObject(it) }
                    val pickup = cursor.getString(2)?.let { JSONObject(it) }
                    val arrival = cursor.getString(3)?.let { JSONObject(it) }
                    if (markStatus(location)) values.put("location_json", location.toString())
                    if (markStatus(pickup)) values.put("pickup_location_json", pickup.toString())
                    if (markStatus(arrival)) values.put("pickup_arrival_location_json", arrival.toString())
                    if (values.size() > 0) {
                        db.update("cancellations", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.rawQuery(
                "SELECT id, location_snapshot_json FROM fuel_entries WHERE location_snapshot_json IS NOT NULL",
                null,
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val snapshot = JSONObject(cursor.getString(1))
                    if (markStatus(snapshot)) {
                        val values = ContentValues().apply {
                            put("location_snapshot_json", snapshot.toString())
                        }
                        db.update("fuel_entries", values, "id = ?", arrayOf(cursor.getString(0)))
                        updated = true
                    }
                }
            }

            db.setTransactionSuccessful()
            return updated
        } finally {
            db.endTransaction()
        }
    }

}

package com.samtravels.driver

import org.json.JSONObject

/**
 * Small write-operation facade. DriverStateDatabase serializes every entry point
 * on one monitor; each focused operation owns its atomic SQLite transaction.
 */
internal class DriverStateWriteOperations(database: DriverStateDatabase) {
    private val corrections = DriverCorrectionWriteOperation(database)
    private val fuel = DriverFuelWriteOperation(database)
    private val cancellations = DriverCancellationWriteOperation(database)
    private val shifts = DriverShiftWriteOperation(database)
    private val trips = DriverTripWriteOperation(database)

    fun saveCorrection(correction: JSONObject, operationId: String): JSONObject =
        corrections.saveCorrection(correction, operationId)

    fun saveFuelEntry(entry: JSONObject, operationId: String): JSONObject =
        fuel.saveFuelEntry(entry, operationId)

    fun saveCancellationTransition(shift: JSONObject, cancellation: JSONObject, operationId: String): JSONObject =
        cancellations.saveCancellationTransition(shift, cancellation, operationId)

    fun saveShift(shift: JSONObject, operationId: String): JSONObject =
        shifts.saveShift(shift, operationId)

    fun saveTripTransition(shift: JSONObject, trip: JSONObject, operationId: String): JSONObject =
        trips.saveTripTransition(shift, trip, operationId)
}

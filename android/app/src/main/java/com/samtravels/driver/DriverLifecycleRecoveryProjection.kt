package com.samtravels.driver

import org.json.JSONObject

/**
 * Android persistence adapter projection shared by the receiver, service and
 * debug lifecycle harness. The domain recovery policy remains platform-free.
 */
internal fun JSONObject.toRecoveryState(): PersistedDriverShift =
    PersistedDriverShift(
        status = optString("status"),
        driverState = optString("driverState"),
        activeTripId = optString("activeTripId").takeIf { it.isNotBlank() && it != "null" },
    )

package com.samtravels.driver

import android.location.Location
import java.time.Instant
import java.util.UUID
import org.json.JSONObject

/** Creates the common persisted GPS snapshot envelope for native overlay fixes. */
internal object DriverOverlayLocationSnapshot {
    fun create(location: Location): JSONObject =
        JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("addressStatus", "pending")
            .put("latitude", location.latitude)
            .put("longitude", location.longitude)
            .put(
                "accuracyMeters",
                if (location.hasAccuracy()) location.accuracy.toDouble() else JSONObject.NULL,
            )
            .put("capturedAt", BusinessTime.format(Instant.ofEpochMilli(location.time)))
}

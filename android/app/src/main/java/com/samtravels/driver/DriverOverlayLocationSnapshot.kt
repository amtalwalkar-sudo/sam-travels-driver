package com.samtravels.driver

import android.location.Location
import java.time.Instant
import java.util.UUID
import org.json.JSONObject

/**
 * Emits the wire shape of PendingGeoLocationSnapshot for native overlay fixes.
 * The service validates recency and provider availability before calling this
 * boundary; these checks keep invalid coordinates from becoming persisted data.
 */
internal object DriverOverlayLocationSnapshot {
    fun create(location: Location): JSONObject {
        require(location.latitude.isFinite() && location.latitude in -90.0..90.0) {
            "GPS latitude is invalid."
        }
        require(location.longitude.isFinite() && location.longitude in -180.0..180.0) {
            "GPS longitude is invalid."
        }
        require(location.time > 0L) { "GPS capture timestamp is invalid." }
        require(
            !location.hasAccuracy() ||
                (location.accuracy.isFinite() && location.accuracy >= 0f),
        ) { "GPS accuracy is invalid." }

        return JSONObject()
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
}

package com.samtravels.driver

import android.location.Location
import java.time.Instant
import org.json.JSONObject

/**
 * Converts one validated Android location fix into a transport-only capture.
 * It deliberately does not assign an ID or address status: the shared
 * TypeScript canonicalization boundary does that once for every platform.
 */
internal object DriverOverlayLocationSnapshot {
    fun capture(location: Location): JSONObject {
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
            .put("latitude", location.latitude)
            .put("longitude", location.longitude)
            .put(
                "accuracyMeters",
                if (location.hasAccuracy()) location.accuracy.toDouble() else JSONObject.NULL,
            )
            .put("capturedAt", BusinessTime.format(Instant.ofEpochMilli(location.time)))
    }
}

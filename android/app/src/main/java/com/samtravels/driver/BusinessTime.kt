package com.samtravels.driver

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/** Canonical business timestamp formatter for the Mumbai operating timezone. */
internal object BusinessTime {
    val zone: ZoneId = ZoneId.of("Asia/Kolkata")
    private val formatter = DateTimeFormatter
        .ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US)
        .withZone(zone)

    fun format(instant: Instant): String = formatter.format(instant)

    fun now(): String = format(Instant.now())
}

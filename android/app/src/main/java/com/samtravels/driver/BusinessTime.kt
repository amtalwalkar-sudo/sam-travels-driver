package com.samtravels.driver

import java.time.Instant
import java.time.OffsetDateTime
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

    /** Parses both UTC (Z) and IST/offset timestamps stored by the app. */
    fun parse(value: String): Instant = OffsetDateTime.parse(value).toInstant()

    fun now(): String = format(Instant.now())
}

package com.samtravels.driver

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class LocalDiagnosticsTest {
    @Test
    fun reportIncludesRuntimeAndDatabaseHealthWithoutBusinessPayloads() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        LocalDiagnostics.record(context, "test.diagnostics.report")

        val database = DriverStateDatabase(context)
        val health = try {
            database.getHealthSummary()
        } finally {
            database.close()
        }
        val report = LocalDiagnostics.createReport(context, health)

        assertTrue(report.contains("com.samtravels.driver"))
        assertTrue(report.contains("Android API:"))
        assertTrue(report.contains("integrity=ok"))
        assertTrue(report.contains("test.diagnostics.report"))
        assertFalse(report.contains("latitude"))
        assertFalse(report.contains("longitude"))
    }
}

package com.samtravels.driver

import android.util.AtomicFile
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class OverlayDraftStoreTest {
    @Test
    fun fareDraftRestoresAndClearsOnlyWhenExplicitlyRequestedAfterCommit() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val shift = JSONObject()
            .put("id", "draft-store-fare-shift")
            .put("activeTripId", "draft-store-fare-trip")
        val database = DriverStateDatabase(context)
        val store = OverlayDraftStore(context, "fare", shift, database)

        store.persist("""{"fareAmount":"321.50","tollAmount":"12","parkingAmount":"0"}""")
        val restored = store.restoreInitialState()
        assertEquals("321.50", restored.getString("fareAmount"))
        assertEquals("12", restored.getString("tollAmount"))
        assertEquals("0", restored.getString("parkingAmount"))

        assertTrue(store.clearAfterCommit())
        assertEquals("", store.restoreInitialState().getString("fareAmount"))
        database.close()
    }

    @Test
    fun migratesLegacyV16PreferencesBeforeClearingThem() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val fareFile = AtomicFile(context.filesDir.resolve("driver-fare-drafts.json"))
        val cancellationFile = AtomicFile(context.filesDir.resolve("driver-cancellation-drafts.json"))
        fareFile.delete()
        cancellationFile.delete()
        val farePreferences = context.getSharedPreferences("driver-fare-drafts", 0)
        val cancellationPreferences = context.getSharedPreferences("driver-cancellation-drafts", 0)
        farePreferences.edit()
            .putString("draft:legacy-active-shift:legacy-trip:fare", "123.45")
            .putString("draft:legacy-active-shift:legacy-trip:toll", "10")
            .putString("draft:legacy-active-shift:legacy-trip:parking", "0")
            .commit()
        cancellationPreferences.edit()
            .putString("draft:legacy-active-shift:2026-12-26T08:15:00.000+05:30:type", "driver")
            .putString("draft:legacy-active-shift:2026-12-26T08:15:00.000+05:30:fee", "0")
            .commit()

        val database = DriverStateDatabase(context)
        try {
            val fareShift = JSONObject()
                .put("id", "legacy-active-shift")
                .put("activeTripId", "legacy-trip")
            val fare = OverlayDraftStore(context, "fare", fareShift, database)
                .restoreInitialState()
            assertEquals("123.45", fare.getString("fareAmount"))
            assertEquals("10", fare.getString("tollAmount"))
            assertEquals("0", fare.getString("parkingAmount"))
            assertTrue("Only the fare legacy namespace is cleared after its own migration.", farePreferences.all.isEmpty())
            assertFalse("Cancellation legacy values remain until the cancellation store migrates them.", cancellationPreferences.all.isEmpty())

            val cancellationShift = JSONObject()
                .put("id", "legacy-active-shift")
                .put("pickupLegStartedAt", "2026-12-26T08:15:00.000+05:30")
                .put("stateEnteredAt", "2026-12-26T08:25:00.000+05:30")
            val cancellation = OverlayDraftStore(
                context,
                "cancellation",
                cancellationShift,
                database,
            ).restoreInitialState()
            assertEquals("driver", cancellation.getString("cancellationType"))
            assertEquals("0", cancellation.getString("feeAmount"))

            val migratedFare = JSONObject(fareFile.baseFile.readText())
                .getJSONObject("draft:legacy-active-shift:legacy-trip")
            assertEquals("123.45", migratedFare.getString("fareAmount"))
            assertEquals("10", migratedFare.getString("tollAmount"))
            assertEquals("0", migratedFare.getString("parkingAmount"))
            val migratedCancellation = JSONObject(cancellationFile.baseFile.readText())
                .getJSONObject("draft:legacy-active-shift:2026-12-26T08:15:00.000+05:30")
            assertEquals("driver", migratedCancellation.getString("cancellationType"))
            assertEquals("0", migratedCancellation.getString("feeAmount"))
            assertTrue(farePreferences.all.isEmpty())
            assertTrue(cancellationPreferences.all.isEmpty())
        } finally {
            database.close()
            fareFile.delete()
            cancellationFile.delete()
            farePreferences.edit().clear().commit()
            cancellationPreferences.edit().clear().commit()
        }
    }

    @Test
    fun cancellationDraftRestoresContextAndZeroFee() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val shift = JSONObject()
            .put("id", "draft-store-cancel-shift")
            .put("pickupLegStartedAt", "2026-12-28T09:00:00+05:30")
            .put("stateEnteredAt", "2026-12-28T09:02:00+05:30")
        val database = DriverStateDatabase(context)
        val store = OverlayDraftStore(context, "cancellation", shift, database)

        store.persist("""{"cancellationType":"passenger","feeAmount":"0"}""")
        val restored = store.restoreInitialState()
        assertEquals("passenger", restored.getString("cancellationType"))
        assertEquals("0", restored.getString("feeAmount"))
        assertEquals("2026-12-28T09:02:00+05:30", restored.getString("arrivedAt"))

        assertTrue(store.clearAfterCommit())
        assertFalse(store.restoreInitialState().getString("feeAmount").isNotEmpty())
        database.close()
    }
}

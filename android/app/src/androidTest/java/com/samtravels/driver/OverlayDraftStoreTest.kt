package com.samtravels.driver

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

package com.getcapacitor.myapp;

import static org.junit.Assert.*;

import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Verifies that the installed app uses one of the explicitly supported
 * application identities. Test builds must remain installable alongside
 * Production and therefore use the isolated sandbox identity.
 */
@RunWith(AndroidJUnit4.class)
public class ExampleInstrumentedTest {

    @Test
    public void useAppContext() {
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String applicationId = appContext.getPackageName();

        assertTrue(
            "Unexpected application ID: " + applicationId,
            "com.samtravels.driver".equals(applicationId)
                || "com.samtravels.driver.sandbox".equals(applicationId)
        );
    }
}

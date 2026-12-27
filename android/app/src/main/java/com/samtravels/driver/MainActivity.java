package com.samtravels.driver;

import android.os.Bundle;
import android.content.Intent;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DriverStatePlugin.class);
        registerPlugin(OverlayControlPlugin.class);
        super.onCreate(savedInstanceState);
        ClockIntegrityMonitor.INSTANCE.inspect(getApplicationContext());
    }

    @Override
    protected void onResume() {
        super.onResume();
        ClockIntegrityMonitor.INSTANCE.inspect(getApplicationContext());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
    }
}

package com.samtravels.driver;

import com.getcapacitor.BridgeActivity;

import com.samtravels.driver.DriverStatePlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(DriverStatePlugin.class);
        super.onCreate(savedInstanceState);
    }
}

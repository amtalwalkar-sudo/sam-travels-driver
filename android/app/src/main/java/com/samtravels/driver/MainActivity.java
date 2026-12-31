package com.samtravels.driver;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
 @Override public void onCreate(Bundle savedInstanceState){registerPlugin(DriverStatePlugin.class);registerPlugin(OverlayControlPlugin.class);registerPlugin(BackupVaultPlugin.class);super.onCreate(savedInstanceState);captureBackupCallback(getIntent());ClockIntegrityMonitor.INSTANCE.inspect(getApplicationContext());}
 @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);setIntent(intent);captureBackupCallback(intent);}
 private void captureBackupCallback(Intent intent){Uri uri=intent==null?null:intent.getData();if(uri==null||!getString(R.string.backup_oauth_scheme).equals(uri.getScheme())||!"backup".equals(uri.getHost())||!"/dropbox/callback".equals(uri.getPath()))return;getSharedPreferences("sam_backup_oauth",MODE_PRIVATE).edit().putString("callback_uri",uri.toString()).apply();}
}

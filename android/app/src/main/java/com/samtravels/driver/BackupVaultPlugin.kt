package com.samtravels.driver
import android.net.Uri
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
@CapacitorPlugin(name="BackupVault")
class BackupVaultPlugin:Plugin(){
 @PluginMethod fun saveBackupSession(call:PluginCall){try{val token=call.getString("token")?.takeIf{it.isNotBlank()}?:throw IllegalArgumentException("Session token required.");BackupSessionVault(context).save(token);call.resolve(JSObject().put("saved",true))}catch(e:Exception){call.reject("Could not save backup session.","BACKUP_VAULT_FAILED",e)}}
 @PluginMethod fun getBackupSession(call:PluginCall){try{call.resolve(JSObject().put("token",BackupSessionVault(context).read()?:JSObject.NULL))}catch(e:Exception){call.reject("Could not read backup session.","BACKUP_VAULT_FAILED",e)}}
 @PluginMethod fun clearBackupSession(call:PluginCall){try{BackupSessionVault(context).clear();BackupDueScheduler.cancel(context.applicationContext);call.resolve(JSObject().put("cleared",true))}catch(e:Exception){call.reject("Could not clear backup session.","BACKUP_VAULT_FAILED",e)}}
 @PluginMethod fun consumeBackupOAuthCallback(call:PluginCall){
  val prefs=context.getSharedPreferences("sam_backup_oauth",android.content.Context.MODE_PRIVATE)
  val raw=prefs.getString("callback_uri",null)
  prefs.edit().remove("callback_uri").apply()
  val parsed=raw?.let(Uri::parse)
  val expectedScheme=context.getString(R.string.backup_oauth_scheme)
  val valid=parsed?.takeIf{it.scheme==expectedScheme&&it.host=="backup"&&it.path=="/dropbox/callback"&&((it.getQueryParameter("ticket")?.matches(Regex("[A-Za-z0-9_-]{40,100}"))==true)||(it.getQueryParameter("error")?.isNotBlank()==true))}
  call.resolve(JSObject().put("uri",valid?.toString()?:JSObject.NULL))
 }
 @PluginMethod fun scheduleDailyBackup(call:PluginCall){try{BackupDueScheduler.schedule(context.applicationContext);call.resolve(JSObject().put("scheduled",true))}catch(e:Exception){call.reject("Could not schedule daily backup.","BACKUP_SCHEDULE_FAILED",e)}}
 @PluginMethod fun consumeBackupDue(call:PluginCall){val prefs=context.getSharedPreferences("sam_backup_schedule",android.content.Context.MODE_PRIVATE);val due=prefs.getBoolean("backup_due",false);prefs.edit().remove("backup_due").apply();call.resolve(JSObject().put("due",due))}
}

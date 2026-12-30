package com.samtravels.driver
import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
/** Marks backup due; app captures/uploads after resume so WebView recovery data is included. */
class BackupDueWorker(context:Context,params:WorkerParameters):Worker(context,params){
 override fun doWork():Result{applicationContext.getSharedPreferences("sam_backup_schedule",Context.MODE_PRIVATE).edit().putBoolean("backup_due",true).apply();return Result.success()}
}
object BackupDueScheduler{
 fun schedule(context:Context){val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();val request=PeriodicWorkRequestBuilder<BackupDueWorker>(24,TimeUnit.HOURS).setConstraints(constraints).build();WorkManager.getInstance(context).enqueueUniquePeriodicWork("sam-travels-daily-cloud-backup",ExistingPeriodicWorkPolicy.KEEP,request)}
}

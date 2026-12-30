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
 override fun doWork():Result{ // Persist before reporting success so a process stop cannot lose the due marker.
  val saved=applicationContext.getSharedPreferences("sam_backup_schedule",Context.MODE_PRIVATE).edit().putBoolean("backup_due",true).putLong("due_marked_at",System.currentTimeMillis()).commit();return if(saved)Result.success() else Result.retry()}
}
object BackupDueScheduler{
 fun cancel(context:Context){WorkManager.getInstance(context).cancelUniqueWork("sam-travels-daily-cloud-backup")}
 fun schedule(context:Context){val constraints=Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build();val request=PeriodicWorkRequestBuilder<BackupDueWorker>(24,TimeUnit.HOURS).setConstraints(constraints).build();WorkManager.getInstance(context).enqueueUniquePeriodicWork("sam-travels-daily-cloud-backup",ExistingPeriodicWorkPolicy.KEEP,request)}
}

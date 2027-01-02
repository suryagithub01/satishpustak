package com.satishpustak.manager

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action == Intent.ACTION_BOOT_COMPLETED || action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            val token = context.getSharedPreferences(
                SpbOrderMonitorService.PREFS_NAME,
                Context.MODE_PRIVATE
            ).getString(SpbOrderMonitorService.KEY_TOKEN, null)

            if (!token.isNullOrBlank()) {
                val svcIntent = Intent(context, SpbOrderMonitorService::class.java).apply {
                    this.action = SpbOrderMonitorService.ACTION_START
                }
                ContextCompat.startForegroundService(context, svcIntent)
            }
        }
    }
}

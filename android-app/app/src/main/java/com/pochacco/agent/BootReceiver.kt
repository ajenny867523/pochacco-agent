package com.pochacco.agent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }

        // Always re-arm zero-foreground-service silent couple sync & exact reminder alarms!
        CoupleSyncScheduler.syncSchedule(context)

        // Only start the floating foreground service if the user actually has floating UI/wake enabled.
        val wantFloating = OverlayPrefs.isBubbleEnabled(context) ||
            OverlayPrefs.isBottomHandleEnabled(context) ||
            OverlayPrefs.isWakeWordEnabled(context)

        if (Settings.canDrawOverlays(context) && wantFloating) {
            val svc = Intent(context, PochaccoOverlayService::class.java).apply {
                this.action = PochaccoOverlayService.ACTION_SYNC
            }
            try {
                ContextCompat.startForegroundService(context, svc)
            } catch (_: Exception) {
            }
        }
    }
}

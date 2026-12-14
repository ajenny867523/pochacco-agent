package com.pochacco.agent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Settings
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val cfg = OverlayPrefs.getCoupleConfig(context)
        val shouldStart = Settings.canDrawOverlays(context) &&
            (cfg.enabled || OverlayPrefs.isBubbleEnabled(context) || OverlayPrefs.isWakeWordEnabled(context))
        if (shouldStart) {
            val svc = Intent(context, PochaccoOverlayService::class.java).apply {
                action = PochaccoOverlayService.ACTION_SYNC
            }
            try {
                ContextCompat.startForegroundService(context, svc)
            } catch (_: Exception) {
            }
        }
    }
}

package com.pochacco.agent

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import java.util.concurrent.Executors

/**
 * Silent background receiver woken by AlarmManager.
 * Does NOT start a ForegroundService and shows ZERO persistent notifications!
 */
class CoupleSyncAlarmReceiver : BroadcastReceiver() {

    companion object {
        private val pollExecutor = Executors.newSingleThreadExecutor()
    }

    override fun onReceive(context: Context, intent: Intent?) {
        val appCtx = context.applicationContext
        val cfg = OverlayPrefs.getCoupleConfig(appCtx)
        if (!cfg.enabled || cfg.dbUrl.isBlank() || cfg.roomCode.isBlank()) {
            CoupleSyncScheduler.cancelAll(appCtx)
            return
        }

        val reason = intent?.getStringExtra(CoupleSyncScheduler.EXTRA_REASON) ?: "poll"

        // If the overlay service is currently open and actively polling every 4s,
        // skip duplicate HTTP poll during regular ticks (still run immediately on exact reminder alarms!).
        if (reason == "poll" && PochaccoOverlayService.isOverlayPollerRunning) {
            CoupleSyncScheduler.scheduleNextPoll(appCtx)
            return
        }

        val pendingResult = goAsync()
        val pm = appCtx.getSystemService(Context.POWER_SERVICE) as PowerManager
        val wakeLock = try {
            pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PochaccoAgent:SilentSync").apply {
                acquire(12_000L)
            }
        } catch (_: Exception) {
            null
        }

        pollExecutor.execute {
            try {
                CoupleFirebaseSyncer.pollAndNotify(appCtx, forceFullFetch = false)
            } catch (_: Exception) {
            } finally {
                try {
                    CoupleSyncScheduler.scheduleNextPoll(appCtx)
                } catch (_: Exception) {
                }
                try {
                    if (wakeLock?.isHeld == true) wakeLock.release()
                } catch (_: Exception) {
                }
                try {
                    pendingResult.finish()
                } catch (_: Exception) {
                }
            }
        }
    }
}

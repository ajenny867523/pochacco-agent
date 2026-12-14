package com.pochacco.agent

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import java.util.concurrent.Executors

/**
 * Schedules silent, zero-notification background checks via Android AlarmManager so partner pings
 * and reminders ALWAYS arrive even when PochaccoOverlayService is completely stopped and the app is closed!
 */
object CoupleSyncScheduler {

    const val ACTION_POLL_COUPLE = "com.pochacco.agent.ACTION_POLL_COUPLE"
    const val ACTION_REMINDER_DUE = "com.pochacco.agent.ACTION_REMINDER_DUE"
    const val EXTRA_REASON = "sync_reason"

    private const val REQ_POLL = 4101
    private const val REQ_NEXT_REMINDER = 4102

    private const val POLL_INTERVAL_SCREEN_ON_MS = 10_000L
    private const val POLL_INTERVAL_SCREEN_OFF_MS = 25_000L
    private const val POLL_INTERVAL_SERVICE_ACTIVE_MS = 25_000L

    private val immediateExecutor = Executors.newSingleThreadExecutor()

    fun syncSchedule(context: Context) {
        val appCtx = context.applicationContext
        val cfg = OverlayPrefs.getCoupleConfig(appCtx)
        val ready = cfg.enabled && cfg.dbUrl.isNotBlank() && cfg.roomCode.isNotBlank()
        if (!ready) {
            cancelAll(appCtx)
            return
        }
        scheduleNextPoll(appCtx)
    }

    fun scheduleNextPoll(context: Context, delayOverrideMs: Long? = null) {
        val appCtx = context.applicationContext
        val cfg = OverlayPrefs.getCoupleConfig(appCtx)
        if (!cfg.enabled || cfg.dbUrl.isBlank() || cfg.roomCode.isBlank()) {
            cancelAll(appCtx)
            return
        }

        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pm = appCtx.getSystemService(Context.POWER_SERVICE) as PowerManager
        val delayMs = delayOverrideMs ?: when {
            PochaccoOverlayService.isOverlayPollerRunning -> POLL_INTERVAL_SERVICE_ACTIVE_MS
            pm.isInteractive -> POLL_INTERVAL_SCREEN_ON_MS
            else -> POLL_INTERVAL_SCREEN_OFF_MS
        }

        val pi = pollPendingIntent(appCtx)
        val triggerAtElapsed = SystemClock.elapsedRealtime() + delayMs

        scheduleExactOrFallback(am, AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsed, pi)
    }

    fun scheduleExactReminderAlarm(context: Context, triggerAtWallMs: Long) {
        val appCtx = context.applicationContext
        val now = System.currentTimeMillis()
        val safeTriggerAt = maxOf(triggerAtWallMs, now + 1500L)

        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = reminderPendingIntent(appCtx)

        // AlarmClock is 100% exempt from Android Doze & Samsung App Standby!
        try {
            val showIntent = PendingIntent.getActivity(
                appCtx,
                REQ_NEXT_REMINDER + 10,
                Intent(appCtx, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            val info = AlarmManager.AlarmClockInfo(safeTriggerAt, showIntent)
            am.setAlarmClock(info, pi)
        } catch (_: SecurityException) {
            scheduleExactOrFallback(am, AlarmManager.RTC_WAKEUP, safeTriggerAt, pi)
        } catch (_: Exception) {
            scheduleExactOrFallback(am, AlarmManager.RTC_WAKEUP, safeTriggerAt, pi)
        }
    }

    fun cancelReminderAlarm(context: Context) {
        val appCtx = context.applicationContext
        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        try {
            am.cancel(reminderPendingIntent(appCtx))
        } catch (_: Exception) {
        }
    }

    fun cancelAll(context: Context) {
        val appCtx = context.applicationContext
        val am = appCtx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        try {
            am.cancel(pollPendingIntent(appCtx))
            am.cancel(reminderPendingIntent(appCtx))
        } catch (_: Exception) {
        }
    }

    fun triggerImmediateCheck(
        context: Context,
        forceFullFetch: Boolean = false,
        onComplete: ((CoupleSyncResult) -> Unit)? = null
    ) {
        val appCtx = context.applicationContext
        immediateExecutor.execute {
            val res = CoupleFirebaseSyncer.pollAndNotify(appCtx, forceFullFetch = forceFullFetch)
            syncSchedule(appCtx)
            onComplete?.invoke(res)
        }
    }

    private fun scheduleExactOrFallback(
        am: AlarmManager,
        type: Int,
        triggerAt: Long,
        pi: PendingIntent
    ) {
        val canExact = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                am.canScheduleExactAlarms()
            } catch (_: Exception) {
                false
            }
        } else {
            true
        }

        try {
            if (canExact) {
                am.setExactAndAllowWhileIdle(type, triggerAt, pi)
            } else {
                am.setAndAllowWhileIdle(type, triggerAt, pi)
            }
        } catch (_: SecurityException) {
            try {
                am.setAndAllowWhileIdle(type, triggerAt, pi)
            } catch (_: Exception) {
            }
        } catch (_: Exception) {
        }
    }

    private fun pollPendingIntent(context: Context): PendingIntent {
        val i = Intent(context, CoupleSyncAlarmReceiver::class.java).apply {
            action = ACTION_POLL_COUPLE
            putExtra(EXTRA_REASON, "poll")
        }
        return PendingIntent.getBroadcast(
            context,
            REQ_POLL,
            i,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }

    private fun reminderPendingIntent(context: Context): PendingIntent {
        val i = Intent(context, CoupleSyncAlarmReceiver::class.java).apply {
            action = ACTION_REMINDER_DUE
            putExtra(EXTRA_REASON, "reminder_due")
        }
        return PendingIntent.getBroadcast(
            context,
            REQ_NEXT_REMINDER,
            i,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }
}

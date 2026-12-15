package com.pochacco.agent

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat

/**
 * Fires high-priority Samsung Galaxy Watch + Lock-Screen + Center-Screen Pochacco alerts
 * completely independently of PochaccoOverlayService (works even when all floating UI is closed!).
 */
object PochaccoAlertHelper {

    const val CHANNEL_REMINDER = "pochacco_reminder_channel_v2"
    private val mainHandler = Handler(Looper.getMainLooper())

    fun ensureReminderChannel(context: Context) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val reminderChannel = NotificationChannel(
            CHANNEL_REMINDER,
            context.getString(R.string.reminder_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "帕恰恰定時提醒（支援鎖屏中央彈窗與三星手錶震動）"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 220, 120, 220, 120, 300)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(reminderChannel)
    }

    @Suppress("DEPRECATION")
    fun fireAlert(
        context: Context,
        title: String,
        body: String,
        ackTargetRole: String? = null,
        ackOrigId: String? = null,
        ackOrigText: String? = null
    ) {
        val appCtx = context.applicationContext
        ensureReminderChannel(appCtx)

        val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val km = appCtx.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        val pm = appCtx.getSystemService(Context.POWER_SERVICE) as PowerManager
        val isLockedOrOff = km.isKeyguardLocked || !pm.isInteractive

        val alertIntent = Intent(appCtx, ReminderAlertActivity::class.java).apply {
            putExtra(ReminderAlertActivity.EXTRA_TITLE, title)
            putExtra(ReminderAlertActivity.EXTRA_BODY, body)
            if (!ackTargetRole.isNullOrBlank() && !ackOrigId.isNullOrBlank()) {
                putExtra(ReminderAlertActivity.EXTRA_ACK_TARGET_ROLE, ackTargetRole)
                putExtra(ReminderAlertActivity.EXTRA_ACK_ORIG_ID, ackOrigId)
                putExtra(ReminderAlertActivity.EXTRA_ACK_ORIG_TEXT, ackOrigText ?: body)
            }
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP or
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            )
        }

        val reqCode = ((System.currentTimeMillis() % 90000) + 1000).toInt()
        val fullScreenPI = PendingIntent.getActivity(
            appCtx,
            reqCode,
            alertIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val notifId = ((System.currentTimeMillis() % 900000) + 10000).toInt()
        // Auto-dismiss phone heads-up banner in ~3.5s when unlocked so notification bar stays clean;
        // keep slightly longer (12s) when locked so Galaxy Watch & lock screen aren't dismissed too early.
        val timeoutMs = if (isLockedOrOff) 12000L else 3500L

        val notif = NotificationCompat.Builder(appCtx, CHANNEL_REMINDER)
            .setSmallIcon(R.drawable.ic_launcher_pochacco)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setTimeoutAfter(timeoutMs)
            .setContentIntent(fullScreenPI)
            .setFullScreenIntent(fullScreenPI, true)
            .build()

        try {
            nm.notify(notifId, notif)
        } catch (_: Exception) {
        }

        if (!isLockedOrOff) {
            mainHandler.postDelayed({
                try {
                    nm.cancel(notifId)
                } catch (_: Exception) {
                }
            }, 3700L)
        } else {
            try {
                val wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "PochaccoAgent:ReminderWake"
                )
                wl.acquire(4500L)
            } catch (_: Exception) {
            }
        }

        // Launch transparent centered bouncing Pochacco popup (works unlocked & lock-screen without FGS!)
        mainHandler.post {
            try {
                appCtx.startActivity(alertIntent)
            } catch (_: Exception) {
            }
        }
    }
}

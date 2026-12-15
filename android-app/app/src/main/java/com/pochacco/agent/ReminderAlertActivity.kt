package com.pochacco.agent

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.content.Intent
import android.content.res.ColorStateList
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.ImageView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class ReminderAlertActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_TITLE = "reminder_title"
        const val EXTRA_BODY = "reminder_body"
        const val EXTRA_ACK_TARGET_ROLE = "ack_target_role"
        const val EXTRA_ACK_ORIG_ID = "ack_orig_id"
        const val EXTRA_ACK_ORIG_TEXT = "ack_orig_text"
    }

    private var bounceAnim: ObjectAnimator? = null
    private var ackTargetRole: String? = null
    private var ackOrigId: String? = null
    private var ackOrigText: String? = null
    private var ackSent: Boolean = false

    @Suppress("DEPRECATION")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Allow popping up right in the center of the LOCK SCREEN and waking up the phone!
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        }
        window.addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        )

        setContentView(R.layout.activity_reminder_alert)

        // Tapping outside dismisses WITHOUT sending an acknowledgment (only "我知道了" confirms!)
        findViewById<View>(R.id.reminderPopupBackdrop).setOnClickListener {
            finish()
        }

        val img = findViewById<ImageView>(R.id.imgReminderPochacco)
        bounceAnim = ObjectAnimator.ofFloat(img, "translationY", 0f, -22f, 0f).apply {
            duration = 900
            repeatCount = ValueAnimator.INFINITE
            start()
        }

        val btnOk = findViewById<Button>(R.id.btnReminderOk)
        btnOk.setOnClickListener {
            val target = ackTargetRole
            val origId = ackOrigId
            if (!ackSent && !target.isNullOrBlank() && !origId.isNullOrBlank()) {
                ackSent = true
                CoupleFirebaseSyncer.sendAckPingAsync(
                    context = applicationContext,
                    targetRole = target,
                    origPingId = origId,
                    origText = ackOrigText ?: ""
                )
            }
            finish()
        }

        val btnChat = findViewById<Button>(R.id.btnReminderChat)
        btnChat.setOnClickListener {
            if (Settings.canDrawOverlays(this)) {
                val svc = Intent(this, PochaccoOverlayService::class.java).apply {
                    action = PochaccoOverlayService.ACTION_OPEN_CHAT
                    putExtra(PochaccoOverlayService.EXTRA_MODE, "bottom")
                }
                ContextCompat.startForegroundService(this, svc)
            }
            finish()
        }

        applyIntentContent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        applyIntentContent(intent)
    }

    private fun applyIntentContent(data: Intent?) {
        val title = data?.getStringExtra(EXTRA_TITLE) ?: "帕恰恰提醒你"
        val body = data?.getStringExtra(EXTRA_BODY) ?: "時間到囉！"

        val newAckId = data?.getStringExtra(EXTRA_ACK_ORIG_ID)
        if (newAckId != ackOrigId) {
            ackSent = false
        }
        ackTargetRole = data?.getStringExtra(EXTRA_ACK_TARGET_ROLE)
        ackOrigId = newAckId
        ackOrigText = data?.getStringExtra(EXTRA_ACK_ORIG_TEXT)

        val palette = OverlayPrefs.getPalette(this)
        val txtTitle = findViewById<TextView>(R.id.txtReminderTitle)
        txtTitle.text = title
        txtTitle.setTextColor(palette.accentDeep)
        findViewById<TextView>(R.id.txtReminderBody).text = body

        val btnOk = findViewById<Button>(R.id.btnReminderOk)
        btnOk.backgroundTintList = ColorStateList.valueOf(palette.accent)

        val btnChat = findViewById<Button>(R.id.btnReminderChat)
        btnChat.backgroundTintList = ColorStateList.valueOf(palette.accentSoft)
        btnChat.setTextColor(palette.accentDeep)
    }

    override fun onDestroy() {
        bounceAnim?.cancel()
        super.onDestroy()
    }
}

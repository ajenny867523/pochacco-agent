package com.pochacco.agent

import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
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
    }

    private var bounceAnim: ObjectAnimator? = null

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

        val title = intent.getStringExtra(EXTRA_TITLE) ?: "🐶 帕恰恰提醒你！"
        val body = intent.getStringExtra(EXTRA_BODY) ?: "時間到囉！"

        findViewById<TextView>(R.id.txtReminderTitle).text = title
        findViewById<TextView>(R.id.txtReminderBody).text = body

        val img = findViewById<ImageView>(R.id.imgReminderPochacco)
        bounceAnim = ObjectAnimator.ofFloat(img, "translationY", 0f, -22f, 0f).apply {
            duration = 900
            repeatCount = ValueAnimator.INFINITE
            start()
        }

        findViewById<Button>(R.id.btnReminderOk).setOnClickListener {
            finish()
        }

        findViewById<Button>(R.id.btnReminderChat).setOnClickListener {
            if (Settings.canDrawOverlays(this)) {
                val svc = Intent(this, PochaccoOverlayService::class.java).apply {
                    action = PochaccoOverlayService.ACTION_OPEN_CHAT
                    putExtra(PochaccoOverlayService.EXTRA_MODE, "bottom")
                }
                ContextCompat.startForegroundService(this, svc)
            }
            finish()
        }
    }

    override fun onDestroy() {
        bounceAnim?.cancel()
        super.onDestroy()
    }
}

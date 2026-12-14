package com.pochacco.agent

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/**
 * Zero-flash transparent Assistant Activity triggered by long-pressing Samsung's Side/Power key
 * (or bottom-corner assistant swipe). Immediately summons the Muse-style bottom Pochacco bar
 * without leaving the current app or interrupting music playback.
 */
class AssistLaunchActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "請先開啟懸浮權限，才能長按開機鍵叫出帕恰恰喔！", Toast.LENGTH_LONG).show()
            startActivity(Intent(this, MainActivity::class.java))
            finishNoAnim()
            return
        }

        val svc = Intent(this, PochaccoOverlayService::class.java).apply {
            action = PochaccoOverlayService.ACTION_SUMMON_MUSE
        }
        try {
            ContextCompat.startForegroundService(this, svc)
        } catch (_: Exception) {
        }

        finishNoAnim()
    }

    @Suppress("DEPRECATION")
    private fun finishNoAnim() {
        finish()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            overrideActivityTransition(OVERRIDE_TRANSITION_OPEN, 0, 0)
            overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0)
        } else {
            overridePendingTransition(0, 0)
        }
    }
}

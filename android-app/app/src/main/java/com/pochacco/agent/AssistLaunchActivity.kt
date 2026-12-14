package com.pochacco.agent

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

/**
 * Zero-flash transparent Activity with two roles:
 * 1. Default Assistant entry triggered by long-pressing Samsung's Side/Power key
 *    -> summons the Muse-style bottom Pochacco bar without leaving the current app.
 * 2. Silent Android 14/15 microphone FGS promoter when the overlay service started from boot
 *    or before mic permission was granted -> ensures SpeechRecognizer never receives silent audio.
 */
class AssistLaunchActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_PROMOTE_MIC = "promote_mic_fgs"
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (intent?.getBooleanExtra(EXTRA_PROMOTE_MIC, false) == true) {
            val svc = Intent(this, PochaccoOverlayService::class.java).apply {
                action = PochaccoOverlayService.ACTION_PROMOTE_MIC_AND_DICTATE
            }
            try {
                ContextCompat.startForegroundService(this, svc)
            } catch (_: Exception) {
            }
            finishNoAnim()
            return
        }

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

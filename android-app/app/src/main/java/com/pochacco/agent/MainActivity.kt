package com.pochacco.agent

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.widget.SwitchCompat
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var txtOverlayStatus: TextView
    private lateinit var switchBubble: SwitchCompat
    private lateinit var switchBottom: SwitchCompat
    private lateinit var switchWakeWord: SwitchCompat
    private var isSyncingSwitches = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // If launched via Samsung Assistant gesture (ACTION_ASSIST), immediately summon overlay!
        if (intent?.action == Intent.ACTION_ASSIST && Settings.canDrawOverlays(this)) {
            startOverlayService(PochaccoOverlayService.ACTION_OPEN_CHAT, "bottom")
            finish()
            return
        }

        setContentView(R.layout.activity_main)

        txtOverlayStatus = findViewById(R.id.txtOverlayStatus)
        switchBubble = findViewById(R.id.switchFloatingBubble)
        switchBottom = findViewById(R.id.switchBottomHandle)
        switchWakeWord = findViewById(R.id.switchWakeWord)

        syncSwitchViews()

        switchBubble.setOnCheckedChangeListener { _, checked ->
            if (isSyncingSwitches) return@setOnCheckedChangeListener
            OverlayPrefs.setBubbleEnabled(this, checked)
            if (Settings.canDrawOverlays(this)) {
                startOverlayService(PochaccoOverlayService.ACTION_SYNC)
            }
        }

        switchBottom.setOnCheckedChangeListener { _, checked ->
            if (isSyncingSwitches) return@setOnCheckedChangeListener
            OverlayPrefs.setBottomHandleEnabled(this, checked)
            if (Settings.canDrawOverlays(this)) {
                startOverlayService(PochaccoOverlayService.ACTION_SYNC)
            }
        }

        switchWakeWord.setOnCheckedChangeListener { _, checked ->
            if (isSyncingSwitches) return@setOnCheckedChangeListener
            if (checked && ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.RECORD_AUDIO
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                requestRuntimePermissions()
            }
            OverlayPrefs.setWakeWordEnabled(this, checked)
            if (Settings.canDrawOverlays(this)) {
                startOverlayService(PochaccoOverlayService.ACTION_SYNC)
            }
        }

        findViewById<Button>(R.id.btnGrantOverlay).setOnClickListener {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        }

        findViewById<Button>(R.id.btnGrantNotify).setOnClickListener {
            requestRuntimePermissions()
        }

        findViewById<Button>(R.id.btnStartOverlay).setOnClickListener {
            if (!Settings.canDrawOverlays(this)) {
                Toast.makeText(this, "請先點上方開啟「顯示在其他應用程式上層」權限喔！", Toast.LENGTH_LONG).show()
                return@setOnClickListener
            }
            if (!OverlayPrefs.isBubbleEnabled(this) && !OverlayPrefs.isBottomHandleEnabled(this)) {
                OverlayPrefs.setBubbleEnabled(this, true)
                syncSwitchViews()
            }
            startOverlayService(PochaccoOverlayService.ACTION_SYNC)
            Toast.makeText(this, "帕恰恰已飄到桌布上囉！拖到螢幕下方 ✕ 可隨時收起", Toast.LENGTH_SHORT).show()
            moveTaskToBack(true)
        }

        findViewById<Button>(R.id.btnSummonNow).setOnClickListener {
            if (!Settings.canDrawOverlays(this)) {
                Toast.makeText(this, "請先開啟懸浮權限喔！", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            startOverlayService(PochaccoOverlayService.ACTION_OPEN_CHAT, "bottom")
        }

        findViewById<Button>(R.id.btnStopOverlay).setOnClickListener {
            val stopIntent = Intent(this, PochaccoOverlayService::class.java).apply {
                action = PochaccoOverlayService.ACTION_STOP
            }
            startService(stopIntent)
            Toast.makeText(this, "已停止帕恰恰懸浮與背景服務", Toast.LENGTH_SHORT).show()
        }
    }

    private fun syncSwitchViews() {
        isSyncingSwitches = true
        switchBubble.isChecked = OverlayPrefs.isBubbleEnabled(this)
        switchBottom.isChecked = OverlayPrefs.isBottomHandleEnabled(this)
        switchWakeWord.isChecked = OverlayPrefs.isWakeWordEnabled(this)
        isSyncingSwitches = false
    }

    override fun onResume() {
        super.onResume()
        syncSwitchViews()
        refreshPermissionStatus()
    }

    private fun refreshPermissionStatus() {
        val canDraw = Settings.canDrawOverlays(this)
        txtOverlayStatus.text = if (canDraw) {
            "✅ 懸浮顯示權限：已開啟！（可直接在桌布漂浮帕恰恰）"
        } else {
            "⚠️ 懸浮顯示權限：尚未開啟（點下方按鈕開啟）"
        }
    }

    private fun requestRuntimePermissions() {
        val perms = mutableListOf(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val needed = perms.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (needed.isEmpty()) {
            Toast.makeText(this, "通知與麥克風權限都已經開啟囉 ✅", Toast.LENGTH_SHORT).show()
        } else {
            ActivityCompat.requestPermissions(this, needed.toTypedArray(), 2001)
        }
    }

    private fun startOverlayService(actionName: String, mode: String? = null) {
        val svcIntent = Intent(this, PochaccoOverlayService::class.java).apply {
            action = actionName
            if (mode != null) putExtra(PochaccoOverlayService.EXTRA_MODE, mode)
        }
        ContextCompat.startForegroundService(this, svcIntent)
    }
}

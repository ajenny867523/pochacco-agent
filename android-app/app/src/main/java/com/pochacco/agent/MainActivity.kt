package com.pochacco.agent

import android.Manifest
import android.app.role.RoleManager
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

        OverlayPrefs.ensureLowBatteryWakeMigration(this)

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

        findViewById<Button>(R.id.btnSetDefaultAssistant).setOnClickListener {
            openDefaultAssistantPicker()
        }

        findViewById<Button>(R.id.btnOpenSideKeySettings).setOnClickListener {
            openSamsungSideKeySettings()
        }

        findViewById<Button>(R.id.btnPreviewMuseDock).setOnClickListener {
            if (!Settings.canDrawOverlays(this)) {
                Toast.makeText(this, "請先開啟懸浮顯示權限喔！", Toast.LENGTH_SHORT).show()
                return@setOnClickListener
            }
            startOverlayService(PochaccoOverlayService.ACTION_SUMMON_MUSE)
            moveTaskToBack(true)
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

    @Suppress("DEPRECATION")
    private fun openDefaultAssistantPicker() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val rm = getSystemService(RoleManager::class.java)
                if (rm != null && rm.isRoleAvailable(RoleManager.ROLE_ASSISTANT)) {
                    if (rm.isRoleHeld(RoleManager.ROLE_ASSISTANT)) {
                        Toast.makeText(this, "帕恰恰已經是預設數位助理囉！可以直接去步驟 2 確認側鍵", Toast.LENGTH_LONG).show()
                        startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS))
                        return
                    }
                    val reqIntent = rm.createRequestRoleIntent(RoleManager.ROLE_ASSISTANT)
                    startActivityForResult(reqIntent, 2002)
                    return
                }
            }
        } catch (_: Exception) {
        }
        try {
            Toast.makeText(this, "請點「數位助理應用程式」並選擇「帕恰恰 AI」", Toast.LENGTH_LONG).show()
            startActivity(Intent(Settings.ACTION_VOICE_INPUT_SETTINGS))
        } catch (_: Exception) {
            Toast.makeText(this, "請到手機設定 → 應用程式 → 選擇預設應用程式 → 數位助理 → 帕恰恰 AI", Toast.LENGTH_LONG).show()
            startActivity(Intent(Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS))
        }
    }

    private fun openSamsungSideKeySettings() {
        val candidates = listOf(
            Intent().setClassName(
                "com.android.settings",
                "com.android.settings.Settings\$FunctionKeySettingsActivity"
            ),
            Intent().setClassName(
                "com.android.settings",
                "com.android.settings.Settings\$UsefulFeatureMainActivity"
            ),
            Intent(Settings.ACTION_SETTINGS)
        )
        Toast.makeText(
            this,
            "請點：進階功能 → 側鍵 → 長按 → 選擇「數位助理」",
            Toast.LENGTH_LONG
        ).show()
        for (intent in candidates) {
            try {
                startActivity(intent)
                return
            } catch (_: Exception) {
            }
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

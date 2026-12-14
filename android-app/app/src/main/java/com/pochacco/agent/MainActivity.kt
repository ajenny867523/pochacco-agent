package com.pochacco.agent

import android.Manifest
import android.annotation.SuppressLint
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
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
    private lateinit var txtCoupleBgStatus: TextView
    private lateinit var btnIgnoreBattery: Button
    private lateinit var btnTestCoupleSync: Button
    private lateinit var switchBubble: SwitchCompat
    private lateinit var switchBottom: SwitchCompat
    private lateinit var switchWakeWord: SwitchCompat
    private var isSyncingSwitches = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        OverlayPrefs.ensureLowBatteryWakeMigration(this)

        setContentView(R.layout.activity_main)

        txtOverlayStatus = findViewById(R.id.txtOverlayStatus)
        txtCoupleBgStatus = findViewById(R.id.txtCoupleBgStatus)
        btnIgnoreBattery = findViewById(R.id.btnIgnoreBattery)
        btnTestCoupleSync = findViewById(R.id.btnTestCoupleSync)
        switchBubble = findViewById(R.id.switchFloatingBubble)
        switchBottom = findViewById(R.id.switchBottomHandle)
        switchWakeWord = findViewById(R.id.switchWakeWord)

        syncSwitchViews()

        switchBubble.setOnCheckedChangeListener { _, checked ->
            if (isSyncingSwitches) return@setOnCheckedChangeListener
            OverlayPrefs.setBubbleEnabled(this, checked)
            applyFloatingSwitches()
        }

        switchBottom.setOnCheckedChangeListener { _, checked ->
            if (isSyncingSwitches) return@setOnCheckedChangeListener
            OverlayPrefs.setBottomHandleEnabled(this, checked)
            applyFloatingSwitches()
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
            applyFloatingSwitches()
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

        btnIgnoreBattery.setOnClickListener {
            requestIgnoreBatteryOptimizations()
        }

        btnTestCoupleSync.setOnClickListener {
            val cfg = OverlayPrefs.getCoupleConfig(this)
            if (!cfg.enabled || cfg.dbUrl.isBlank() || cfg.roomCode.isBlank()) {
                Toast.makeText(
                    this,
                    "請先點「立即彈出對話框」→ 右上角設定連線 Firebase 房間一次喔！",
                    Toast.LENGTH_LONG
                ).show()
                return@setOnClickListener
            }
            btnTestCoupleSync.isEnabled = false
            btnTestCoupleSync.text = "檢查背景同步中..."
            CoupleSyncScheduler.triggerImmediateCheck(this, forceFullFetch = true) { res ->
                runOnUiThread {
                    btnTestCoupleSync.isEnabled = true
                    btnTestCoupleSync.text = "立即檢查雙人背景同步連線"
                    refreshStatusViews()
                    Toast.makeText(this, res.message, Toast.LENGTH_LONG).show()
                }
            }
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
            Toast.makeText(this, "帕恰恰已飄到桌布上囉！拖到螢幕下方 ✕ 會自動收起並停止背景懸浮", Toast.LENGTH_SHORT).show()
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
            OverlayPrefs.setBubbleEnabled(this, false)
            OverlayPrefs.setBottomHandleEnabled(this, false)
            OverlayPrefs.setWakeWordEnabled(this, false)
            syncSwitchViews()
            stopService(Intent(this, PochaccoOverlayService::class.java))
            CoupleSyncScheduler.syncSchedule(this)
            refreshStatusViews()
            Toast.makeText(this, "已關閉所有懸浮與背景常駐（雙人傳話與提醒仍會自動跳出）", Toast.LENGTH_SHORT).show()
        }
    }

    private fun hasAnyFloatingEnabled(): Boolean {
        return OverlayPrefs.isBubbleEnabled(this) ||
            OverlayPrefs.isBottomHandleEnabled(this) ||
            OverlayPrefs.isWakeWordEnabled(this)
    }

    private fun applyFloatingSwitches() {
        CoupleSyncScheduler.syncSchedule(this)
        if (!hasAnyFloatingEnabled()) {
            // Stop foreground service directly so there is zero lingering notification or background banner!
            stopService(Intent(this, PochaccoOverlayService::class.java))
            Toast.makeText(this, "已自動停止背景懸浮服務（雙人通知仍會免開程式自動送達）", Toast.LENGTH_SHORT).show()
            return
        }
        if (Settings.canDrawOverlays(this)) {
            startOverlayService(PochaccoOverlayService.ACTION_SYNC)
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
        CoupleSyncScheduler.syncSchedule(this)
        refreshStatusViews()
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun refreshStatusViews() {
        val canDraw = Settings.canDrawOverlays(this)
        txtOverlayStatus.text = if (canDraw) {
            "懸浮顯示權限：已開啟"
        } else {
            "懸浮顯示權限：尚未開啟（請點下方按鈕開啟）"
        }

        val batteryFree = isIgnoringBatteryOptimizations()
        btnIgnoreBattery.text = if (batteryFree) {
            "電池不受限制：已開啟（三星不會休眠本程式）"
        } else {
            "設為電池「不受限制」（強烈建議！免開程式收通知必開）"
        }

        val cfg = OverlayPrefs.getCoupleConfig(this)
        val ready = cfg.enabled && cfg.dbUrl.isNotBlank() && cfg.roomCode.isNotBlank()
        if (ready) {
            val roleLabel = if (cfg.myRole == "partner") "🧑 男生手機" else "👩 女生手機"
            val (lastMs, lastOk, lastErr) = OverlayPrefs.getLastSyncInfo(this)
            val syncSuffix = when {
                lastMs == 0L -> "尚未測試"
                lastOk -> "最近一次背景檢查成功"
                else -> "最近連線失敗（$lastErr）"
            }
            txtCoupleBgStatus.text =
                "免開程式雙人通知：已啟用（$roleLabel · 房號 ${cfg.roomCode}）\n狀態：$syncSuffix（關閉懸浮後仍會靜默收件）"
        } else {
            txtCoupleBgStatus.text =
                "免開程式雙人通知：尚未同步房間設定\n（請點下方「立即彈出對話框」→ 右上角設定確認 Firebase 已連線）"
        }
    }

    @SuppressLint("BatteryLife")
    private fun requestIgnoreBatteryOptimizations() {
        if (isIgnoringBatteryOptimizations()) {
            Toast.makeText(this, "電池已經是「不受限制」囉！三星不會把帕恰恰休眠", Toast.LENGTH_SHORT).show()
            return
        }
        try {
            val intent = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {
                Toast.makeText(this, "請到手機設定 → 應用程式 → 帕恰恰 AI → 電池 → 選擇「不受限制」", Toast.LENGTH_LONG).show()
            }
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
            Toast.makeText(this, "通知與麥克風權限都已經開啟囉", Toast.LENGTH_SHORT).show()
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

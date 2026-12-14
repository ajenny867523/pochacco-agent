package com.pochacco.agent

import android.Manifest
import android.animation.AnimatorSet
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.view.animation.AccelerateDecelerateInterpolator
import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.ImageView
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.hypot

class PochaccoOverlayService : Service() {

    companion object {
        const val ACTION_SYNC = "com.pochacco.agent.ACTION_SYNC"
        const val ACTION_OPEN_CHAT = "com.pochacco.agent.ACTION_OPEN_CHAT"
        const val ACTION_SHOW_BUBBLE = "com.pochacco.agent.ACTION_SHOW_BUBBLE"
        const val ACTION_SUMMON_MUSE = "com.pochacco.agent.ACTION_SUMMON_MUSE"
        const val ACTION_PROMOTE_MIC_AND_DICTATE = "com.pochacco.agent.ACTION_PROMOTE_MIC_AND_DICTATE"
        const val ACTION_STOP = "com.pochacco.agent.ACTION_STOP"
        const val EXTRA_MODE = "embed_mode"

        private const val BASE_URL = "https://ajenny867523.github.io/pochacco-agent/"
        private const val CHANNEL_OVERLAY = "pochacco_overlay_channel"
        private const val CHANNEL_REMINDER = "pochacco_reminder_channel_v2"
        private const val NOTIF_ID_FOREGROUND = 1001

        private val ROOM_SANITIZE_REGEX = Regex("[.#$\\[\\]/\\s]+")
        private val WAKE_REGEX = Regex(
            "帕恰|恰恰|帕洽|趴恰|怕恰|爬恰|趴擦|帕查|巴恰|爸恰|拍恰|啪恰|帕佳|帕家|帕差|恰狗|帕狗|pochacco",
            RegexOption.IGNORE_CASE
        )
    }

    private lateinit var windowManager: WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var bubbleView: View? = null
    private var bubbleParams: WindowManager.LayoutParams? = null

    private var dismissZoneView: View? = null
    private var isHoveringDismiss = false

    // Muse-style side-key summon dock state
    private var museDockView: View? = null
    private var museAutoDismissRunnable: Runnable? = null
    private var museLongPressRunnable: Runnable? = null
    private var isMuseRecording = false
    private var latestMuseTranscript: String = ""
    private var musePochaccoAnim: AnimatorSet? = null

    private var firebasePoller: ScheduledExecutorService? = null

    private var bottomHandleView: View? = null
    private var bottomHandleParams: WindowManager.LayoutParams? = null
    private var isBottomTempSummoned = false
    private var tempSummonDismissRunnable: Runnable? = null

    // Hold-to-talk on bottom handle state
    private var isHoldToTalkRecording = false
    private var longPressStartRunnable: Runnable? = null
    private var latestHoldTranscript: String = ""

    private var chatOverlayView: View? = null
    private var chatWebView: WebView? = null
    private var isChatAttached = false
    private var isWebPageLoaded = false
    private var currentLoadedMode: String? = null
    private var pendingAutoSendText: String? = null

    private var centerReminderView: View? = null
    private var centerReminderAnim: ObjectAnimator? = null

    private var speechRecognizer: SpeechRecognizer? = null
    private var isVoiceDictating = false
    private var isWakeListening = false
    private var wakeRestartRunnable: Runnable? = null
    private var hasMicFgsCapability = false
    private var pendingMicMode: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        OverlayPrefs.ensureLowBatteryWakeMigration(this)
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        createNotificationChannels()
        startOverlayForeground()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!Settings.canDrawOverlays(this)) {
            stopSelf()
            return START_NOT_STICKY
        }

        when (intent?.action) {
            ACTION_STOP -> {
                stopAllSpeech()
                stopNativeFirebasePoller()
                removeAllViews()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_SHOW_BUBBLE -> {
                OverlayPrefs.setBubbleEnabled(this, true)
                startOverlayForeground()
                syncTriggerViews()
                syncNativeFirebasePoller()
            }
            ACTION_SUMMON_MUSE -> {
                startOverlayForeground()
                syncTriggerViews()
                syncNativeFirebasePoller()
                ensureChatOverlayView("bottom")
                showMuseDock()
            }
            ACTION_PROMOTE_MIC_AND_DICTATE -> {
                startOverlayForeground()
                val mode = pendingMicMode
                pendingMicMode = null
                when (mode) {
                    "chat" -> startDictationInternal()
                    "muse" -> if (isMuseRecording) startMuseHoldDictationInternal()
                }
            }
            ACTION_OPEN_CHAT -> {
                startOverlayForeground()
                syncTriggerViews()
                syncNativeFirebasePoller()
                val mode = intent.getStringExtra(EXTRA_MODE) ?: "bottom"
                openChatOverlay(mode)
            }
            else -> {
                startOverlayForeground()
                syncTriggerViews()
                syncNativeFirebasePoller()
                // Pre-warm hidden WebView so web settings sync immediately once configured
                ensureChatOverlayView("bottom")
                notifyOverlayVisible(false)
                syncWakeWordListener()
            }
        }
        return START_STICKY
    }

    private fun createNotificationChannels() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val overlayChannel = NotificationChannel(
            CHANNEL_OVERLAY,
            getString(R.string.overlay_channel_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "讓帕恰恰保持漂浮在桌布與語音待命"
            setShowBadge(false)
        }
        nm.createNotificationChannel(overlayChannel)

        val reminderChannel = NotificationChannel(
            CHANNEL_REMINDER,
            getString(R.string.reminder_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "帕恰恰定時提醒（支援鎖屏中央彈窗與三星手錶震動）"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 220, 120, 220, 120, 300)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(reminderChannel)
    }

    private fun startOverlayForeground() {
        val openMainIntent = Intent(this, MainActivity::class.java)
        val pendingMain = PendingIntent.getActivity(
            this,
            0,
            openMainIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val summonIntent = Intent(this, PochaccoOverlayService::class.java).apply {
            action = ACTION_OPEN_CHAT
            putExtra(EXTRA_MODE, "bottom")
        }
        val pendingSummon = PendingIntent.getService(
            this,
            1,
            summonIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val wakeActive = OverlayPrefs.isWakeWordEnabled(this) && hasMicPermission()
        val bubbleVisible = OverlayPrefs.isBubbleEnabled(this)
        val coupleCfg = OverlayPrefs.getCoupleConfig(this)
        val coupleActive = coupleCfg.enabled && coupleCfg.dbUrl.isNotBlank() && coupleCfg.roomCode.isNotBlank()

        val subtitle = when {
            !bubbleVisible && coupleActive -> "漂浮頭像已收起 · 背景雙人通知仍持續待命中"
            !bubbleVisible -> "漂浮頭像已收起 · 點下方「顯示漂浮帕恰恰」隨時叫出"
            wakeActive -> "語音喚醒待命中：喊「帕恰恰」跳出底部長按說話條"
            coupleActive -> "桌布陪伴與背景雙人通知待命中"
            else -> "點此開啟設定，或點下方按鈕直接呼叫帕恰恰"
        }

        val notifBuilder = NotificationCompat.Builder(this, CHANNEL_OVERLAY)
            .setSmallIcon(R.drawable.ic_launcher_pochacco)
            .setContentTitle("帕恰恰待命中")
            .setContentText(subtitle)
            .setContentIntent(pendingMain)
            .addAction(0, "呼叫帕恰恰", pendingSummon)
            .setOngoing(true)

        if (!bubbleVisible) {
            val showBubbleIntent = Intent(this, PochaccoOverlayService::class.java).apply {
                action = ACTION_SHOW_BUBBLE
            }
            val pendingShowBubble = PendingIntent.getService(
                this,
                2,
                showBubbleIntent,
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            )
            notifBuilder.addAction(0, "顯示漂浮帕恰恰", pendingShowBubble)
        }

        val notification: Notification = notifBuilder.build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            // Always declare MICROPHONE FGS capability whenever permission is granted!
            // Note: This does NOT open the mic, drain battery, or pause music while idle;
            // it only prevents Android 14/15 from silently muting the mic to zeros when
            // the user taps/holds the mic button inside the floating overlay.
            val wantMicFgs = hasMicPermission()
            val fgType = if (wantMicFgs) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            }
            try {
                startForeground(NOTIF_ID_FOREGROUND, notification, fgType)
                hasMicFgsCapability = wantMicFgs
            } catch (_: SecurityException) {
                hasMicFgsCapability = false
                startForeground(
                    NOTIF_ID_FOREGROUND,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            }
        } else {
            hasMicFgsCapability = hasMicPermission()
            startForeground(NOTIF_ID_FOREGROUND, notification)
        }
    }

    private fun overlayWindowType(): Int {
        return WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    }

    private fun dp(value: Int): Int {
        return (value * resources.displayMetrics.density).toInt()
    }

    private fun hasMicPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
    }

    @Suppress("DEPRECATION")
    private fun gentleHaptic(ms: Long = 45L) {
        try {
            val v = getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE))
            } else {
                v.vibrate(ms)
            }
        } catch (_: Exception) {
        }
    }

    private fun syncTriggerViews() {
        val wantBubble = OverlayPrefs.isBubbleEnabled(this)
        val wantBottom = OverlayPrefs.isBottomHandleEnabled(this) || isBottomTempSummoned

        if (wantBubble) {
            attachFloatingBubble()
        } else {
            detachFloatingBubble()
        }

        if (wantBottom) {
            attachBottomHandle()
            bottomHandleView?.visibility = if (isChatAttached) View.GONE else View.VISIBLE
        } else {
            detachBottomHandle()
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun attachFloatingBubble() {
        if (bubbleView != null) return

        val view = LayoutInflater.from(this).inflate(R.layout.view_floating_bubble, null)
        val screenWidth = resources.displayMetrics.widthPixels

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = screenWidth - dp(80)
            y = dp(180)
        }

        var initialX = 0
        var initialY = 0
        var touchX = 0f
        var touchY = 0f
        var moved = false

        view.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    initialX = params.x
                    initialY = params.y
                    touchX = event.rawX
                    touchY = event.rawY
                    moved = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (event.rawX - touchX).toInt()
                    val dy = (event.rawY - touchY).toInt()
                    if (!moved && (abs(dx) > 10 || abs(dy) > 10)) {
                        moved = true
                        showDismissZone()
                    }
                    params.x = initialX + dx
                    params.y = initialY + dy
                    try {
                        windowManager.updateViewLayout(view, params)
                    } catch (_: Exception) {
                    }
                    if (moved) {
                        val w = resources.displayMetrics.widthPixels
                        val h = resources.displayMetrics.heightPixels
                        val bubbleCx = params.x + dp(36)
                        val bubbleCy = params.y + dp(36)
                        val targetX = w / 2
                        val targetY = h - dp(86)
                        val dist = hypot((bubbleCx - targetX).toDouble(), (bubbleCy - targetY).toDouble())
                        updateDismissZoneHighlight(dist < dp(88))
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    val shouldDismiss = moved && isHoveringDismiss && event.action == MotionEvent.ACTION_UP
                    hideDismissZone()
                    if (shouldDismiss) {
                        gentleHaptic(55L)
                        OverlayPrefs.setBubbleEnabled(this, false)
                        detachFloatingBubble()
                        startOverlayForeground()
                    } else if (!moved && event.action == MotionEvent.ACTION_UP) {
                        if (isChatAttached) {
                            closeChatOverlay()
                        } else {
                            openChatOverlay("bubble")
                        }
                    } else if (moved) {
                        val w = resources.displayMetrics.widthPixels
                        val h = resources.displayMetrics.heightPixels
                        val snapRight = params.x + dp(38) >= w / 2
                        params.x = if (snapRight) w - dp(76) else dp(4)
                        params.y = params.y.coerceIn(dp(64), h - dp(160))
                        try {
                            windowManager.updateViewLayout(view, params)
                        } catch (_: Exception) {
                        }
                    }
                    true
                }
                else -> false
            }
        }

        bubbleView = view
        bubbleParams = params
        windowManager.addView(view, params)
    }

    private fun showDismissZone() {
        if (dismissZoneView != null) return
        val zone = LayoutInflater.from(this).inflate(R.layout.view_dismiss_zone, null)
        val circle = zone.findViewById<TextView>(R.id.dismissCircle)
        circle.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#AA2A2829"))
            setStroke(dp(2), Color.WHITE)
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = dp(42)
        }

        zone.alpha = 0f
        zone.translationY = dp(40).toFloat()
        dismissZoneView = zone
        isHoveringDismiss = false
        try {
            windowManager.addView(zone, params)
            zone.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(160L)
                .start()
        } catch (_: Exception) {
            dismissZoneView = null
        }
    }

    private fun updateDismissZoneHighlight(hovering: Boolean) {
        if (hovering == isHoveringDismiss) return
        isHoveringDismiss = hovering
        val zone = dismissZoneView ?: return
        val circle = zone.findViewById<TextView>(R.id.dismissCircle)
        val hint = zone.findViewById<TextView>(R.id.dismissHint)
        val palette = OverlayPrefs.getPalette(this)

        circle.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(if (hovering) palette.accent else Color.parseColor("#AA2A2829"))
            setStroke(dp(2), Color.WHITE)
        }
        val targetScale = if (hovering) 1.18f else 1.0f
        circle.animate().scaleX(targetScale).scaleY(targetScale).setDuration(120L).start()
        hint.text = if (hovering) "放開收起帕恰恰" else "拖到這裡收起"
        if (hovering) {
            gentleHaptic(30L)
        }
    }

    private fun hideDismissZone() {
        isHoveringDismiss = false
        dismissZoneView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        dismissZoneView = null
    }

    private fun detachFloatingBubble() {
        hideDismissZone()
        bubbleView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        bubbleView = null
        bubbleParams = null
    }

    // --- Muse-Style Bottom Summon Dock (Side/Power Key long-press — 0% battery drain, never pauses music!) ---

    @SuppressLint("ClickableViewAccessibility")
    private fun showMuseDock() {
        stopWakeWordListener()
        if (isChatAttached) {
            closeChatOverlay()
        }
        dismissMuseDock()
        if (!Settings.canDrawOverlays(this)) return

        gentleHaptic(45L)

        val view = LayoutInflater.from(this).inflate(R.layout.view_muse_dock, null)
        val backdrop = view.findViewById<View>(R.id.museBackdrop)
        val container = view.findViewById<View>(R.id.museContainer)
        val avatarWrap = view.findViewById<View>(R.id.museAvatarWrap)
        val imgPochacco = view.findViewById<ImageView>(R.id.imgMusePochacco)
        val txtName = view.findViewById<TextView>(R.id.txtMuseNameBadge)
        val museBar = view.findViewById<View>(R.id.museBar)

        val agentName = OverlayPrefs.getCoupleConfig(this).agentName.ifBlank { "帕恰恰" }
        txtName.text = agentName

        val palette = OverlayPrefs.getPalette(this)
        avatarWrap.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#FFF8EF"))
            setStroke(dp(2), palette.accentSoft)
        }
        txtName.background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(999).toFloat()
            setColor(Color.parseColor("#F227272B"))
        }

        // Start lively continuous idle animation (gentle float + cute head tilt + soft breathing)
        startMusePochaccoAnim(imgPochacco, excited = false)

        // Tap outside the Muse dock to dismiss cleanly
        backdrop.setOnClickListener {
            if (!isMuseRecording) {
                dismissMuseDock()
            }
        }
        // Consume clicks on container itself so tapping gap between avatar & bar doesn't dismiss
        container.setOnClickListener { }

        val holdTouchListener = View.OnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    museAutoDismissRunnable?.let { mainHandler.removeCallbacks(it) }
                    isMuseRecording = false
                    latestMuseTranscript = ""
                    val r = Runnable {
                        isMuseRecording = true
                        gentleHaptic(55L)
                        updateMuseBarVisual(recording = true, label = "正在聽... 放開送出")
                        startMusePochaccoAnim(imgPochacco, excited = true)
                        startMuseHoldDictation()
                    }
                    museLongPressRunnable = r
                    mainHandler.postDelayed(r, 180L)
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    museLongPressRunnable?.let { mainHandler.removeCallbacks(it) }
                    museLongPressRunnable = null

                    if (isMuseRecording) {
                        isMuseRecording = false
                        updateMuseBarVisual(recording = true, label = "整理中...")
                        startMusePochaccoAnim(imgPochacco, excited = false)
                        finishMuseHoldDictation()
                    } else if (event.action == MotionEvent.ACTION_UP) {
                        dismissMuseDock()
                        openChatOverlay("bottom")
                    } else {
                        scheduleMuseAutoDismiss(12000L)
                    }
                    true
                }
                else -> false
            }
        }

        museBar.setOnTouchListener(holdTouchListener)
        avatarWrap.setOnTouchListener(holdTouchListener)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM
        }

        museDockView = view
        updateMuseBarVisual(recording = false, label = "按住說話，或點一下打字...")

        container.alpha = 0f
        container.translationY = dp(84).toFloat()
        try {
            windowManager.addView(view, params)
            container.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(210L)
                .start()
            scheduleMuseAutoDismiss(15000L)
        } catch (_: Exception) {
            museDockView = null
        }
    }

    private fun startMusePochaccoAnim(img: ImageView, excited: Boolean) {
        musePochaccoAnim?.cancel()
        musePochaccoAnim = null
        img.translationY = 0f
        img.rotation = 0f
        img.scaleX = 1f
        img.scaleY = 1f

        val interp = AccelerateDecelerateInterpolator()
        val bounceY = ObjectAnimator.ofFloat(
            img,
            "translationY",
            0f,
            if (excited) -12f else -6f,
            0f
        ).apply {
            duration = if (excited) 520L else 1280L
            repeatCount = ValueAnimator.INFINITE
            interpolator = interp
        }
        val tilt = ObjectAnimator.ofFloat(
            img,
            "rotation",
            if (excited) -8f else -5f,
            if (excited) 8f else 5f,
            if (excited) -8f else -5f
        ).apply {
            duration = if (excited) 640L else 1680L
            repeatCount = ValueAnimator.INFINITE
            interpolator = interp
        }
        val sx = ObjectAnimator.ofFloat(
            img,
            "scaleX",
            if (excited) 1.02f else 1.0f,
            if (excited) 1.09f else 1.045f,
            if (excited) 1.02f else 1.0f
        ).apply {
            duration = if (excited) 520L else 1280L
            repeatCount = ValueAnimator.INFINITE
            interpolator = interp
        }
        val sy = ObjectAnimator.ofFloat(
            img,
            "scaleY",
            if (excited) 1.02f else 1.0f,
            if (excited) 1.09f else 1.045f,
            if (excited) 1.02f else 1.0f
        ).apply {
            duration = if (excited) 520L else 1280L
            repeatCount = ValueAnimator.INFINITE
            interpolator = interp
        }

        musePochaccoAnim = AnimatorSet().apply {
            playTogether(bounceY, tilt, sx, sy)
            start()
        }
    }

    private fun updateMuseBarVisual(recording: Boolean, label: String) {
        val root = museDockView ?: return
        val avatarWrap = root.findViewById<View>(R.id.museAvatarWrap)
        val bar = root.findViewById<View>(R.id.museBar)
        val txt = root.findViewById<TextView>(R.id.txtMusePrompt)
        val micWrap = root.findViewById<View>(R.id.museMicWrap)
        val palette = OverlayPrefs.getPalette(this)

        avatarWrap.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(Color.parseColor("#FFF8EF"))
            setStroke(dp(if (recording) 3 else 2), if (recording) palette.accent else palette.accentSoft)
        }

        bar.background = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(28).toFloat()
            if (recording) {
                setColor(palette.accent)
                setStroke(dp(2), Color.WHITE)
            } else {
                setColor(Color.parseColor("#EB1E1E22"))
                setStroke(dp(1), Color.parseColor("#38FFFFFF"))
            }
        }
        micWrap.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(if (recording) Color.parseColor("#38FFFFFF") else Color.parseColor("#1FFFFFFF"))
        }
        txt.text = label
        txt.setTextColor(if (recording) Color.WHITE else Color.parseColor("#DCDCE0"))
    }

    private fun scheduleMuseAutoDismiss(delayMs: Long) {
        museAutoDismissRunnable?.let { mainHandler.removeCallbacks(it) }
        val r = Runnable {
            if (!isMuseRecording && !isVoiceDictating) {
                dismissMuseDock()
            }
        }
        museAutoDismissRunnable = r
        mainHandler.postDelayed(r, delayMs)
    }

    private fun promoteMicFgsAndRun(mode: String) {
        pendingMicMode = mode
        val i = Intent(this, AssistLaunchActivity::class.java).apply {
            putExtra(AssistLaunchActivity.EXTRA_PROMOTE_MIC, true)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        }
        try {
            startActivity(i)
        } catch (_: Exception) {
            pendingMicMode = null
            if (mode == "chat") startDictationInternal() else startMuseHoldDictationInternal()
        }
    }

    private fun startMuseHoldDictation() {
        stopWakeWordListener()
        if (!hasMicPermission()) {
            updateMuseBarVisual(recording = false, label = "請先開啟麥克風權限")
            scheduleMuseAutoDismiss(3000L)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && !hasMicFgsCapability) {
            promoteMicFgsAndRun("muse")
            return
        }
        startMuseHoldDictationInternal()
    }

    private fun startMuseHoldDictationInternal() {
        val sr = recreateSpeechRecognizer()
        if (sr == null) {
            updateMuseBarVisual(recording = false, label = "語音服務不可用，點一下直接打字")
            scheduleMuseAutoDismiss(4000L)
            return
        }

        isVoiceDictating = true
        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}

            override fun onError(error: Int) {
                isVoiceDictating = false
                releaseSpeechRecognizerIfIdle()
                if (latestMuseTranscript.isNotBlank()) {
                    deliverMuseHoldResult(latestMuseTranscript)
                } else {
                    updateMuseBarVisual(recording = false, label = "沒聽清楚，再按住說一次")
                    scheduleMuseAutoDismiss(8000L)
                }
            }

            override fun onResults(results: Bundle?) {
                isVoiceDictating = false
                releaseSpeechRecognizerIfIdle()
                val best = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull().orEmpty().trim()
                val finalText = best.ifBlank { latestMuseTranscript }
                if (finalText.isNotBlank()) {
                    deliverMuseHoldResult(finalText)
                } else {
                    updateMuseBarVisual(recording = false, label = "沒聽到聲音，再按住說一次")
                    scheduleMuseAutoDismiss(8000L)
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val partial = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull().orEmpty().trim()
                if (partial.isNotBlank()) {
                    latestMuseTranscript = partial
                    updateMuseBarVisual(recording = true, label = partial)
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        try {
            sr.startListening(buildSpeechIntent(false))
        } catch (_: Exception) {
            isVoiceDictating = false
            releaseSpeechRecognizerIfIdle()
            updateMuseBarVisual(recording = false, label = "啟動語音失敗，點一下改用打字")
            scheduleMuseAutoDismiss(5000L)
        }
    }

    private fun finishMuseHoldDictation() {
        try {
            speechRecognizer?.stopListening()
        } catch (_: Exception) {
        }
        mainHandler.postDelayed({
            if (isVoiceDictating && museDockView != null) {
                isVoiceDictating = false
                if (latestMuseTranscript.isNotBlank()) {
                    deliverMuseHoldResult(latestMuseTranscript)
                } else {
                    updateMuseBarVisual(recording = false, label = "按住說話，或點一下打字...")
                    scheduleMuseAutoDismiss(8000L)
                }
            }
        }, 1400L)
    }

    private fun deliverMuseHoldResult(spokenText: String) {
        latestMuseTranscript = ""
        dismissMuseDock()
        openChatOverlay("bottom", autoSendText = spokenText)
    }

    private fun dismissMuseDock() {
        museAutoDismissRunnable?.let { mainHandler.removeCallbacks(it) }
        museAutoDismissRunnable = null
        museLongPressRunnable?.let { mainHandler.removeCallbacks(it) }
        museLongPressRunnable = null
        musePochaccoAnim?.cancel()
        musePochaccoAnim = null
        isMuseRecording = false
        museDockView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        museDockView = null
        syncWakeWordListener()
    }

    // --- Bottom Hold-to-Talk Bar (enabled permanently if user toggles it on) ---

    private fun showSummonedBottomBar() {
        showMuseDock()
    }

    private fun resetTempBottomAutoHide(delayMs: Long) {
        tempSummonDismissRunnable?.let { mainHandler.removeCallbacks(it) }
        if (!isBottomTempSummoned) return
        val r = Runnable {
            if (!isHoldToTalkRecording) {
                isBottomTempSummoned = false
                if (!OverlayPrefs.isBottomHandleEnabled(this)) {
                    detachBottomHandle()
                } else {
                    updateBottomBarVisual(recording = false, label = "按住說話 · 點一下開對話")
                }
                syncWakeWordListener()
            }
        }
        tempSummonDismissRunnable = r
        mainHandler.postDelayed(r, delayMs)
    }

    private fun updateBottomBarVisual(recording: Boolean, label: String) {
        val root = bottomHandleView ?: return
        val txt = root.findViewById<TextView>(R.id.txtBottomHandleLabel)
        val palette = OverlayPrefs.getPalette(this)
        val bg = GradientDrawable().apply {
            shape = GradientDrawable.RECTANGLE
            cornerRadius = dp(999).toFloat()
            if (recording) {
                setColor(palette.accent)
                setStroke(dp(2), Color.WHITE)
            } else {
                setColor(Color.parseColor("#F5FFFFFF"))
                setStroke(dp(2), palette.accent)
            }
        }
        root.background = bg
        txt.text = label
        txt.setTextColor(if (recording) Color.WHITE else ContextCompat.getColor(this, R.color.pochacco_ink))
    }

    private fun applyNativeTheme() {
        val palette = OverlayPrefs.getPalette(this)
        chatOverlayView?.let { container ->
            container.findViewById<View>(R.id.overlayTopBar)?.setBackgroundColor(palette.accentSoft)
            container.findViewById<TextView>(R.id.txtOverlayTopTitle)?.setTextColor(palette.accentDeep)
            container.findViewById<TextView>(R.id.btnCloseOverlaySheet)?.setTextColor(palette.accentDeep)
            val card = container.findViewById<View>(R.id.overlayCard)
            card?.background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(26).toFloat()
                setColor(palette.cardBg)
                setStroke(dp(2), palette.accentSoft)
            }
        }
        if (bottomHandleView != null && !isHoldToTalkRecording) {
            val txt = bottomHandleView?.findViewById<TextView>(R.id.txtBottomHandleLabel)?.text?.toString()
                ?: "按住說話 · 點一下開對話"
            updateBottomBarVisual(recording = false, label = txt)
        }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun attachBottomHandle() {
        if (bottomHandleView != null) return

        val view = LayoutInflater.from(this).inflate(R.layout.view_bottom_handle, null)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = dp(12)
        }

        view.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    tempSummonDismissRunnable?.let { mainHandler.removeCallbacks(it) }
                    isHoldToTalkRecording = false
                    latestHoldTranscript = ""
                    val r = Runnable {
                        isHoldToTalkRecording = true
                        gentleHaptic(60L)
                        updateBottomBarVisual(recording = true, label = "🔴 正在聽... 放開送出")
                        startHoldToTalkDictation()
                    }
                    longPressStartRunnable = r
                    // Hold for >= 220ms enters Hold-to-Talk voice mode!
                    mainHandler.postDelayed(r, 220L)
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    longPressStartRunnable?.let { mainHandler.removeCallbacks(it) }
                    longPressStartRunnable = null

                    if (isHoldToTalkRecording) {
                        isHoldToTalkRecording = false
                        updateBottomBarVisual(recording = true, label = "✨ 整理中...")
                        finishHoldToTalkDictation()
                    } else {
                        // Short tap opens chat directly for typing!
                        isBottomTempSummoned = false
                        if (!OverlayPrefs.isBottomHandleEnabled(this)) {
                            detachBottomHandle()
                        }
                        openChatOverlay("bottom")
                    }
                    true
                }
                else -> false
            }
        }

        bottomHandleView = view
        bottomHandleParams = params
        windowManager.addView(view, params)
    }

    private fun detachBottomHandle() {
        tempSummonDismissRunnable?.let { mainHandler.removeCallbacks(it) }
        tempSummonDismissRunnable = null
        longPressStartRunnable?.let { mainHandler.removeCallbacks(it) }
        longPressStartRunnable = null
        bottomHandleView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        bottomHandleView = null
        bottomHandleParams = null
    }

    private fun startHoldToTalkDictation() {
        stopWakeWordListener()
        if (!hasMicPermission()) {
            updateBottomBarVisual(recording = false, label = "請先開啟麥克風權限")
            resetTempBottomAutoHide(3000L)
            return
        }
        val sr = ensureSpeechRecognizer()
        if (sr == null) {
            updateBottomBarVisual(recording = false, label = "語音服務不可用")
            resetTempBottomAutoHide(3000L)
            return
        }
        try {
            sr.cancel()
        } catch (_: Exception) {
        }

        isVoiceDictating = true
        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}

            override fun onError(error: Int) {
                isVoiceDictating = false
                if (latestHoldTranscript.isNotBlank()) {
                    deliverHoldToTalkResult(latestHoldTranscript)
                } else {
                    updateBottomBarVisual(recording = false, label = "沒聽清楚，再按住說一次 🎙️")
                    resetTempBottomAutoHide(8000L)
                }
            }

            override fun onResults(results: Bundle?) {
                isVoiceDictating = false
                val best = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull().orEmpty().trim()
                val finalText = best.ifBlank { latestHoldTranscript }
                if (finalText.isNotBlank()) {
                    deliverHoldToTalkResult(finalText)
                } else {
                    updateBottomBarVisual(recording = false, label = "沒聽到聲音，再試一次 🎙️")
                    resetTempBottomAutoHide(8000L)
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val partial = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.firstOrNull().orEmpty().trim()
                if (partial.isNotBlank()) {
                    latestHoldTranscript = partial
                    updateBottomBarVisual(recording = true, label = "🎙️ $partial")
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        try {
            sr.startListening(buildSpeechIntent(false))
        } catch (_: Exception) {
            isVoiceDictating = false
            updateBottomBarVisual(recording = false, label = "啟動語音失敗，點一下開對話")
            resetTempBottomAutoHide(5000L)
        }
    }

    private fun finishHoldToTalkDictation() {
        try {
            speechRecognizer?.stopListening()
        } catch (_: Exception) {
        }
        // Safety timeout: if Android ASR doesn't emit onResults within 1.4s after release, use partial text!
        mainHandler.postDelayed({
            if (isVoiceDictating) {
                isVoiceDictating = false
                if (latestHoldTranscript.isNotBlank()) {
                    deliverHoldToTalkResult(latestHoldTranscript)
                } else {
                    updateBottomBarVisual(recording = false, label = "按住我說話 🎙️")
                    resetTempBottomAutoHide(8000L)
                }
            }
        }, 1400L)
    }

    private fun deliverHoldToTalkResult(spokenText: String) {
        latestHoldTranscript = ""
        isBottomTempSummoned = false
        if (!OverlayPrefs.isBottomHandleEnabled(this)) {
            detachBottomHandle()
        } else {
            updateBottomBarVisual(recording = false, label = "按住說話 · 點一下開對話")
        }
        openChatOverlay("bottom", autoSendText = spokenText)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun ensureChatOverlayView(mode: String) {
        if (chatOverlayView == null) {
            val container = LayoutInflater.from(this).inflate(R.layout.view_overlay_chat, null)
            val backdrop = container.findViewById<View>(R.id.overlayBackdrop)
            val btnClose = container.findViewById<TextView>(R.id.btnCloseOverlaySheet)
            val webView = container.findViewById<WebView>(R.id.overlayWebView)

            backdrop.setOnClickListener { closeChatOverlay() }
            btnClose.setOnClickListener { closeChatOverlay() }

            ViewCompat.setOnApplyWindowInsetsListener(backdrop) { v, insets ->
                val sysBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
                val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
                val imeVisible = ime.bottom > sysBars.bottom
                val bottomPad = maxOf(sysBars.bottom, ime.bottom) + dp(8)
                val topPad = if (imeVisible) {
                    sysBars.top + dp(10)
                } else {
                    sysBars.top + dp(54)
                }
                v.setPadding(dp(10), topPad, dp(10), bottomPad)
                insets
            }

            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)
            webView.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            webView.webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    isWebPageLoaded = true
                    notifyOverlayVisible(isChatAttached)
                    flushPendingAutoSend()
                }
            }
            webView.webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    request?.grant(request.resources)
                }
            }
            webView.addJavascriptInterface(PochaccoJsBridge(), "PochaccoAndroid")

            chatOverlayView = container
            chatWebView = webView
            applyNativeTheme()
        }

        val targetUrl = "$BASE_URL?embed=$mode"
        if (currentLoadedMode != mode) {
            currentLoadedMode = mode
            isWebPageLoaded = false
            chatWebView?.loadUrl(targetUrl)
        }
    }

    private fun notifyOverlayVisible(visible: Boolean) {
        chatWebView?.evaluateJavascript(
            "window.__onPochaccoOverlayVisible && window.__onPochaccoOverlayVisible($visible);",
            null
        )
    }

    private fun flushPendingAutoSend() {
        val text = pendingAutoSendText ?: return
        if (!isWebPageLoaded) return
        pendingAutoSendText = null
        val safe = JSONObject.quote(text)
        mainHandler.postDelayed({
            chatWebView?.evaluateJavascript(
                "window.__onPochaccoAutoSend && window.__onPochaccoAutoSend($safe);",
                null
            )
        }, 450L)
    }

    private fun openChatOverlay(mode: String, autoSendText: String? = null) {
        dismissMuseDock()
        dismissCenterReminderPopup()
        stopWakeWordListener()
        if (!autoSendText.isNullOrBlank()) {
            pendingAutoSendText = autoSendText
        }
        ensureChatOverlayView(mode)

        bottomHandleView?.visibility = View.GONE

        if (!isChatAttached) {
            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                overlayWindowType(),
                WindowManager.LayoutParams.FLAG_DIM_BEHIND,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.BOTTOM
                dimAmount = 0.28f
                softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
            }

            chatOverlayView?.let {
                windowManager.addView(it, params)
                ViewCompat.requestApplyInsets(it)
                isChatAttached = true
                chatWebView?.onResume()
                notifyOverlayVisible(true)
            }
        }

        if (isWebPageLoaded) {
            flushPendingAutoSend()
        }
    }

    private fun closeChatOverlay() {
        stopDictation()
        if (!isChatAttached) return
        notifyOverlayVisible(false)
        chatOverlayView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        isChatAttached = false
        if (OverlayPrefs.isBottomHandleEnabled(this)) {
            bottomHandleView?.visibility = View.VISIBLE
        }
        mainHandler.postDelayed({ syncWakeWordListener() }, 1000L)
    }

    // --- Center-Screen Big Pochacco Reminder Pop-up (Unlocked Wallpaper & Lock Screen!) ---

    private fun showCenterReminderPopup(title: String, body: String) {
        dismissCenterReminderPopup()
        if (!Settings.canDrawOverlays(this)) return

        val palette = OverlayPrefs.getPalette(this)
        val view = LayoutInflater.from(this).inflate(R.layout.activity_reminder_alert, null)
        val txtTitle = view.findViewById<TextView>(R.id.txtReminderTitle)
        txtTitle.text = title
        txtTitle.setTextColor(palette.accentDeep)
        view.findViewById<TextView>(R.id.txtReminderBody).text = body

        val img = view.findViewById<ImageView>(R.id.imgReminderPochacco)
        centerReminderAnim = ObjectAnimator.ofFloat(img, "translationY", 0f, -22f, 0f).apply {
            duration = 900
            repeatCount = ValueAnimator.INFINITE
            start()
        }

        view.findViewById<View>(R.id.reminderPopupBackdrop).setOnClickListener {
            dismissCenterReminderPopup()
        }
        val btnOk = view.findViewById<Button>(R.id.btnReminderOk)
        btnOk.backgroundTintList = ColorStateList.valueOf(palette.accent)
        btnOk.setOnClickListener {
            dismissCenterReminderPopup()
        }
        val btnChat = view.findViewById<Button>(R.id.btnReminderChat)
        btnChat.backgroundTintList = ColorStateList.valueOf(palette.accentSoft)
        btnChat.setTextColor(palette.accentDeep)
        btnChat.setOnClickListener {
            dismissCenterReminderPopup()
            openChatOverlay("bottom")
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayWindowType(),
            WindowManager.LayoutParams.FLAG_DIM_BEHIND,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.CENTER
            dimAmount = 0.45f
        }

        centerReminderView = view
        try {
            windowManager.addView(view, params)
        } catch (_: Exception) {
            centerReminderView = null
        }
    }

    private fun dismissCenterReminderPopup() {
        centerReminderAnim?.cancel()
        centerReminderAnim = null
        centerReminderView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        centerReminderView = null
    }

    @Suppress("DEPRECATION")
    private fun fireNativeReminderNotification(title: String, body: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val alertIntent = Intent(this, ReminderAlertActivity::class.java).apply {
            putExtra(ReminderAlertActivity.EXTRA_TITLE, title)
            putExtra(ReminderAlertActivity.EXTRA_BODY, body)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val reqCode = (System.currentTimeMillis() % 10000).toInt()
        val fullScreenPI = PendingIntent.getActivity(
            this,
            reqCode,
            alertIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val notifId = (System.currentTimeMillis() % 100000).toInt()
        val notif = NotificationCompat.Builder(this, CHANNEL_REMINDER)
            .setSmallIcon(R.drawable.ic_launcher_pochacco)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setTimeoutAfter(3000L)
            .setContentIntent(fullScreenPI)
            .setFullScreenIntent(fullScreenPI, true)
            .build()

        nm.notify(notifId, notif)
        // Belt-and-suspenders auto-dismiss after 3.2s so Samsung notification bar stays clean!
        mainHandler.postDelayed({
            try {
                nm.cancel(notifId)
            } catch (_: Exception) {
            }
        }, 3200L)

        val km = getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val isLockedOrOff = km.isKeyguardLocked || !pm.isInteractive

        if (isLockedOrOff) {
            try {
                val wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "PochaccoAgent:ReminderWake"
                )
                wl.acquire(4500L)
            } catch (_: Exception) {
            }
            try {
                startActivity(alertIntent)
            } catch (_: Exception) {
            }
        } else {
            showCenterReminderPopup(title, body)
        }
    }

    // --- Native SpeechRecognizer: In-chat Mic & Background Wake Word ("帕恰恰") ---

    private fun ensureSpeechRecognizer(): SpeechRecognizer? {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return null
        if (speechRecognizer == null) {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this)
        }
        return speechRecognizer
    }

    private fun recreateSpeechRecognizer(): SpeechRecognizer? {
        if (!SpeechRecognizer.isRecognitionAvailable(this)) return null
        try {
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this)
        return speechRecognizer
    }

    private fun releaseSpeechRecognizerIfIdle() {
        if (isVoiceDictating || isWakeListening) return
        try {
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = null
    }

    private fun buildSpeechIntent(forWakeWord: Boolean): Intent {
        return Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, "zh-TW")
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "zh-TW")
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            if (forWakeWord) {
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L)
            }
        }
    }

    private fun pushVoiceResultToWeb(text: String, isFinal: Boolean) {
        val safeText = JSONObject.quote(text)
        chatWebView?.evaluateJavascript(
            "window.__onPochaccoVoiceResult && window.__onPochaccoVoiceResult($safeText, $isFinal);",
            null
        )
    }

    private fun pushVoiceStateToWeb(listening: Boolean, errorMsg: String? = null) {
        val safeErr = if (errorMsg != null) JSONObject.quote(errorMsg) else "undefined"
        chatWebView?.evaluateJavascript(
            "window.__onPochaccoVoiceState && window.__onPochaccoVoiceState($listening, $safeErr);",
            null
        )
    }

    private fun startDictation() {
        stopWakeWordListener()

        if (!hasMicPermission()) {
            pushVoiceStateToWeb(false, "請先回「帕恰恰 AI」主畫面點「開啟通知與麥克風權限」喔！")
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE && !hasMicFgsCapability) {
            promoteMicFgsAndRun("chat")
            return
        }

        startDictationInternal()
    }

    private fun startDictationInternal() {
        val sr = recreateSpeechRecognizer()
        if (sr == null) {
            pushVoiceStateToWeb(false, "手機目前未啟用 Google 語音辨識服務")
            return
        }

        isVoiceDictating = true
        pushVoiceStateToWeb(true)

        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                pushVoiceStateToWeb(true)
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}

            override fun onEndOfSpeech() {
                isVoiceDictating = false
                pushVoiceStateToWeb(false)
            }

            override fun onError(error: Int) {
                isVoiceDictating = false
                releaseSpeechRecognizerIfIdle()
                val msg = when (error) {
                    SpeechRecognizer.ERROR_AUDIO -> "麥克風錄音忙碌中，請再試一次"
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "請先開啟麥克風權限"
                    SpeechRecognizer.ERROR_NO_MATCH,
                    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "沒有聽到聲音，再點一次麥克風說話吧！"
                    else -> "語音辨識暫時失敗（$error），請再試一次"
                }
                pushVoiceStateToWeb(false, msg)
            }

            override fun onResults(results: Bundle?) {
                isVoiceDictating = false
                releaseSpeechRecognizerIfIdle()
                val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val best = list?.firstOrNull().orEmpty().trim()
                if (best.isNotEmpty()) {
                    pushVoiceResultToWeb(best, true)
                } else {
                    pushVoiceStateToWeb(false, "沒聽清楚，再說一次試試看！")
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val partial = list?.firstOrNull().orEmpty().trim()
                if (partial.isNotEmpty()) {
                    pushVoiceResultToWeb(partial, false)
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        try {
            sr.startListening(buildSpeechIntent(false))
        } catch (e: Exception) {
            isVoiceDictating = false
            releaseSpeechRecognizerIfIdle()
            pushVoiceStateToWeb(false, "無法啟動語音辨識：${e.message}")
        }
    }

    private fun stopDictation() {
        if (!isVoiceDictating) return
        isVoiceDictating = false
        try {
            speechRecognizer?.stopListening()
        } catch (_: Exception) {
        }
        releaseSpeechRecognizerIfIdle()
        pushVoiceStateToWeb(false)
    }

    private fun syncWakeWordListener() {
        val wantWake = OverlayPrefs.isWakeWordEnabled(this)
        if (!wantWake || isChatAttached || museDockView != null || isVoiceDictating || isBottomTempSummoned || !hasMicPermission()) {
            stopWakeWordListener()
            return
        }
        if (isWakeListening) return
        startWakeWordCycle()
    }

    private fun startWakeWordCycle() {
        if (!OverlayPrefs.isWakeWordEnabled(this) || isChatAttached || museDockView != null || isVoiceDictating || isBottomTempSummoned || !hasMicPermission()) {
            isWakeListening = false
            return
        }
        val sr = ensureSpeechRecognizer() ?: return
        isWakeListening = true

        sr.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}

            override fun onError(error: Int) {
                isWakeListening = false
                val delayMs = if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) 2200L else 1100L
                scheduleWakeRestart(delayMs)
            }

            override fun onResults(results: Bundle?) {
                isWakeListening = false
                val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: emptyList()
                if (list.any { WAKE_REGEX.containsMatchIn(it) }) {
                    // Pop up ONLY the cute bottom Hold-to-Talk bar first (not full chat!)
                    showSummonedBottomBar()
                } else {
                    scheduleWakeRestart(900L)
                }
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val list = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION) ?: emptyList()
                if (list.any { WAKE_REGEX.containsMatchIn(it) }) {
                    stopWakeWordListener()
                    showSummonedBottomBar()
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        try {
            sr.startListening(buildSpeechIntent(true))
        } catch (_: Exception) {
            isWakeListening = false
            scheduleWakeRestart(2200L)
        }
    }

    private fun scheduleWakeRestart(delayMs: Long) {
        wakeRestartRunnable?.let { mainHandler.removeCallbacks(it) }
        val r = Runnable { syncWakeWordListener() }
        wakeRestartRunnable = r
        mainHandler.postDelayed(r, delayMs)
    }

    private fun stopWakeWordListener() {
        wakeRestartRunnable?.let { mainHandler.removeCallbacks(it) }
        wakeRestartRunnable = null
        if (!isWakeListening) return
        isWakeListening = false
        try {
            speechRecognizer?.cancel()
        } catch (_: Exception) {
        }
    }

    private fun stopAllSpeech() {
        stopWakeWordListener()
        stopDictation()
        try {
            speechRecognizer?.destroy()
        } catch (_: Exception) {
        }
        speechRecognizer = null
    }

    // --- Pure Native Kotlin Background Firebase Sync (Works even when bubble is dismissed or app is closed!) ---

    private fun syncNativeFirebasePoller() {
        val cfg = OverlayPrefs.getCoupleConfig(this)
        val ready = cfg.enabled && cfg.dbUrl.isNotBlank() && cfg.roomCode.isNotBlank()
        if (!ready) {
            stopNativeFirebasePoller()
            return
        }
        if (firebasePoller != null && !firebasePoller!!.isShutdown) return

        val exec = Executors.newSingleThreadScheduledExecutor()
        firebasePoller = exec
        exec.scheduleWithFixedDelay(
            {
                try {
                    pollFirebaseOnce()
                } catch (_: Exception) {
                }
            },
            1L,
            4L,
            TimeUnit.SECONDS
        )
    }

    private fun stopNativeFirebasePoller() {
        try {
            firebasePoller?.shutdownNow()
        } catch (_: Exception) {
        }
        firebasePoller = null
    }

    private fun formatPersonLabel(person: String, cfg: CoupleSyncConfig): String {
        val emoji = if (person == "me") "👩" else "🧑"
        if (person == cfg.myRole) return "$emoji 我"
        val otherName = if (person == "me") {
            if (cfg.meName.isNotBlank() && cfg.meName != "我") cfg.meName else "女朋友"
        } else {
            if (cfg.partnerName.isNotBlank() && cfg.partnerName != "我") cfg.partnerName else "男朋友"
        }
        return "$emoji $otherName"
    }

    private fun formatTargetLabel(target: String, cfg: CoupleSyncConfig): String {
        if (target == "both") return "兩個人"
        return formatPersonLabel(target, cfg)
    }

    private fun pollFirebaseOnce() {
        val cfg = OverlayPrefs.getCoupleConfig(this)
        if (!cfg.enabled || cfg.dbUrl.isBlank() || cfg.roomCode.isBlank()) return

        var base = cfg.dbUrl.trim().trimEnd('/')
        if (!base.startsWith("http://", ignoreCase = true) && !base.startsWith("https://", ignoreCase = true)) {
            base = "https://$base"
        }
        val safeRoom = ROOM_SANITIZE_REGEX.replace(cfg.roomCode.trim(), "-").take(48)
        if (safeRoom.length < 3) return
        val encodedRoom = URLEncoder.encode(safeRoom, "UTF-8").replace("+", "%20")
        val endpoint = "$base/rooms/$encodedRoom.json"

        var conn: HttpURLConnection? = null
        val body: String
        try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 5000
                readTimeout = 5000
                setRequestProperty("Accept", "application/json")
            }
            if (conn.responseCode !in 200..299) return
            body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
        } finally {
            conn?.disconnect()
        }

        val trimmed = body.trim()
        if (trimmed.isEmpty() || trimmed == "null" || !trimmed.startsWith("{")) return

        val root = JSONObject(trimmed)
        val now = System.currentTimeMillis()

        // 1. Check incoming partner pings ("傳愛你給女朋友 / 男朋友")
        val pingsObj = root.optJSONObject("pings")
        if (pingsObj != null) {
            val keys = pingsObj.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                val p = pingsObj.optJSONObject(key) ?: continue
                val id = p.optString("id", key).ifBlank { key }
                val from = p.optString("from", "")
                val to = p.optString("to", "")
                val text = p.optString("text", "").trim()
                val createdAt = p.optLong("createdAt", 0L)

                if (text.isEmpty() || from.isEmpty()) continue
                if (from == cfg.myRole) continue
                if (to != cfg.myRole && to != "both") continue
                if (createdAt > 0L && now - createdAt >= 30 * 60_000L) continue
                if (OverlayPrefs.hasSeenPing(this, id)) continue

                OverlayPrefs.markPingSeen(this, id)
                val senderLabel = formatPersonLabel(from, cfg)
                val notifTitle = "$senderLabel 託${cfg.agentName}對你說"
                mainHandler.post {
                    fireNativeReminderNotification(notifTitle, text)
                }
            }
        }

        // 2. Check due shared reminders aimed at this phone's user or 'both'
        val remList = mutableListOf<JSONObject>()
        val rawRems = root.opt("reminders")
        when (rawRems) {
            is JSONArray -> {
                for (i in 0 until rawRems.length()) {
                    rawRems.optJSONObject(i)?.let { remList.add(it) }
                }
            }
            is JSONObject -> {
                val keys = rawRems.keys()
                while (keys.hasNext()) {
                    rawRems.optJSONObject(keys.next())?.let { remList.add(it) }
                }
            }
        }

        for (r in remList) {
            val id = r.optString("id", "").trim()
            val titleText = r.optString("title", "").trim()
            val completed = r.optBoolean("completed", false)
            val triggerAt = r.optLong("triggerAt", 0L)
            val target = r.optString("target", "both")

            if (id.isEmpty() || titleText.isEmpty() || completed || triggerAt <= 0L) continue
            if (triggerAt > now) continue
            if (now - triggerAt >= 30 * 60_000L) continue
            if (target != cfg.myRole && target != "both") continue
            if (OverlayPrefs.hasNotifiedReminder(this, id)) continue

            OverlayPrefs.markReminderNotified(this, id)
            val who = formatTargetLabel(target, cfg)
            val notifTitle = "${cfg.agentName}提醒（給 $who）"
            mainHandler.post {
                fireNativeReminderNotification(notifTitle, titleText)
            }
        }
    }

    inner class PochaccoJsBridge {
        @JavascriptInterface
        fun closeOverlay() {
            mainHandler.post { closeChatOverlay() }
        }

        @JavascriptInterface
        fun notifyReminder(title: String, body: String) {
            mainHandler.post { fireNativeReminderNotification(title, body) }
        }

        @JavascriptInterface
        fun isNotificationGranted(): Boolean {
            return NotificationManagerCompat.from(this@PochaccoOverlayService).areNotificationsEnabled()
        }

        @JavascriptInterface
        fun openNotificationSettings() {
            mainHandler.post {
                closeChatOverlay()
                val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
            }
        }

        @JavascriptInterface
        fun startVoiceInput() {
            mainHandler.post { startDictation() }
        }

        @JavascriptInterface
        fun stopVoiceInput() {
            mainHandler.post { stopDictation() }
        }

        @JavascriptInterface
        fun getOverlayState(): String {
            val obj = JSONObject().apply {
                put("bubble", OverlayPrefs.isBubbleEnabled(this@PochaccoOverlayService))
                put("bottom", OverlayPrefs.isBottomHandleEnabled(this@PochaccoOverlayService))
                put("wakeWord", OverlayPrefs.isWakeWordEnabled(this@PochaccoOverlayService))
            }
            return obj.toString()
        }

        @JavascriptInterface
        fun setOverlayOption(key: String, enabled: Boolean) {
            mainHandler.post {
                when (key) {
                    "bubble" -> OverlayPrefs.setBubbleEnabled(this@PochaccoOverlayService, enabled)
                    "bottom" -> OverlayPrefs.setBottomHandleEnabled(this@PochaccoOverlayService, enabled)
                    "wakeWord" -> OverlayPrefs.setWakeWordEnabled(this@PochaccoOverlayService, enabled)
                }
                startOverlayForeground()
                syncTriggerViews()
                syncWakeWordListener()
            }
        }

        @JavascriptInterface
        fun setTheme(theme: String) {
            mainHandler.post {
                OverlayPrefs.setTheme(this@PochaccoOverlayService, theme)
                applyNativeTheme()
            }
        }

        @JavascriptInterface
        fun syncCoupleConfig(
            dbUrl: String,
            roomCode: String,
            person: String,
            enabled: Boolean,
            meName: String,
            partnerName: String,
            agentName: String
        ) {
            OverlayPrefs.saveCoupleConfig(
                this@PochaccoOverlayService,
                CoupleSyncConfig(
                    dbUrl = dbUrl,
                    roomCode = roomCode,
                    myRole = person,
                    enabled = enabled,
                    meName = meName,
                    partnerName = partnerName,
                    agentName = agentName
                )
            )
            mainHandler.post {
                startOverlayForeground()
                syncNativeFirebasePoller()
            }
        }

        @JavascriptInterface
        fun isNativeSyncActive(): Boolean {
            val cfg = OverlayPrefs.getCoupleConfig(this@PochaccoOverlayService)
            return cfg.enabled && cfg.dbUrl.isNotBlank() && cfg.roomCode.isNotBlank()
        }

        @JavascriptInterface
        fun openSettingsActivity() {
            mainHandler.post {
                closeChatOverlay()
                val i = Intent(this@PochaccoOverlayService, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(i)
            }
        }
    }

    private fun removeAllViews() {
        dismissMuseDock()
        dismissCenterReminderPopup()
        closeChatOverlay()
        detachFloatingBubble()
        detachBottomHandle()
        chatWebView?.destroy()
        chatWebView = null
        chatOverlayView = null
    }

    override fun onDestroy() {
        stopAllSpeech()
        stopNativeFirebasePoller()
        removeAllViews()
        super.onDestroy()
    }
}

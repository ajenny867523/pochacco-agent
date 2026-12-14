package com.pochacco.agent

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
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
import android.widget.TextView
import androidx.core.app.NotificationCompat
import kotlin.math.abs

class PochaccoOverlayService : Service() {

    companion object {
        const val ACTION_SYNC = "com.pochacco.agent.ACTION_SYNC"
        const val ACTION_OPEN_CHAT = "com.pochacco.agent.ACTION_OPEN_CHAT"
        const val ACTION_STOP = "com.pochacco.agent.ACTION_STOP"
        const val EXTRA_MODE = "embed_mode"

        private const val BASE_URL = "https://ajenny867523.github.io/pochacco-agent/"
        private const val CHANNEL_OVERLAY = "pochacco_overlay_channel"
        private const val CHANNEL_REMINDER = "pochacco_reminder_channel"
        private const val NOTIF_ID_FOREGROUND = 1001
    }

    private lateinit var windowManager: WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())

    private var bubbleView: View? = null
    private var bubbleParams: WindowManager.LayoutParams? = null

    private var bottomHandleView: View? = null
    private var bottomHandleParams: WindowManager.LayoutParams? = null

    private var chatOverlayView: View? = null
    private var chatWebView: WebView? = null
    private var isChatAttached = false
    private var currentLoadedMode: String? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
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
                removeAllViews()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_OPEN_CHAT -> {
                syncTriggerViews()
                val mode = intent.getStringExtra(EXTRA_MODE) ?: "bottom"
                openChatOverlay(mode)
            }
            else -> {
                syncTriggerViews()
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
            description = "讓帕恰恰保持漂浮在桌布與底部呼叫條上"
            setShowBadge(false)
        }
        nm.createNotificationChannel(overlayChannel)

        val reminderChannel = NotificationChannel(
            CHANNEL_REMINDER,
            getString(R.string.reminder_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "帕恰恰定時提醒（自動同步震動到三星手錶）"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 220, 120, 220, 120, 300)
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

        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_OVERLAY)
            .setSmallIcon(R.drawable.ic_launcher_pochacco)
            .setContentTitle("帕恰恰正在桌布陪伴中 🐶")
            .setContentText("點此開啟設定，或點下方按鈕直接呼叫帕恰恰")
            .setContentIntent(pendingMain)
            .addAction(0, "呼叫帕恰恰", pendingSummon)
            .setOngoing(true)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIF_ID_FOREGROUND,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIF_ID_FOREGROUND, notification)
        }
    }

    private fun overlayWindowType(): Int {
        return WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    }

    private fun dp(value: Int): Int {
        return (value * resources.displayMetrics.density).toInt()
    }

    private fun syncTriggerViews() {
        val wantBubble = OverlayPrefs.isBubbleEnabled(this)
        val wantBottom = OverlayPrefs.isBottomHandleEnabled(this)

        if (wantBubble) {
            attachFloatingBubble()
        } else {
            detachFloatingBubble()
        }

        if (wantBottom) {
            attachBottomHandle()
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
            y = dp(220)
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
                    if (abs(dx) > 10 || abs(dy) > 10) {
                        moved = true
                    }
                    params.x = initialX + dx
                    params.y = initialY + dy
                    try {
                        windowManager.updateViewLayout(view, params)
                    } catch (_: Exception) {
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!moved) {
                        if (isChatAttached) {
                            closeChatOverlay()
                        } else {
                            openChatOverlay("bubble")
                        }
                    } else {
                        // Magnetic snap to left or right screen edge like Messenger
                        val w = resources.displayMetrics.widthPixels
                        val h = resources.displayMetrics.heightPixels
                        val snapRight = params.x + dp(38) >= w / 2
                        params.x = if (snapRight) w - dp(76) else dp(4)
                        params.y = params.y.coerceIn(dp(64), h - dp(150))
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

    private fun detachFloatingBubble() {
        bubbleView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        bubbleView = null
        bubbleParams = null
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
            y = dp(10)
        }

        var downY = 0f
        view.setOnTouchListener { _, event ->
            when (event.action) {
                MotionEvent.ACTION_DOWN -> {
                    downY = event.rawY
                    true
                }
                MotionEvent.ACTION_UP -> {
                    val swipeUp = downY - event.rawY > 24f
                    val isTap = abs(downY - event.rawY) <= 24f
                    if (swipeUp || isTap) {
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
        bottomHandleView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        bottomHandleView = null
        bottomHandleParams = null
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

            webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)
            webView.settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            }
            webView.webViewClient = WebViewClient()
            webView.webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest?) {
                    request?.grant(request.resources)
                }
            }
            webView.addJavascriptInterface(PochaccoJsBridge(), "PochaccoAndroid")

            chatOverlayView = container
            chatWebView = webView
        }

        val targetUrl = "$BASE_URL?embed=$mode"
        if (currentLoadedMode != mode) {
            currentLoadedMode = mode
            chatWebView?.loadUrl(targetUrl)
        }
    }

    private fun openChatOverlay(mode: String) {
        ensureChatOverlayView(mode)
        if (isChatAttached) return

        val screenH = resources.displayMetrics.heightPixels
        val sheetHeight = if (mode == "bubble") (screenH * 0.78).toInt() else (screenH * 0.86).toInt()

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            sheetHeight,
            overlayWindowType(),
            // Do NOT set FLAG_NOT_FOCUSABLE so Samsung keyboard can type cleanly!
            WindowManager.LayoutParams.FLAG_DIM_BEHIND,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = if (mode == "bubble") Gravity.CENTER else Gravity.BOTTOM
            dimAmount = 0.25f
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        }

        chatOverlayView?.let {
            windowManager.addView(it, params)
            isChatAttached = true
            chatWebView?.onResume()
        }
    }

    private fun closeChatOverlay() {
        if (!isChatAttached) return
        chatOverlayView?.let {
            try {
                windowManager.removeView(it)
            } catch (_: Exception) {
            }
        }
        isChatAttached = false
    }

    private fun fireNativeReminderNotification(title: String, body: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val openIntent = Intent(this, PochaccoOverlayService::class.java).apply {
            action = ACTION_OPEN_CHAT
            putExtra(EXTRA_MODE, "bottom")
        }
        val pi = PendingIntent.getService(
            this,
            (System.currentTimeMillis() % 10000).toInt(),
            openIntent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_REMINDER)
            .setSmallIcon(R.drawable.ic_launcher_pochacco)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        nm.notify((System.currentTimeMillis() % 100000).toInt(), notif)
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
        fun openSettingsActivity() {
            mainHandler.post {
                val i = Intent(this@PochaccoOverlayService, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(i)
            }
        }
    }

    private fun removeAllViews() {
        closeChatOverlay()
        detachFloatingBubble()
        detachBottomHandle()
        chatWebView?.destroy()
        chatWebView = null
        chatOverlayView = null
    }

    override fun onDestroy() {
        removeAllViews()
        super.onDestroy()
    }
}

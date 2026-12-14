package com.pochacco.agent

import android.content.Context
import android.graphics.Color

data class NativeThemePalette(
    val accent: Int,
    val accentSoft: Int,
    val accentDeep: Int,
    val cardBg: Int
)

data class CoupleSyncConfig(
    val dbUrl: String,
    val roomCode: String,
    val myRole: String, // "me" (girl) or "partner" (boy)
    val enabled: Boolean,
    val meName: String,
    val partnerName: String,
    val agentName: String
)

object OverlayPrefs {
    private const val PREF_NAME = "pochacco_overlay_prefs"
    private const val KEY_BUBBLE = "floating_bubble_enabled"
    private const val KEY_BOTTOM = "bottom_handle_enabled"
    private const val KEY_WAKE_WORD = "wake_word_enabled"
    private const val KEY_THEME = "pochacco_theme_preset"

    private const val KEY_FB_URL = "couple_fb_url"
    private const val KEY_FB_ROOM = "couple_fb_room"
    private const val KEY_FB_ROLE = "couple_fb_role"
    private const val KEY_FB_ENABLED = "couple_fb_enabled"
    private const val KEY_ME_NAME = "couple_me_name"
    private const val KEY_PARTNER_NAME = "couple_partner_name"
    private const val KEY_AGENT_NAME = "couple_agent_name"
    private const val KEY_SEEN_PINGS = "native_seen_pings"
    private const val KEY_SEEN_REMS = "native_seen_rems"
    private const val KEY_MIGRATED_WAKE_OFF_V18 = "migrated_wake_off_v18"
    private const val KEY_FB_ETAG = "couple_fb_etag"
    private const val KEY_FB_CACHE_KEY = "couple_fb_cache_key"
    private const val KEY_FB_CACHE_BODY = "couple_fb_cache_body"
    private const val KEY_FB_LAST_SYNC_MS = "couple_fb_last_sync_ms"
    private const val KEY_FB_LAST_SYNC_OK = "couple_fb_last_sync_ok"
    private const val KEY_FB_LAST_ERROR = "couple_fb_last_error"

    /**
     * One-time upgrade migration: disable always-on wake-word mic listening by default
     * so battery isn't drained and music playback is never ducked/paused.
     * Users can still re-enable it manually if desired, or use Side-Key long-press instead.
     */
    fun ensureLowBatteryWakeMigration(context: Context) {
        val p = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        if (!p.getBoolean(KEY_MIGRATED_WAKE_OFF_V18, false)) {
            p.edit()
                .putBoolean(KEY_WAKE_WORD, false)
                .putBoolean(KEY_MIGRATED_WAKE_OFF_V18, true)
                .apply()
        }
    }

    fun isBubbleEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_BUBBLE, true)
    }

    fun setBubbleEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_BUBBLE, enabled)
            .apply()
    }

    fun isBottomHandleEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_BOTTOM, false)
    }

    fun setBottomHandleEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_BOTTOM, enabled)
            .apply()
    }

    fun isWakeWordEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_WAKE_WORD, false)
    }

    fun setWakeWordEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_WAKE_WORD, enabled)
            .apply()
    }

    fun getTheme(context: Context): String {
        return context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getString(KEY_THEME, "coral") ?: "coral"
    }

    fun setTheme(context: Context, theme: String) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_THEME, theme)
            .apply()
    }

    fun saveCoupleConfig(context: Context, cfg: CoupleSyncConfig) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FB_URL, cfg.dbUrl.trim().trimEnd('/'))
            .putString(KEY_FB_ROOM, cfg.roomCode.trim())
            .putString(KEY_FB_ROLE, if (cfg.myRole == "partner") "partner" else "me")
            .putBoolean(KEY_FB_ENABLED, cfg.enabled)
            .putString(KEY_ME_NAME, cfg.meName.ifBlank { "女朋友" })
            .putString(KEY_PARTNER_NAME, cfg.partnerName.ifBlank { "男朋友" })
            .putString(KEY_AGENT_NAME, cfg.agentName.ifBlank { "帕恰恰" })
            .apply()
    }

    fun getCoupleConfig(context: Context): CoupleSyncConfig {
        val p = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        return CoupleSyncConfig(
            dbUrl = p.getString(KEY_FB_URL, "") ?: "",
            roomCode = p.getString(KEY_FB_ROOM, "") ?: "",
            myRole = p.getString(KEY_FB_ROLE, "me") ?: "me",
            enabled = p.getBoolean(KEY_FB_ENABLED, false),
            meName = p.getString(KEY_ME_NAME, "女朋友") ?: "女朋友",
            partnerName = p.getString(KEY_PARTNER_NAME, "男朋友") ?: "男朋友",
            agentName = p.getString(KEY_AGENT_NAME, "帕恰恰") ?: "帕恰恰"
        )
    }

    fun hasSeenPing(context: Context, id: String): Boolean {
        val set = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getStringSet(KEY_SEEN_PINGS, emptySet()) ?: emptySet()
        return set.contains(id)
    }

    fun markPingSeen(context: Context, id: String) {
        val p = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val cur = (p.getStringSet(KEY_SEEN_PINGS, emptySet()) ?: emptySet()).toMutableSet()
        cur.add(id)
        val trimmed = if (cur.size > 120) cur.toList().takeLast(100).toSet() else cur
        p.edit().putStringSet(KEY_SEEN_PINGS, trimmed).apply()
    }

    fun hasNotifiedReminder(context: Context, id: String): Boolean {
        val set = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getStringSet(KEY_SEEN_REMS, emptySet()) ?: emptySet()
        return set.contains(id)
    }

    fun markReminderNotified(context: Context, id: String) {
        val p = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val cur = (p.getStringSet(KEY_SEEN_REMS, emptySet()) ?: emptySet()).toMutableSet()
        cur.add(id)
        val trimmed = if (cur.size > 150) cur.toList().takeLast(120).toSet() else cur
        p.edit().putStringSet(KEY_SEEN_REMS, trimmed).apply()
    }

    fun getCachedFirebaseETag(context: Context, cacheKey: String): String? {
        val p = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        if (p.getString(KEY_FB_CACHE_KEY, "") != cacheKey) return null
        val etag = p.getString(KEY_FB_ETAG, null)
        return if (etag.isNullOrBlank()) null else etag
    }

    fun getCachedFirebaseBody(context: Context, cacheKey: String): String? {
        val p = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        if (p.getString(KEY_FB_CACHE_KEY, "") != cacheKey) return null
        return p.getString(KEY_FB_CACHE_BODY, null)
    }

    fun saveCachedFirebaseResponse(
        context: Context,
        cacheKey: String,
        etag: String?,
        body: String
    ) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FB_CACHE_KEY, cacheKey)
            .putString(KEY_FB_ETAG, etag ?: "")
            .putString(KEY_FB_CACHE_BODY, body)
            .apply()
    }

    fun recordSyncAttempt(context: Context, ok: Boolean, errorMsg: String? = null) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putLong(KEY_FB_LAST_SYNC_MS, System.currentTimeMillis())
            .putBoolean(KEY_FB_LAST_SYNC_OK, ok)
            .putString(KEY_FB_LAST_ERROR, errorMsg ?: "")
            .apply()
    }

    fun getLastSyncInfo(context: Context): Triple<Long, Boolean, String> {
        val p = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        return Triple(
            p.getLong(KEY_FB_LAST_SYNC_MS, 0L),
            p.getBoolean(KEY_FB_LAST_SYNC_OK, false),
            p.getString(KEY_FB_LAST_ERROR, "") ?: ""
        )
    }

    fun getPalette(context: Context): NativeThemePalette {
        return when (getTheme(context)) {
            "sky" -> NativeThemePalette(
                accent = Color.parseColor("#5D9BE0"),
                accentSoft = Color.parseColor("#DCEEFF"),
                accentDeep = Color.parseColor("#326FB5"),
                cardBg = Color.parseColor("#F2F8FF")
            )
            "sakura" -> NativeThemePalette(
                accent = Color.parseColor("#E47EA4"),
                accentSoft = Color.parseColor("#FCE3EE"),
                accentDeep = Color.parseColor("#BE547C"),
                cardBg = Color.parseColor("#FFF6FA")
            )
            "cream" -> NativeThemePalette(
                accent = Color.parseColor("#C98A5B"),
                accentSoft = Color.parseColor("#F6E7D6"),
                accentDeep = Color.parseColor("#9C6237"),
                cardBg = Color.parseColor("#FDF8F1")
            )
            else -> NativeThemePalette(
                accent = Color.parseColor("#E46B64"),
                accentSoft = Color.parseColor("#FDEAE8"),
                accentDeep = Color.parseColor("#C9524B"),
                cardBg = Color.parseColor("#FFF9F6")
            )
        }
    }
}

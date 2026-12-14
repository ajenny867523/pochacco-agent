package com.pochacco.agent

import android.content.Context
import android.graphics.Color

data class NativeThemePalette(
    val accent: Int,
    val accentSoft: Int,
    val accentDeep: Int,
    val cardBg: Int
)

object OverlayPrefs {
    private const val PREF_NAME = "pochacco_overlay_prefs"
    private const val KEY_BUBBLE = "floating_bubble_enabled"
    private const val KEY_BOTTOM = "bottom_handle_enabled"
    private const val KEY_WAKE_WORD = "wake_word_enabled"
    private const val KEY_THEME = "pochacco_theme_preset"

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

package com.pochacco.agent

import android.content.Context

object OverlayPrefs {
    private const val PREF_NAME = "pochacco_overlay_prefs"
    private const val KEY_BUBBLE = "floating_bubble_enabled"
    private const val KEY_BOTTOM = "bottom_handle_enabled"
    private const val KEY_WAKE_WORD = "wake_word_enabled"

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

    // Default FALSE so it never blocks typing or bottom home icons unless user turns it on!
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

    // Optional hands-free wake word ("帕恰恰") to pop up bottom sheet!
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
}

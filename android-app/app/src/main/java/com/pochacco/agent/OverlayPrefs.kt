package com.pochacco.agent

import android.content.Context

object OverlayPrefs {
    private const val PREF_NAME = "pochacco_overlay_prefs"
    private const val KEY_BUBBLE = "floating_bubble_enabled"
    private const val KEY_BOTTOM = "bottom_handle_enabled"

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
            .getBoolean(KEY_BOTTOM, true)
    }

    fun setBottomHandleEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_BOTTOM, enabled)
            .apply()
    }
}

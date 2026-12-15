package com.pochacco.agent

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

data class CoupleSyncResult(
    val ok: Boolean,
    val httpCode: Int,
    val message: String,
    val firedCount: Int = 0,
    val nextReminderAt: Long? = null
)

/**
 * Unified, thread-safe Firebase Realtime Database sync engine.
 * Shared by both silent AlarmManager wakes (zero foreground service!) and active overlay polling,
 * with ETag (304 Not Modified) bandwidth savings + exact AlarmClock scheduling for future reminders.
 */
object CoupleFirebaseSyncer {

    private val ROOM_SANITIZE_REGEX = Regex("[.#$\\[\\]/\\s]+")
    private const val STALE_WINDOW_MS = 30 * 60_000L
    private val ackExecutor = Executors.newSingleThreadExecutor()

    fun formatPersonLabel(person: String, cfg: CoupleSyncConfig): String {
        val emoji = if (person == "me") "👩" else "🧑"
        if (person == cfg.myRole) return "$emoji 我"
        val otherName = if (person == "me") {
            if (cfg.meName.isNotBlank() && cfg.meName != "我") cfg.meName else "女朋友"
        } else {
            if (cfg.partnerName.isNotBlank() && cfg.partnerName != "我") cfg.partnerName else "男朋友"
        }
        return "$emoji $otherName"
    }

    fun formatTargetLabel(target: String, cfg: CoupleSyncConfig): String {
        if (target == "both") return "兩個人"
        return formatPersonLabel(target, cfg)
    }

    fun buildEndpoint(dbUrl: String, roomCode: String, subPath: String = ""): String? {
        var base = dbUrl.trim().trimEnd('/')
        if (base.isEmpty()) return null
        if (!base.startsWith("http://", ignoreCase = true) &&
            !base.startsWith("https://", ignoreCase = true)
        ) {
            base = "https://$base"
        }
        val safeRoom = ROOM_SANITIZE_REGEX.replace(roomCode.trim(), "-").take(48)
        if (safeRoom.length < 3) return null
        val encodedRoom = URLEncoder.encode(safeRoom, "UTF-8").replace("+", "%20")
        val suffix = if (subPath.isNotBlank()) "/$subPath" else ""
        return "$base/rooms/$encodedRoom$suffix.json"
    }

    /**
     * Sends a one-way read receipt ("ack") back to the original message sender ONLY when
     * the recipient explicitly taps the "我知道了" button. Marked with kind="ack" so the
     * sender's "我知道了" tap NEVER bounces another receipt back (zero infinite loop!).
     */
    fun sendAckPingAsync(
        context: Context,
        targetRole: String,
        origPingId: String,
        origText: String
    ) {
        val appCtx = context.applicationContext
        ackExecutor.execute {
            sendAckPingBlocking(appCtx, targetRole, origPingId, origText)
        }
    }

    fun sendAckPingBlocking(
        context: Context,
        targetRole: String,
        origPingId: String,
        origText: String
    ): Boolean {
        val appCtx = context.applicationContext
        val cfg = OverlayPrefs.getCoupleConfig(appCtx)
        if (!cfg.enabled || cfg.dbUrl.isBlank() || cfg.roomCode.isBlank()) return false
        if (targetRole.isBlank() || targetRole == cfg.myRole || origPingId.isBlank()) return false

        val safeOrigKey = ROOM_SANITIZE_REGEX.replace(origPingId.trim(), "-").take(64)
        val ackId = "ack-$safeOrigKey"
        val encodedAckId = URLEncoder.encode(ackId, "UTF-8").replace("+", "%20")
        val endpoint = buildEndpoint(cfg.dbUrl, cfg.roomCode, "pings/$encodedAckId") ?: return false

        OverlayPrefs.markPingSeen(appCtx, ackId)

        val myName = if (cfg.myRole == "me") {
            if (cfg.meName.isNotBlank() && cfg.meName != "我") cfg.meName else "女朋友"
        } else {
            if (cfg.partnerName.isNotBlank() && cfg.partnerName != "我") cfg.partnerName else "男朋友"
        }
        val snippet = origText.trim().let {
            if (it.length > 40) it.take(40) + "…" else it
        }
        val ackText = if (snippet.isNotEmpty()) {
            "對方收到囉：「$snippet」"
        } else {
            "對方已經按下「我知道了」囉！"
        }

        val payload = JSONObject().apply {
            put("id", ackId)
            put("from", cfg.myRole)
            put("fromName", myName)
            put("to", targetRole)
            put("text", ackText)
            put("kind", "ack")
            put("ackForId", origPingId)
            put("createdAt", System.currentTimeMillis())
        }.toString()

        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "PUT"
                connectTimeout = 6000
                readTimeout = 6000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            conn.outputStream.use { os ->
                os.write(payload.toByteArray(Charsets.UTF_8))
            }
            conn.responseCode in 200..299
        } catch (_: Exception) {
            false
        } finally {
            conn?.disconnect()
        }
    }

    @Synchronized
    fun pollAndNotify(context: Context, forceFullFetch: Boolean = false): CoupleSyncResult {
        val appCtx = context.applicationContext
        val cfg = OverlayPrefs.getCoupleConfig(appCtx)
        if (!cfg.enabled || cfg.dbUrl.isBlank() || cfg.roomCode.isBlank()) {
            CoupleSyncScheduler.cancelAll(appCtx)
            return CoupleSyncResult(false, 0, "尚未開啟雙人雲端同步")
        }

        val endpoint = buildEndpoint(cfg.dbUrl, cfg.roomCode)
            ?: return CoupleSyncResult(false, 0, "Firebase 網址或房號格式不正確")

        val cachedETag = if (forceFullFetch) null else OverlayPrefs.getCachedFirebaseETag(appCtx, endpoint)
        val cachedBody = OverlayPrefs.getCachedFirebaseBody(appCtx, endpoint)

        var conn: HttpURLConnection? = null
        val code: Int
        val jsonBody: String
        try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 6000
                readTimeout = 6000
                useCaches = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("X-Firebase-ETag", "true")
                if (!cachedETag.isNullOrBlank() && !cachedBody.isNullOrBlank()) {
                    setRequestProperty("If-None-Match", cachedETag)
                }
            }
            code = conn.responseCode
            jsonBody = when (code) {
                HttpURLConnection.HTTP_NOT_MODIFIED -> cachedBody ?: ""
                in 200..299 -> {
                    val text = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
                    val newETag = conn.getHeaderField("ETag")
                    OverlayPrefs.saveCachedFirebaseResponse(appCtx, endpoint, newETag, text)
                    text
                }
                else -> {
                    OverlayPrefs.recordSyncAttempt(appCtx, false, "HTTP $code")
                    return CoupleSyncResult(false, code, "連線異常（HTTP $code）")
                }
            }
        } catch (e: Exception) {
            val err = e.message ?: e.javaClass.simpleName
            OverlayPrefs.recordSyncAttempt(appCtx, false, err)
            // Even when temporarily offline, still check cached future reminders so local scheduled ones ring!
            if (!cachedBody.isNullOrBlank()) {
                val offlineOutcome = processRoomJson(appCtx, cfg, cachedBody)
                return CoupleSyncResult(
                    ok = false,
                    httpCode = 0,
                    message = "暫時離線（$err）",
                    firedCount = offlineOutcome.first,
                    nextReminderAt = offlineOutcome.second
                )
            }
            return CoupleSyncResult(false, 0, "網路錯誤（$err）")
        } finally {
            conn?.disconnect()
        }

        OverlayPrefs.recordSyncAttempt(appCtx, true, null)
        val (firedCount, nextReminderAt) = processRoomJson(appCtx, cfg, jsonBody)

        if (nextReminderAt != null) {
            CoupleSyncScheduler.scheduleExactReminderAlarm(appCtx, nextReminderAt)
        } else {
            CoupleSyncScheduler.cancelReminderAlarm(appCtx)
        }

        val statusLabel = if (code == HttpURLConnection.HTTP_NOT_MODIFIED) {
            "連線正常（無新資料，省流 304）"
        } else {
            "連線正常（HTTP $code）"
        }
        return CoupleSyncResult(true, code, statusLabel, firedCount, nextReminderAt)
    }

    private fun processRoomJson(
        appCtx: Context,
        cfg: CoupleSyncConfig,
        rawBody: String
    ): Pair<Int, Long?> {
        val trimmed = rawBody.trim()
        if (trimmed.isEmpty() || trimmed == "null" || !trimmed.startsWith("{")) {
            return Pair(0, null)
        }

        val root = try {
            JSONObject(trimmed)
        } catch (_: Exception) {
            return Pair(0, null)
        }

        val now = System.currentTimeMillis()
        var firedCount = 0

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
                val kind = p.optString("kind", "message").trim()
                val createdAt = p.optLong("createdAt", 0L)

                if (text.isEmpty() || from.isEmpty()) continue
                if (from == cfg.myRole) continue
                if (to != cfg.myRole && to != "both") continue
                if (createdAt > 0L && now - createdAt >= STALE_WINDOW_MS) continue
                if (OverlayPrefs.hasSeenPing(appCtx, id)) continue

                OverlayPrefs.markPingSeen(appCtx, id)
                val senderLabel = formatPersonLabel(from, cfg)
                if (kind == "ack") {
                    // Receipt alert: do NOT pass ackTargetRole so tapping "我知道了" never loops!
                    val notifTitle = "$senderLabel 已收到你的訊息"
                    PochaccoAlertHelper.fireAlert(appCtx, notifTitle, text)
                } else {
                    val notifTitle = "$senderLabel 託${cfg.agentName}對你說"
                    PochaccoAlertHelper.fireAlert(
                        context = appCtx,
                        title = notifTitle,
                        body = text,
                        ackTargetRole = from,
                        ackOrigId = id,
                        ackOrigText = text
                    )
                }
                firedCount++
            }
        }

        // 2. Check due reminders AND find earliest future reminder for exact AlarmClock scheduling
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

        var earliestFuture: Long? = null

        for (r in remList) {
            val id = r.optString("id", "").trim()
            val titleText = r.optString("title", "").trim()
            val completed = r.optBoolean("completed", false)
            val triggerAt = r.optLong("triggerAt", 0L)
            val target = r.optString("target", "both")

            if (id.isEmpty() || titleText.isEmpty() || completed || triggerAt <= 0L) continue
            if (target != cfg.myRole && target != "both") continue

            if (triggerAt > now) {
                if (earliestFuture == null || triggerAt < earliestFuture) {
                    earliestFuture = triggerAt
                }
                continue
            }

            if (now - triggerAt >= STALE_WINDOW_MS) continue
            if (OverlayPrefs.hasNotifiedReminder(appCtx, id)) continue

            OverlayPrefs.markReminderNotified(appCtx, id)
            val who = formatTargetLabel(target, cfg)
            val notifTitle = "${cfg.agentName}提醒（給 $who）"
            PochaccoAlertHelper.fireAlert(appCtx, notifTitle, titleText)
            firedCount++
        }

        return Pair(firedCount, earliestFuture)
    }
}

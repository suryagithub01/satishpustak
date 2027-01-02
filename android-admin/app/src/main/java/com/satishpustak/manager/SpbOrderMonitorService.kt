package com.satishpustak.manager

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class SpbOrderMonitorService : Service() {

    companion object {
        const val PREFS_NAME = "spb_prefs"
        const val KEY_TOKEN = "admin_token"
        const val KEY_LAST_ORDER_COUNT = "last_order_count"
        const val KEY_LAST_QUOTE_COUNT = "last_quote_count"
        const val KEY_LAST_LOW_STOCK = "last_low_stock"

        const val CHANNEL_MONITOR = "spb_monitor_service"
        const val CHANNEL_URGENT = "spb_orders_urgent"
        const val MONITOR_NOTIF_ID = 1001

        const val ACTION_START = "com.satishpustak.manager.START_MONITOR"
        const val ACTION_STOP = "com.satishpustak.manager.STOP_MONITOR"
        const val ACTION_TEST_ALERT = "com.satishpustak.manager.TEST_ALERT"

        private const val LIVE_PING_URL = "https://satish-pustak1.vercel.app/api/admin/live-ping"
    }

    private var scheduler: ScheduledExecutorService? = null
    private var alertSeq = 2000

    override fun onCreate() {
        super.onCreate()
        ensureChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopScheduler()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_TEST_ALERT -> {
                startForeground(MONITOR_NOTIF_ID, buildMonitorNotification())
                ensureSchedulerRunning()
                scheduler?.schedule({
                    fireUrgentAlert(
                        title = "Test Lock-Screen Alert — SPB Manager",
                        body = "Lock-screen & closed-app notifications are working! Tap to open Orders.",
                        targetUrl = "https://satish-pustak1.vercel.app/admin?tab=orders"
                    )
                }, 5, TimeUnit.SECONDS)
                return START_STICKY
            }
            else -> {
                val token = getSavedToken()
                if (token.isNullOrBlank()) {
                    stopSelf()
                    return START_NOT_STICKY
                }
                startForeground(MONITOR_NOTIF_ID, buildMonitorNotification())
                ensureSchedulerRunning()
                return START_STICKY
            }
        }
    }

    override fun onDestroy() {
        stopScheduler()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun getSavedToken(): String? =
        getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(KEY_TOKEN, null)

    private fun ensureSchedulerRunning() {
        if (scheduler != null && !scheduler!!.isShutdown) return
        scheduler = Executors.newSingleThreadScheduledExecutor()
        scheduler?.scheduleWithFixedDelay({
            try {
                pollLivePing()
            } catch (_: Throwable) {
                // Ignore transient network failures; retry on next 10s tick
            }
        }, 1, 10, TimeUnit.SECONDS)
    }

    private fun stopScheduler() {
        scheduler?.shutdownNow()
        scheduler = null
    }

    private fun pollLivePing() {
        val token = getSavedToken()
        if (token.isNullOrBlank()) return

        val conn = (URL(LIVE_PING_URL).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 8000
            readTimeout = 8000
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Cache-Control", "no-store")
        }

        try {
            val code = conn.responseCode
            if (code == 401) {
                // Token expired/revoked — clear so we don't spin
                getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().remove(KEY_TOKEN).apply()
                stopSelf()
                return
            }
            if (code != 200) return

            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)

            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val orderCount = json.optInt("orderCount", 0)
            val quoteCount = json.optInt("quoteCount", 0)
            val lowStockCount = json.optInt("lowStockCount", 0)

            val prevOrders = prefs.getInt(KEY_LAST_ORDER_COUNT, -1)
            val prevQuotes = prefs.getInt(KEY_LAST_QUOTE_COUNT, -1)
            val prevLowStock = prefs.getInt(KEY_LAST_LOW_STOCK, -1)

            if (prevOrders >= 0 && orderCount > prevOrders) {
                val latest = json.optJSONObject("latestOrder")
                val orderNum = latest?.optString("orderNumber", "") ?: ""
                val cust = latest?.optString("customerName", "Customer") ?: "Customer"
                val total = latest?.optInt("total", 0) ?: 0
                fireUrgentAlert(
                    title = "New Order ${if (orderNum.isNotBlank()) "#$orderNum" else "Received!"}",
                    body = "$cust placed an order for ₹$total. Tap to view & confirm.",
                    targetUrl = "https://satish-pustak1.vercel.app/admin?tab=orders"
                )
            }

            if (prevQuotes >= 0 && quoteCount > prevQuotes) {
                val latestQ = json.optJSONObject("latestQuote")
                val cust = latestQ?.optString("customerName", "Parent/Student") ?: "Parent/Student"
                val school = latestQ?.optString("schoolName", "") ?: ""
                fireUrgentAlert(
                    title = "New Booklist Quote Request",
                    body = "$cust${if (school.isNotBlank()) " ($school)" else ""} uploaded a booklist.",
                    targetUrl = "https://satish-pustak1.vercel.app/admin?tab=quotes"
                )
            }

            if (prevLowStock >= 0 && lowStockCount > prevLowStock) {
                fireUrgentAlert(
                    title = "Low Stock Alert ($lowStockCount items)",
                    body = "Product stock dropped to 5 or below. Tap to restock.",
                    targetUrl = "https://satish-pustak1.vercel.app/admin?tab=products"
                )
            }

            prefs.edit()
                .putInt(KEY_LAST_ORDER_COUNT, orderCount)
                .putInt(KEY_LAST_QUOTE_COUNT, quoteCount)
                .putInt(KEY_LAST_LOW_STOCK, lowStockCount)
                .apply()
        } finally {
            conn.disconnect()
        }
    }

    private fun ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(NotificationManager::class.java) ?: return

        val monitorChannel = NotificationChannel(
            CHANNEL_MONITOR,
            "SPB Background Order Monitor",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Keeps SPB Manager listening for new orders even when closed"
            setShowBadge(false)
        }
        nm.createNotificationChannel(monitorChannel)

        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val audioAttrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val urgentChannel = NotificationChannel(
            CHANNEL_URGENT,
            "Urgent Order & Shop Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "High-priority lock-screen alerts for new orders, quotes & low stock"
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 350, 150, 350, 150, 500)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            setSound(soundUri, audioAttrs)
        }
        nm.createNotificationChannel(urgentChannel)
    }

    private fun buildMonitorNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_MONITOR)
            .setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle("SPB Manager • Live Order Monitor")
            .setContentText("Listening for new orders & quotes in background")
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .build()
    }

    private fun fireUrgentAlert(title: String, body: String, targetUrl: String) {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SPBManager:AlertWake")
        try {
            wakeLock?.acquire(5000L)
        } catch (_: Throwable) {
        }

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("target_url", targetUrl)
        }
        alertSeq += 1
        val pi = PendingIntent.getActivity(
            this,
            alertSeq,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val notif = NotificationCompat.Builder(this, CHANNEL_URGENT)
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 350, 150, 350, 150, 500))
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        val nm = getSystemService(NotificationManager::class.java)
        nm?.notify(alertSeq, notif)

        try {
            if (wakeLock?.isHeld == true) wakeLock.release()
        } catch (_: Throwable) {
        }
    }
}

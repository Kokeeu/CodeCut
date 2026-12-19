package com.siwocut.editor

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.text.SpannableString
import android.text.Spanned
import android.text.style.TypefaceSpan
import android.util.Log
import app.tauri.annotation.InvokeArg

@InvokeArg
class ExportServiceArgs {
    lateinit var token: String
    var status: String = "starting"
    var percent: Int = 0
}

class SiwoCutExportService : Service() {
    companion object {
        private const val CHANNEL = "siwocut_exports"
        private const val PROGRESS = 4101
        private const val RESULT = 4102
        private val main = Handler(Looper.getMainLooper())
        private val pending = mutableMapOf<String, (Boolean) -> Unit>()
        private var instance: SiwoCutExportService? = null

        // El plugin y el servicio comparten proceso. Solo el hilo principal cambia las sesiones.
        fun start(context: Context, token: String, reply: (Boolean) -> Unit) {
            pending[token] = reply
            try {
                val intent = Intent(context, SiwoCutExportService::class.java).putExtra("token", token)
                context.startForegroundService(intent)
                main.postDelayed({ pending.remove(token)?.invoke(false) }, 10_000L)
            } catch (ex: Exception) {
                Log.w("SiwoCut", "Android no permitió iniciar el servicio de exportación.", ex)
                pending.remove(token)?.invoke(false)
            }
        }

        fun update(args: ExportServiceArgs) {
            instance?.accept(args)
        }
    }

    private val active = linkedMapOf<String, ExportServiceArgs>()
    private val notifications by lazy { getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager }
    private var wakeLock: PowerManager.WakeLock? = null
    private val watchdog = Runnable { finishService() }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val token = intent?.getStringExtra("token").orEmpty()
        val reply = pending.remove(token)
        if (reply == null) {
            if (active.isEmpty()) stopSelf(startId)
            return START_NOT_STICKY
        }
        val started = try {
            notifications.createNotificationChannel(
                NotificationChannel(CHANNEL, "Exportaciones", NotificationManager.IMPORTANCE_LOW)
            )
            active[token] = ExportServiceArgs().also { it.token = token }
            val type = if (Build.VERSION.SDK_INT >= 35) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING
            } else {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
            }
            startForeground(PROGRESS, progressNotification(), type)
            if (wakeLock?.isHeld != true) {
                wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
                    .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "SiwoCut:Export")
                    .apply {
                        setReferenceCounted(false)
                        acquire(6 * 60 * 60 * 1000L)
                    }
            }
            instance = this
            refreshWatchdog()
            true
        } catch (ex: Exception) {
            Log.w("SiwoCut", "No se pudo proteger la exportación en segundo plano.", ex)
            active.remove(token)
            if (active.isEmpty()) finishService()
            false
        }
        reply(started)
        return START_NOT_STICKY
    }

    private fun refreshWatchdog() {
        main.removeCallbacks(watchdog)
        main.postDelayed(watchdog, 10 * 60 * 1000L)
    }

    private fun accept(args: ExportServiceArgs) {
        val last = active[args.token] ?: return
        refreshWatchdog()
        if (last.percent == args.percent && last.status == args.status) return
        when (args.status) {
            "done", "error", "cancelled" -> {
                active.remove(args.token)
                if (active.isEmpty()) finishService()
                if (args.status == "done") {
                    post(RESULT, notification("Video guardado", "[OK] Movies/SiwoCut", false))
                } else if (args.status == "error") {
                    post(RESULT, notification("Exportación fallida", "[!] Abre SiwoCut para revisar el error", false))
                }
            }
            else -> active[args.token] = args
        }
        if (active.isNotEmpty()) post(PROGRESS, progressNotification())
    }

    private fun post(id: Int, item: Notification) {
        try {
            notifications.notify(id, item)
        } catch (ex: SecurityException) {
            Log.w("SiwoCut", "No se pudo mostrar la notificación de exportación.", ex)
        }
    }

    private fun progressNotification(): Notification {
        val job = active.values.first()
        val percent = job.percent.coerceIn(0, 99)
        val filled = percent / 10
        val bar = "[" + "#".repeat(filled) + "-".repeat(10 - filled) + "] $percent%"
        val line = when (job.status) {
            "starting" -> "[...] Preparando video"
            "queued" -> "[...] En cola"
            "saving" -> "[##########] Guardando en la galería"
            else -> bar
        }
        val title = if (active.size > 1) "Exportando ${active.size} videos" else "Exportando video"
        return notification(title, line, true)
    }

    private fun notification(title: String, line: String, ongoing: Boolean): Notification {
        val text = SpannableString(line).apply {
            setSpan(TypefaceSpan("monospace"), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        val builder = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_siwocut_export)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setCategory(if (ongoing) Notification.CATEGORY_PROGRESS else Notification.CATEGORY_STATUS)
            .setOnlyAlertOnce(true)
            .setShowWhen(!ongoing)
            .setAutoCancel(!ongoing)
            .setOngoing(ongoing)
        if (Build.VERSION.SDK_INT >= 31 && ongoing) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        }
        packageManager.getLaunchIntentForPackage(packageName)?.let { intent ->
            intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            builder.setContentIntent(PendingIntent.getActivity(
                this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            ))
        }
        return builder.build()
    }

    private fun release() {
        main.removeCallbacks(watchdog)
        if (instance === this) instance = null
        active.clear()
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
    }

    private fun finishService() {
        release()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        finishService()
    }

    override fun onDestroy() {
        release()
        super.onDestroy()
    }
}

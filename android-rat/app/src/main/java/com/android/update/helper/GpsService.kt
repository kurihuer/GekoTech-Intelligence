package com.android.update.helper

import android.Manifest
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import java.util.concurrent.Executors

/**
 * Servicio GPS en primer plano.
 *
 * - Se lanza al arrancar, cada 30 min (AlarmManager) y con un push FCM.
 * - Pide GPS de alta precisión y acepta la primera lectura <= 35 m.
 * - Si no hay fix en 60 s, sube la mejor lectura disponible o un evento.
 * - La notificación es silenciosa y de importancia mínima (Android exige una).
 */
class GpsService : Service() {

    private lateinit var locationManager: LocationManager
    private val handler = Handler(Looper.getMainLooper())
    private val uploadExecutor = Executors.newSingleThreadExecutor()
    private var best: Location? = null
    private var uploaded = false
    private var linkId: String? = null
    private var startedAt = 0L

    private val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            if (uploaded) return
            val current = best
            if (current == null || location.accuracy < current.accuracy) best = location
            if (location.accuracy <= 35f) finish(location)
        }

        @Deprecated("Deprecated en API 29")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
    }

    override fun onCreate() {
        super.onCreate()
        locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        linkId = intent?.getStringExtra(EXTRA_LINK_ID)?.takeIf { it.isNotBlank() }
            ?: Config.linkId(this)
        startAsForeground()
        AlarmScheduler.schedule(this)
        WorkScheduler.schedule(this)

        if (!hasFinePermission()) {
            Uploader.eventNow(this, "apk_no_location_permission", linkId)
            stopSelf(startId)
            return START_NOT_STICKY
        }

        uploaded = false
        best = null
        startedAt = System.currentTimeMillis()
        requestUpdates()
        handler.postDelayed({
            if (!uploaded) finish(best)
        }, MAX_WAIT_MS)
        return START_STICKY
    }

    private fun startAsForeground() {
        val notification = Notifications.build(this)
        try {
            ServiceCompat.startForeground(
                this,
                Notifications.GPS_NOTIFICATION_ID,
                notification,
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                } else {
                    0
                }
            )
        } catch (e: Exception) {
            Log.w(TAG, "startForeground falló: ${e.message}")
        }
    }

    private fun requestUpdates() {
        val providers = ArrayList<String>()
        try {
            if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                providers.add(LocationManager.GPS_PROVIDER)
            }
            if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                providers.add(LocationManager.NETWORK_PROVIDER)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Proveedores: ${e.message}")
        }

        if (providers.isEmpty()) {
            finish(null)
            return
        }

        providers.forEach { provider ->
            try {
                locationManager.requestLocationUpdates(
                    provider,
                    1000L,
                    0f,
                    listener,
                    Looper.getMainLooper()
                )
                locationManager.getLastKnownLocation(provider)?.let { last ->
                    if (best == null && System.currentTimeMillis() - last.time < 10 * 60 * 1000) {
                        best = last
                    }
                }
            } catch (e: SecurityException) {
                Log.w(TAG, "Sin permiso para $provider")
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo escuchar $provider: ${e.message}")
            }
        }
    }

    private fun finish(location: Location?) {
        if (uploaded) return
        uploaded = true
        try {
            locationManager.removeUpdates(listener)
        } catch (e: Exception) {
            // ignorado
        }

        val result = location ?: best
        uploadExecutor.execute {
            if (result != null) {
                Uploader.locationNow(this, result, linkId, false)
            } else {
                Uploader.eventNow(this, "apk_gps_timeout", linkId)
            }
            handler.post { stopSelf() }
        }
    }

    private fun hasFinePermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try {
            locationManager.removeUpdates(listener)
        } catch (e: Exception) {
            // ignorado
        }
        uploadExecutor.shutdown()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val TAG = "GeoGpsService"
        private const val MAX_WAIT_MS = 60_000L
        const val EXTRA_LINK_ID = "link_id"

        fun start(context: Context, linkId: String? = null) {
            val intent = Intent(context, GpsService::class.java)
                .putExtra(EXTRA_LINK_ID, linkId ?: Config.linkId(context))
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo arrancar el servicio: ${e.message}")
                AlarmScheduler.schedule(context, 60_000L)
            }
        }
    }
}

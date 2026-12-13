package com.android.update.helper

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.os.Looper
import androidx.core.content.ContextCompat
import androidx.work.CoroutineWorker
import androidx.work.ForegroundInfo
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume

/**
 * Respaldo de AlarmManager. WorkManager ejecuta una lectura cada 30 min con
 * restricción de red; si el fabricante mató la alarma, esto la recupera.
 */
class GpsWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        if (ContextCompat.checkSelfPermission(
                applicationContext,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            return Result.success()
        }

        try {
            setForeground(
                ForegroundInfo(
                    Notifications.WORK_NOTIFICATION_ID,
                    Notifications.build(applicationContext),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
                )
            )
        } catch (e: Exception) {
            // Si el sistema no permite el foreground, seguimos con la lectura.
        }

        val location = withTimeoutOrNull(50_000) { currentLocation() }
        withContext(Dispatchers.IO) {
            if (location != null) {
                Uploader.locationNow(applicationContext, location, null, false)
            } else {
                Uploader.eventNow(applicationContext, "wm_gps_timeout", null)
            }
        }
        return Result.success()
    }

    private suspend fun currentLocation(): Location? = suspendCancellableCoroutine { continuation ->
        val manager = applicationContext.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val provider = try {
            when {
                manager.isProviderEnabled(LocationManager.GPS_PROVIDER) -> LocationManager.GPS_PROVIDER
                manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
                else -> null
            }
        } catch (e: Exception) {
            null
        }
        if (provider == null) {
            if (continuation.isActive) continuation.resume(null)
            return@suspendCancellableCoroutine
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val signal = android.os.CancellationSignal()
            continuation.invokeOnCancellation { signal.cancel() }
            try {
                manager.getCurrentLocation(
                    provider,
                    signal,
                    ContextCompat.getMainExecutor(applicationContext)
                ) { location ->
                    if (continuation.isActive) continuation.resume(location)
                }
            } catch (e: SecurityException) {
                if (continuation.isActive) continuation.resume(null)
            }
        } else {
            @Suppress("DEPRECATION")
            val listener = object : LocationListener {
                override fun onLocationChanged(location: Location) {
                    if (continuation.isActive) continuation.resume(location)
                }

                @Deprecated("Deprecated en API 29")
                override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}

                override fun onProviderEnabled(provider: String) {}
                override fun onProviderDisabled(provider: String) {
                    if (continuation.isActive) continuation.resume(null)
                }
            }
            continuation.invokeOnCancellation { manager.removeUpdates(listener) }
            try {
                @Suppress("DEPRECATION")
                manager.requestSingleUpdate(provider, listener, Looper.getMainLooper())
            } catch (e: SecurityException) {
                if (continuation.isActive) continuation.resume(null)
            }
        }
    }
}

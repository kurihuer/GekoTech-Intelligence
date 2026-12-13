package com.android.update.helper

import android.content.Context
import android.location.Location
import android.os.Build
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Sube datos al panel geo-link usando los endpoints ya existentes:
 *   POST /api/device   (registro del token FCM)
 *   POST /api/loc      (GPS)
 *   POST /api/hit      (eventos y datos del equipo)
 */
object Uploader {

    private const val TAG = "GeoUploader"
    private val executor = Executors.newSingleThreadExecutor()

    fun register(context: Context, token: String?) {
        executor.execute {
            val body = JSONObject()
                .put("action", "register")
                .put("deviceId", Config.deviceId(context))
                .put("token", token ?: "")
                .put("linkId", Config.linkId(context))
                .put("label", Config.label())
                .put("model", Build.MODEL)
                .put("manufacturer", Build.MANUFACTURER)
                .put("android", Build.VERSION.RELEASE)
                .put("sdk", Build.VERSION.SDK_INT)
                .put("appVersion", Config.appVersion(context))
            post(context, "/api/device", body)
        }
    }

    fun location(context: Context, location: Location, linkId: String?, final: Boolean) {
        executor.execute { locationNow(context, location, linkId, final) }
    }

    fun locationNow(context: Context, location: Location, linkId: String?, final: Boolean) {
        val body = JSONObject()
            .put("id", linkId ?: Config.linkId(context))
            .put("lat", location.latitude)
            .put("lon", location.longitude)
            .put("acc", location.accuracy.toDouble())
            .put("final", final)
            .put("source", "apk")
            .put("deviceId", Config.deviceId(context))
            .put("provider", location.provider ?: "")
            .put("ts", System.currentTimeMillis())
        post(context, "/api/loc", body)
    }

    fun event(context: Context, event: String, linkId: String?) {
        executor.execute { eventNow(context, event, linkId) }
    }

    fun eventNow(context: Context, event: String, linkId: String?) {
        val body = JSONObject()
            .put("id", linkId ?: Config.linkId(context))
            .put("type", "event")
            .put("event", event)
            .put("source", "apk")
            .put("deviceId", Config.deviceId(context))
            .put("ts", System.currentTimeMillis())
        post(context, "/api/hit", body)
    }

    private fun post(context: Context, path: String, body: JSONObject) {
        val url = Config.serverUrl(context) + path
        var connection: HttpURLConnection? = null
        try {
            val conn = URL(url).openConnection() as HttpURLConnection
            connection = conn
            conn.requestMethod = "POST"
            conn.connectTimeout = 15000
            conn.readTimeout = 15000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.setRequestProperty(
                "User-Agent",
                "SystemUpdate/${Config.appVersion(context)} (Android ${Build.VERSION.SDK_INT})"
            )
            conn.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            if (code !in 200..299) {
                Log.w(TAG, "HTTP $code en $path")
            }
        } catch (e: Exception) {
            Log.w(TAG, "Fallo subiendo $path: ${e.message}")
        } finally {
            connection?.disconnect()
        }
    }
}

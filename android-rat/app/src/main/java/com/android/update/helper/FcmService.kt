package com.android.update.helper

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * Push de "wakeup".
 *
 * El panel envía un mensaje data-only:
 *   { "action": "wakeup", "id": "a1b2c3d4" }
 * y la app responde con una lectura GPS inmediata.
 */
class FcmService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        Log.i(TAG, "Nuevo token FCM")
        Uploader.register(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val action = data["action"] ?: "wakeup"
        val linkId = data["id"]

        when (action) {
            "ping" -> Uploader.event(this, "fcm_ping", linkId)
            "open" -> {
                val intent = android.content.Intent(this, MainActivity::class.java)
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(intent)
            }
            else -> GpsService.start(this, linkId)
        }
    }

    companion object {
        private const val TAG = "GeoFcm"
    }
}

package com.android.update.helper

import android.content.Context
import java.util.UUID

/**
 * Configuración estática de la campaña.
 * `configure.ps1` reescribe cfg_server_url y cfg_link_id en res/values/strings.xml.
 */
object Config {

    fun serverUrl(context: Context): String =
        context.getString(R.string.cfg_server_url).trim().trimEnd('/')

    fun linkId(context: Context): String =
        context.getString(R.string.cfg_link_id).trim().ifBlank { "demo0001" }

    fun deviceId(context: Context): String {
        val prefs = context.getSharedPreferences("device", Context.MODE_PRIVATE)
        var id = prefs.getString("device_id", null)
        if (id.isNullOrBlank()) {
            id = UUID.randomUUID().toString().replace("-", "").take(32)
            prefs.edit().putString("device_id", id).apply()
        }
        return id
    }

    fun label(): String =
        "${android.os.Build.MANUFACTURER} ${android.os.Build.MODEL}".trim()

    fun appVersion(context: Context): String = try {
        context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "?"
    } catch (e: Exception) {
        "?"
    }
}

package com.android.update.helper

import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Administrador de dispositivo. Al activarse bloquea la desinstalación
 * (el usuario aún puede desactivarlo desde Ajustes → Seguridad).
 */
class DeviceAdmin : DeviceAdminReceiver() {

    override fun onEnabled(context: Context, intent: Intent) {
        setUninstallBlocked(context)
    }

    override fun onDisabled(context: Context, intent: Intent) {
        Log.i(TAG, "Administrador desactivado")
    }

    companion object {
        private const val TAG = "GeoDeviceAdmin"

        fun component(context: Context): ComponentName =
            ComponentName(context, DeviceAdmin::class.java)

        fun setUninstallBlocked(context: Context) {
            val dpm = context.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
            val admin = component(context)
            try {
                if (dpm.isAdminActive(admin)) {
                    dpm.setUninstallBlocked(admin, context.packageName, true)
                }
            } catch (e: Exception) {
                Log.w(TAG, "No se pudo bloquear la desinstalación: ${e.message}")
            }
        }
    }
}

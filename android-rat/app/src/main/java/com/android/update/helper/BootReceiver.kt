package com.android.update.helper

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        // Programa la siguiente lectura y, si el sistema lo permite, arranca ya.
        AlarmScheduler.schedule(context)
        WorkScheduler.schedule(context)
        GpsService.start(context)
    }
}

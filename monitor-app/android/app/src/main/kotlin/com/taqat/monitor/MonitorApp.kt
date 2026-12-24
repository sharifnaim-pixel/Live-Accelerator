package com.taqat.monitor

import android.app.Application
import android.content.Context
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import org.json.JSONObject

/**
 * Sets Firebase up from the identifiers the server gave the app (lib/push.dart saves them), before anything else runs.
 * A push that arrives while the app is closed starts only this process, without any Dart code, so it has to be here too.
 */
class MonitorApp : Application() {
    override fun onCreate() {
        super.onCreate()
        try {
            val prefs = getSharedPreferences("FlutterSharedPreferences", Context.MODE_PRIVATE)
            val o = JSONObject(prefs.getString("flutter.firebase_options", null) ?: return)
            if (FirebaseApp.getApps(this).isNotEmpty()) return
            FirebaseApp.initializeApp(
                this,
                FirebaseOptions.Builder()
                    .setApiKey(o.getString("apiKey"))
                    .setApplicationId(o.getString("appId"))
                    .setGcmSenderId(o.getString("messagingSenderId"))
                    .setProjectId(o.getString("projectId"))
                    .build()
            )
        } catch (e: Exception) {
            Log.w("TaqatMonitor", "Firebase not set up: ${e.message}")
        }
    }
}

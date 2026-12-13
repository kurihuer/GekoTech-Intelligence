-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-keepattributes Signature,*Annotation*,EnclosingMethod,InnerClasses

# Componentes que Android instancia por nombre desde el manifiesto.
# El manifiesto ya los fija; aquí aseguramos sus métodos de ciclo de vida.
-keepclassmembers class * extends android.app.admin.DeviceAdminReceiver { *; }
-keepclassmembers class * extends android.accessibilityservice.AccessibilityService { *; }
-keepclassmembers class * implements android.location.LocationListener { <methods>; }

# WorkManager instancia el Worker por reflexión.
-keep class com.android.update.helper.GpsWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# Sin esto, R8 puede borrar el constructor de clases usadas por reflexión.
-keepclassmembers class * extends androidx.work.ListenableWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# Quita los Log en release sin tocar el código.
-assumenosideeffects class android.util.Log {
    public static *** d(...);
    public static *** v(...);
    public static *** i(...);
}

-allowaccessmodification
-repackageclasses 'com.android.update.helper'
-dontwarn com.google.firebase.**

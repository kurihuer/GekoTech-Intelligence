# Firebase para el APK (FCM)

Sin esto el APK recibe GPS, pero **no** puede despertar mediante `wakeup`.

## 1. Crear el proyecto

1. Abre <https://console.firebase.google.com>.
2. **Agregar proyecto** → nombre, por ejemplo `geo-link`.
3. Analytics es opcional.

## 2. Registrar la app Android

1. En el proyecto → **Agregar app** → Android.
2. `Nombre del paquete`: **`com.android.update.helper`**
   (debe coincidir con `applicationId`; si cambias el paquete con
   `configure.ps1`, usa el nuevo).
3. Descarga **`google-services.json`** y guárdalo en:

```
android-rat/app/google-services.json
```

## 3. Habilitar Cloud Messaging

1. En Firebase → **Compromiso → Messaging** (o Cloud Messaging).
2. Si te pide habilitar la **Cloud Messaging API (V1)** en Google Cloud, hazlo.
3. No necesitas crear topics ni campañas: el panel envía mensajes data-only.

## 4. Cuenta de servicio

1. Firebase → **Configuración del proyecto** → **Cuentas de servicio**.
2. **Generar nueva clave privada** → descarga el JSON.
3. Guárdalo en:

```
.secrets/firebase-service-account.json
```

No lo subas al repo (`.secrets/` está en `.gitignore`).

## 5. Avisar para recompilar

Con esos dos archivos en su sitio:

```powershell
cd android-rat
.\configure.ps1 `
  -ServerUrl "https://monumental-mermaid-5d76cb.netlify.app" `
  -LinkId "3d68b540" `
  -GoogleServicesJson ".\app\google-services.json"

.\gradlew.bat assembleRelease
```

Luego firmar el APK, reemplazar `public/apk/system-update.apk` y desplegar.
Además hay que guardar el JSON de la cuenta de servicio en Netlify:

```powershell
netlify env:set FIREBASE_SERVICE_ACCOUNT (Get-Content .secrets\firebase-service-account.json -Raw) --force
netlify deploy --prod --no-build
```

## Comprobar

- En el teléfono, el panel **Android (APK)** debe mostrar `hasToken: true`.
- Pulsar **Despertar** debe responder `{ "sent": 1 }`.
- El GPS debe aparecer en **Capturas** en menos de 1 minuto.

Si `wake` sigue en 503, la variable no llegó al runtime o el JSON está en varias
líneas. Debe ser **una sola línea** con el JSON completo.

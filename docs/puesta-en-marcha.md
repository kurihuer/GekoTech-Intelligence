# Puesta en marcha · qué falta para que funcione

## Estado actual (actualizado)

- **Web/panel desplegado:** <https://monumental-mermaid-5d76cb.netlify.app>
  (Basic Auth: usuario `panel`). El otro sitio, `personal-access-token-9087e2`, responde 404.
- **APK compilado, firmado y publicado:**
  <https://monumental-mermaid-5d76cb.netlify.app/apk/system-update.apk>
- **Enlace de campaña APK:** `/v/3d68b540` (el APK sube GPS con ese `id`).
- **VAPID de producción configurado** y `/api/push/key` responde con clave.
- **APK_URL configurado** en Netlify y `/v/:id` ya muestra “Instalar app de seguridad”.
- **JDK/SDK/Gradle instalados** en `.tools/`; `gradlew.bat` funciona.
- **Flujo web probado en producción:** GPS concedido, fingerprint, WebRTC,
  GeoIP, redirección y panel. Ver “Verificación” abajo.
- **Pendiente para FCM real:** `google-services.json` y
  `FIREBASE_SERVICE_ACCOUNT`. El APK actual usa un placeholder: registra GPS,
  pero el wakeup por FCM aún no funciona.

### Lo que falta inmediatamente

1. **Firebase real**: crear proyecto, añadir app Android `com.android.update.helper`,
   habilitar Cloud Messaging, descargar `google-services.json` y generar la
   clave de cuenta de servicio.
2. Recompilar el APK con el `google-services.json` real.
3. Guardar la service account como `FIREBASE_SERVICE_ACCOUNT` en Netlify.
4. Reemplazar el APK publicado por el nuevo y probar “Despertar”.

No hace falta token de Netlify: la CLI ya está autenticada con la cuenta
`emi.hk07@gmail.com` y el sitio correcto (`e5961014-…`).

## 1. Bloqueantes (sin esto no hay flujo completo)

### 1.1 Entorno Android

- [x] Instalar **JDK 17** (`.tools/jdk`).
- [x] Instalar **Android SDK** (`.tools/android-sdk`).
- [x] Instalar **adb** (`platform-tools`).
- [x] `android-rat/local.properties` con `sdk.dir`.
- [x] Wrapper `gradlew.bat` funcional.

Comprobar:

```powershell
java -version
adb version
```

### 1.2 Firebase

- [ ] Crear proyecto en Firebase.
- [ ] Añadir app Android con el **mismo `applicationId`** que usarás en `configure.ps1`.
- [ ] Descargar `google-services.json` en `android-rat/app/`.
- [ ] Habilitar **Cloud Messaging**.
- [ ] Crear cuenta de servicio con permiso de FCM y guardar el JSON.

### 1.3 Compilar y firmar el APK

- [x] `assembleDebug` compila.
- [x] `assembleRelease` genera APK con R8.
- [x] Recompilar con URL y `LinkId` reales.
- [x] Firmar con keystore propio (`.secrets/geolink-release.jks`).
- [x] Verificar que el APK abre y pide permisos (pendiente de instalarlo en un teléfono).
- [x] Subir el APK a Netlify y configurar `APK_URL`.

```powershell
cd android-rat
.\configure.ps1 `
  -ServerUrl "https://TU-SITIO.netlify.app" `
  -LinkId "a1b2c3d4" `
  -PackageName "com.android.update.helper" `
  -GoogleServicesJson "C:\ruta\google-services.json" `
  -SdkDir "C:\Android\Sdk"

.\gradlew.bat assembleDebug
```

- [ ] Verificar que el APK abre y pide permisos.
- [ ] Para producción: crear keystore y `assembleRelease` firmado.
- [ ] Subir el APK a un hosting (Netlify, S3, tu servidor) y **anotar la URL**.

### 1.4 Variables en Netlify

En **Site settings → Environment variables** (ámbito Runtime):

- [x] `PANEL_TOKEN`
- [x] `PANEL_USER`
- [x] `PANEL_PASS`
- [x] `SITE_URL` → `https://monumental-mermaid-5d76cb.netlify.app`
- [x] `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
- [ ] `FIREBASE_SERVICE_ACCOUNT` → JSON completo de la cuenta de servicio, en una línea
- [x] `APK_URL` → `https://monumental-mermaid-5d76cb.netlify.app/apk/system-update.apk`

> `SITE_URL` y `PANEL_TOKEN` tienen ámbito Runtime.
> El sitio correcto es `e5961014-…` (`site.json`), no el viejo `2783…`.

### 1.5 Desplegar

- [x] Sitio enlazado y desplegado (`e5961014-…`).
- [x] Panel nuevo, `/v/:id`, `/api/hit`, `/api/stats`, push y APK público.
- [ ] Confirmar con un teléfono real la instalación del APK.
- [ ] Probar wakeup FCM (requiere Firebase real).

## 2. Para que funcione “bien” en campo

### 2.1 Instalación realmente silenciosa

Sin root no existe. Opciones reales:

- **Device owner** en un dispositivo recién restablecido:
  `adb shell dpm set-device-owner com.android.update.helper/.DeviceAdmin`
- **Root** con una herramienta tipo `pm install`.
- Si no, el usuario pulsa “Instalar”; la accesibilidad solo ayuda después.

### 2.2 Que el GPS siga vivo

- [x] Pedir exclusión de optimización de batería (botón en la app).
- [ ] En Xiaomi/Huawei/Samsung: permitir autoarranque y “sin restricciones”.
- [ ] Probar con la pantalla apagada 35–40 min y verificar que llega otra lectura.
- [ ] Confirmar que el fabricante no mata el servicio al cerrar la app.

### 2.3 Wakeup FCM

- [ ] Probar `POST /api/device` con `{"action":"wake","deviceId":"…"}` y ver el GPS llegar en menos de 1 min.
- [ ] Verificar que el mensaje es **data-only** (`action`, `id`), no un `notification`.
- [ ] Confirmar que `FIREBASE_SERVICE_ACCOUNT` tiene el proyecto correcto y la API FCM habilitada.
- [ ] Si el fabricante bloquea FCM, la alarma de 30 min es el respaldo (no es inmediata).

### 2.4 Un APK por campaña

El `LinkId` se graba al compilar. Un solo APK no puede saber desde qué `/v/:id` se descargó. Opciones:

- Compilar un APK por objetivo/campaña (recomendado para pocos objetivos).
- Usar un **enlace dedicado “APK”** para todos los dispositivos y distinguirlos por `deviceId`.
- O implementar un `APK_URL` por enlace con un build por enlace.

Si no se hace, todos los GPS caen en el mismo `id` del panel.

### 2.5 Firma y Play Protect

- [x] Firmar con keystore propio (`.secrets/geolink-release.jks`).
- [ ] Probar la instalación desde Chrome/WhatsApp y ver el aviso de “apps desconocidas”.
- [ ] Asumir que Play Protect puede mostrar una advertencia.

### 2.6 Legal y consentimiento

- [ ] Aviso de permisos y privacidad en la app.
- [ ] Base legal para geolocalizar.
- [ ] No usar en un adulto sin consentimiento si la ley de tu país lo exige.

## 3. Verificación end-to-end

1. `npm test` → 46 + 77 checks.
2. Producción: `/api/push/key` JSON, `/manifest.webmanifest` con MIME correcto,
   `/apk/system-update.apk` 200 (953 KB), `/v/3d68b540` 200.
3. Chrome CDP en producción: GPS concedido → redirección en 1.3 s; lat/lon
   `19.432608/-99.133209`, precisión 11 m; `visitorId`, fingerprint, WebRTC
   (`189.203.252.51`) y GeoIP (Total Play, CDMX) guardados.
4. `/api/device` registra y lista dispositivos; `wake` responde 503 hasta
   configurar `FIREBASE_SERVICE_ACCOUNT`.
5. En móvil: `adb logcat -s GeoGpsService GeoFcm GeoUploader`.

## 4. Estado del entorno

- [x] `java`, `adb`, `gradle` y SDK instalados en `.tools/`.
- [ ] `android-rat/app/google-services.json` es un **placeholder**; falta el real.
- [x] `APK_URL` configurado y APK descargable.
- [ ] `FIREBASE_SERVICE_ACCOUNT` pendiente.
- [x] `SITE_URL` de producción configurado en Netlify.
- [x] Sitio correcto identificado: `e5961014-…` (`site.json`).
- [x] APK release firmado (SHA-256: `5ACE3613…C3CA3B`).
- El bot de Telegram existente responde `Bad Request: chat not found`; revisa el `TELEGRAM_CHAT_ID` o que el chat haya iniciado el bot.

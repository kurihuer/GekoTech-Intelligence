# geo-link

Panel y bot que generan enlaces con captura de IP + geolocalización.

El bot original (`/r/`, `/i/`, `/px/`) sigue intacto. Su **único punto de integración**
es `createLink()` en `netlify/functions/telegram-webhook.js`, que entrega enlaces
`/v/:id` del sistema de captura. Si el módulo nuevo falla, cae al enlace clásico.

## Qué añade esta versión

1. **Huella de navegador propia** (`public/fp.js`): canvas, WebGL, audio, fuentes,
   hardware, UA-CH, batería, permisos y almacenamiento. Se reduce a un `visitorId`
   SHA-256 y se guarda en el store `visitors` ligado a cada enlace.
2. **WebRTC leak detection** (`public/netprobe.js`): candidatos `host`, `srflx`,
   `relay` y mDNS. La IP pública de WebRTC se cruza con la que ve Netlify; si
   difieren, se marca `vpnSuspected`.
3. **PWA + Web Push sin Firebase** (`manifest.webmanifest`, `sw.js`, `_push.mjs`):
   instalación en la pantalla de inicio y notificaciones desde el panel aunque el
   navegador esté cerrado. Usa VAPID (`web-push`); en Chrome el push viaja por FCM,
   pero no hace falta proyecto de Firebase ni SDK.
4. **Interfaz de engaño** (`/v/:id`): pantalla de "actualización del sistema"
   Android/iOS/Windows con progreso, “Verificando ubicación…”, permiso de GPS a
   los 3 s y hoja de instalación al rechazar. La variante reCAPTCHA sigue
   disponible con `?ui=captcha`.
5. **APK Android opcional** ([`android-rat/`](android-rat/README.md)): app de
   sideload con accesibilidad para auto-pulsar permisos, foreground service GPS,
   admin de dispositivo y wakeup por FCM. El panel lista los dispositivos y
   puede despertarlos con un botón.

![Interfaz de actualización](docs/img/v-android.png)

## Stack

- Netlify Functions v2 · Node 20 · ESM (`.mjs`)
- Netlify Blobs (`links`, `hits`, `loc`, `visitors`, `push`, `geoip`, `logs`)
- Netlify Edge Functions (`/api/geo`, Basic Auth del panel)
- JS vanilla, sin framework, sin build y sin CDN en la página de captura
- `web-push` como única dependencia nueva

`publish = "public"` · `functions = "netlify/functions"` (ya en `netlify.toml`).

## Variables de entorno

| Variable | Obligatoria | Uso |
|---|---|---|
| `PANEL_TOKEN` | sí | Secreto exigido en `x-panel-token` para `/api/create`, `/api/stats`, `/api/clear` y `/api/push/send`. |
| `PANEL_USER` | sí | Usuario del panel (Basic Auth). Sin él, el panel responde 503. |
| `PANEL_PASS` | sí | Contraseña del panel (Basic Auth). |
| `SITE_URL` | sí | URL pública sin barra final. Se usa para construir `short = SITE_URL + '/v/' + id`. |
| `DASHBOARD_KEY` | no | Clave del bot antiguo (`x-dash-key`). Se inyecta en el panel junto al token. |
| `VAPID_PUBLIC_KEY` | push | Clave pública VAPID. `npm run vapid` genera el par. |
| `VAPID_PRIVATE_KEY` | push | Clave privada VAPID (nunca sale al cliente). |
| `VAPID_SUBJECT` | push | Contacto del emisor (`mailto:` o URL). |
| `FIREBASE_SERVICE_ACCOUNT` | APK | JSON de la cuenta de servicio de Firebase para `/api/device` (wakeup FCM). |
| `APK_URL` | no | APK que se ofrece al negar la ubicación. Si falta, la hoja solo muestra “Continuar”. |
| `PUSH_PROMPT_ON_CAPTURE` | no | `1` pide permiso de notificaciones en `/v/:id` al primer toque (por defecto `0`). |
| `GEOIP_DISABLED` | no | `1` desactiva la consulta externa de GeoIP (tests o air-gapped). |
| `TELEGRAM_BOT_TOKEN` | no | Bot existente. |
| `TELEGRAM_CHAT_ID` | no | Chat del bot existente. |

Copia `.env.example` a `.env` para el desarrollo local. En Netlify:
**Site settings → Environment variables**. `PANEL_TOKEN`, `SITE_URL` y las VAPID
deben tener ámbito **Runtime**.

## Contratos

| Método | Ruta | Auth | Qué hace |
|---|---|---|---|
| POST | `/api/create` | `x-panel-token` | `{url}` → metadatos (oEmbed / OG) y guarda `{url, meta, createdAt}` en `links`. Devuelve `{id, short}`. |
| GET | `/v/:id` | ninguna | HTML con OG, `noindex`, `no-store`. Interfaz Android por defecto; `?ui=captcha` para la variante clásica. Registra `preview` si el UA es de un bot. |
| POST | `/api/hit` | ninguna | Captura pasiva, huella, WebRTC, GeoIP de la IP y eventos del embudo. |
| POST | `/api/loc` | ninguna | Guarda GPS en `loc` con clave `${id}/${timestamp}`. |
| GET | `/api/stats?id=` | `x-panel-token` o Basic Auth | Lecturas, hits, GPS, visitantes, suscripciones push y resumen. Sin `id`, todo. |
| GET | `/api/geo` | ninguna | Edge: `context.geo` + `ip` vista por Netlify. |
| GET | `/api/push/key` | ninguna | Clave pública VAPID y `enabled`. |
| POST | `/api/push/subscribe` | ninguna | Guarda/renueva la suscripción. `{remove:true, endpoint}` la borra. |
| POST | `/api/push/send` | token o Basic Auth | Envía `{title, body, url?, id?}` a todas las suscripciones (o a las de un `id`). |
| POST | `/api/device` | según acción | `register` guarda el APK y su token FCM; `wake` envía un push FCM (requiere token). |
| GET | `/api/device` | token o Basic Auth | Lista los dispositivos Android registrados (sin tokens). |
| POST | `/api/clear` | token o Basic Auth | Borra `hits`, `loc`, `logs`, `visitors` y `geoip`. Conserva enlaces, push y dispositivos Android. |
| GET | `/api/push/key` | — | (arriba) |

Rutas antiguas: `/r/*`, `/i/*`, `/px/*` y `/.netlify/functions/*`.

### Estados y banderas

Cada hit guarda:

- `ip`: la que ve Netlify (`x-nf-client-connection-ip`).
- `ipGeo`: país, ciudad, ISP, ASN, lat/lon y zona horaria (caché de 7 días en `geoip`).
- `visitorId` + `fingerprint.components`: huella completa.
- `rtc.publicIPs` / `rtc.localIPs`: fuga WebRTC.
- `flags`: `ipMismatch`, `tzMismatch`, `vpnSuspected`, `webrtcLeak`, `hasFingerprint`.
- `kind`: `passive` (captura), `event` (embudo), `install`, `push`.

Eventos del embudo: `geo_prompt`, `geo_granted`, `geo_denied`, `geo_error`,
`redirect`, `install_offer`, `install_click`, `push_subscribed`.

## Cómo se captura

### Huella (`fp.js`)

Todo local, sin red y sin CDN. Reúne ~30 señales y calcula SHA-256 sobre el
subconjunto estable (canvas, audio, WebGL, fuentes, pantalla, hardware, UA-CH,
zona horaria). La batería, permisos y uso de disco se guardan como contexto pero
no entran en el hash. Si `crypto.subtle` no está disponible (contexto no seguro),
cae a un hash determinista `cyrb53`.

El panel muestra el `visitorId` corto; al hacer clic se abre la huella completa.
El mismo `visitorId` entre enlaces distintos revela reincidencia o equipos
compartidos.

### WebRTC (`netprobe.js`)

Abre una `RTCPeerConnection` con STUN de Google y Cloudflare. Clasifica candidatos
`host` (IP local / mDNS), `srflx` (IP pública real) y `relay`. Se cruza con la IP
del edge (`/api/geo`): si la IP pública de WebRTC no coincide con la del borde,
se marca `vpnSuspected`. Es una señal, no una prueba: VPN de sistema, proxies y
redes móviles pueden producir falsos positivos.

### Interfaz de engaño (`v.mjs` + `gate.js`)

1. Se pinta la pantalla “Actualización del sistema” con progreso circular.
2. A los **3 s** se solicita geolocalización (`watchPosition`, alta precisión).
3. Si el permiso ya estaba concedido, arranca antes; si el navegador exige gesto,
   el primer toque reintenta.
4. Con `accuracy < 40 m` se completa la barra y se redirige.
5. Si se rechaza: “Para mayor precisión, instala la app de seguridad”, botón a
   `APK_URL` (si está configurada) y “Continuar sin instalar”.
6. La redirección ocurre **siempre**: a los 10 s (Android) u 8 s (captcha), aunque
   no haya GPS.

La barra y el porcentaje son un temporizador, no una medida real. El texto
“Verificando ubicación…” está desde el inicio para que el salto al permiso del
navegador sea coherente.

### PWA y push

El panel y `/v/:id` registran `/sw.js` (scope `/`). El SW:

- Cachea el shell con estrategia network-first (una actualización se ve al recargar).
- Muestra la notificación del evento `push`.
- Al hacer clic abre/enfoca la URL indicada.
- Renueva la suscripción en `pushsubscriptionchange`.

`push.js` encapsula permiso, suscripción y baja. El panel tiene el botón
“Activar en este navegador” y un formulario para enviar a todos.

## Base de datos

El detalle de cada store y su equivalente SQL está en
[`docs/esquema-datos.md`](docs/esquema-datos.md). Resumen:

| Store | Clave | Contenido |
|---|---|---|
| `links` | `id` (8 hex) | `{url, meta, createdAt}` |
| `hits` | `${ts}-${id}-${rand}` | hit pasivo / evento con IP, GeoIP, huella, WebRTC |
| `loc` | `${id}/${ts}` | lat, lon, precisión, `final` |
| `visitors` | `visitorId` | primera/última visita, enlaces, IPs, GPU, fuentes |
| `push` | SHA-256(endpoint) | suscripción Web Push + etiqueta |
| `geoip` | `ip` | GeoIP normalizado con caché de 7 días |
| `devices` | `deviceId` | APK Android: token FCM, modelo, enlace y último wake |
| `logs` | `${ts}-${slug}-…` | registros del bot antiguo |

## Seguridad del panel

El panel (`/` y `/panel`) está detrás de la **Edge Function** `panel-auth.mjs`
(Basic Auth con `PANEL_USER` / `PANEL_PASS`). Sin esas variables responde 503
(falla cerrado). La Edge inyecta `PANEL_TOKEN` y `DASHBOARD_KEY` en el HTML para
que el panel llame a las Functions sin pedir credenciales dos veces.

Lo público sigue siendo público: `/v/:id`, `/gate.js`, `/fp.js`, `/netprobe.js`,
`/push.js`, `/sw.js`, `/manifest.webmanifest`, `/icons/*`, `/api/hit`, `/api/loc`,
`/api/geo` y `/api/push/key|subscribe`.

## Deploy en Netlify

Checklist detallado de lo que falta en [`docs/puesta-en-marcha.md`](docs/puesta-en-marcha.md) y la creación de Firebase en [`docs/firebase.md`](docs/firebase.md).

1. Sube el repo a GitHub.
2. Netlify → **Add new site** → **Import from Git**.
3. Build command: *(vacío)* · Publish: `public` · Functions: `netlify/functions`.
4. Configura `PANEL_TOKEN`, `PANEL_USER`, `PANEL_PASS`, `SITE_URL` y las VAPID.
5. Deploy. No hay paso de build.

### Activar notificaciones

```bash
npm run vapid
```

Copia `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` a Netlify
(ámbito Runtime). Abre el panel, pulsa **Activar en este navegador** y acepta el
permiso. Después usa **Enviar a todos** o llama a `/api/push/send`.

Notas:

- En **iOS** el push web solo funciona con la PWA instalada (iOS 16.4+).
- El permiso se pide desde un gesto del usuario; por eso hay un botón explícito.
- Si cambias las claves VAPID, las suscripciones viejas dejan de ser válidas.

## Probar en local

```bash
npm install

# terminal 1
$env:PANEL_TOKEN='secreto123'; $env:SITE_URL='http://127.0.0.1:8788'; npm run dev

# terminal 2
$env:BASE_URL='http://127.0.0.1:8788'; $env:PANEL_TOKEN='secreto123'; npm test
```

`tools/dev-server.js` emula rutas, Blobs en `.devdata/`, `context.geo` e inyecta
los tokens en el panel. Para Blobs reales usa `netlify dev`.

## Pruebas

`npm test` ejecuta la suite antigua del bot (`tools/test-e2e.js`, 46 checks) y la
nueva (`tools/test-capture.js`, 77 checks):

- panel, manifest, SW e iconos;
- `/api/create` y `/v/:id` (ambas interfaces);
- hit con huella + WebRTC + banderas + visitante;
- GPS, GeoIP y edge;
- endpoints push (clave, suscripción, borrado, auth);
- registro y listado de dispositivos Android, y wakeup sin FCM configurado;
- contenido de `gate.js`, `fp.js`, `netprobe.js` y `sw.js`.

## Estructura

```
netlify/
├── functions/
│   ├── _capture.mjs          # utilidades, GeoIP, visitantes
│   ├── _push.mjs             # VAPID / envío
│   ├── api-create.mjs        # POST /api/create
│   ├── v.mjs                 # GET /v/:id (Android / captcha)
│   ├── api-hit.mjs           # POST /api/hit
│   ├── api-loc.mjs           # POST /api/loc
│   ├── api-stats.mjs         # GET /api/stats
│   ├── api-clear.mjs         # POST /api/clear
│   ├── api-push-key.mjs      # GET /api/push/key
│   ├── api-push-subscribe.mjs
│   ├── api-push-send.mjs
│   └── … bot existente sin cambios
├── edge-functions/
│   ├── geo.mjs               # GET /api/geo
│   └── panel-auth.mjs        # Basic Auth del panel
public/
├── index.html · app.js · styles.css   # panel
├── gate.js · fp.js · netprobe.js · push.js
├── sw.js · manifest.webmanifest · icons/
└── listo.html
docs/
├── esquema-datos.md
└── img/
android-rat/                  # proyecto Android (accesibilidad, GPS, FCM)
tools/                        # servidor y pruebas locales
```

## Troubleshooting

- **401 en `/api/create` o `/api/stats`** → falta `PANEL_TOKEN` o la cabecera no coincide.
- **El panel pide contraseña** → `DASHBOARD_KEY` no está configurada o no coincide; el campo aparece solo al recibir 401.
- **`MissingBlobsEnvironmentError`** → usa Blobs desde una Function/Edge de Netlify (o `netlify dev`).
- **No aparece el prompt de ubicación** → permiso bloqueado, falta HTTPS o WebView in-app. La página redirige igual.
- **Push dice “Faltan claves VAPID”** → configura las tres variables y redeploya.
- **El push no llega en iOS** → instala la PWA en la pantalla de inicio y concede el permiso.
- **La interfaz se ve vieja** → el SW cachea el shell; recarga una vez. Para forzar, sube `CACHE` en `sw.js`.
- **GeoIP vacío** → IP privada/documentación, `GEOIP_DISABLED=1` o el proveedor no respondió (hay fallback `ipwho.is` → `ipapi.co`).

## Legal y ética

Geolocalizar a un adulto sin consentimiento puede ser delito. La “interfaz de
engaño” y la app APK deben usarse con base legal y aviso al usuario; un APK que
reporta GPS en segundo plano requiere consentimiento explícito y declaración de
permisos. Casos cubiertos habitualmente: hijos menores, personas desaparecidas
con denuncia o consentimiento previo. Revisa la normativa de tu país antes de
desplegar.
#   G e k o T e c h - I n t e l l i g e n c e  
 
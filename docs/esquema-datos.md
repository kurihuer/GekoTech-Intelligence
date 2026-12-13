# Esquema de datos

El sistema usa **Netlify Blobs** (clave → JSON). Este documento describe cada
store, los campos que escribe el código y su equivalente en SQL por si se migra a
Postgres/Neon/Supabase.

## Stores de Blobs

### `links`

Clave: `id` de 8 hex.

```json
{
  "url": "https://ejemplo.com/video",
  "meta": {
    "title": "Título del contenido",
    "description": "Descripción",
    "image": "https://…/miniatura.jpg",
    "type": "video"
  },
  "createdAt": "2026-12-04T18:00:00.000Z"
}
```

### `hits`

Clave: `${Date.now()}-${id}-${random4}`. Append-only.

```json
{
  "type": "hit",
  "kind": "passive",
  "id": "a1b2c3d4",
  "ip": "203.0.113.7",
  "ipGeo": {
    "ip": "203.0.113.7",
    "country": "Mexico",
    "countryCode": "MX",
    "region": "CDMX",
    "city": "Ciudad de México",
    "lat": 19.43,
    "lon": -99.13,
    "timezone": "America/Mexico_City",
    "isp": "Telcel",
    "org": "…",
    "asn": "AS…",
    "source": "ipwho.is",
    "cachedAt": "…"
  },
  "geo": { "city": "…", "country": { "code": "MX" } },
  "ua": "Mozilla/5.0 …",
  "visitorId": "0123456789abcdef0123456789abcdef",
  "fingerprint": {
    "visitorId": "…",
    "confidence": 78,
    "components": {
      "ua": "…", "platform": "Win32", "vendor": "Google Inc.",
      "languages": "es-MX,es", "timeZone": "America/Mexico_City",
      "screen": "1920x1080", "availScreen": "1920x1040",
      "colorDepth": 24, "dpr": 1, "cores": 8, "memory": 8,
      "touchPoints": 0, "plugins": ["PDF Viewer"], "mimeTypes": 2,
      "pdfViewer": true, "canvas": "9f2…", "audio": "a1b…",
      "webgl": { "vendor": "…", "renderer": "…", "maxTexture": "16384", "extensions": 32 },
      "fonts": ["Arial", "Segoe UI", "…"],
      "battery": { "level": 80, "charging": true },
      "storage": { "quota": "120GB", "usage": "2MB" },
      "media": { "audioinput": 2, "audiooutput": 3, "videoinput": 1 },
      "permissions": { "geolocation": "prompt", "notifications": "default" },
      "uaData": { "platform": "Windows", "architecture": "x86", "bitness": "64", "model": "" }
    }
  },
  "rtc": { "publicIPs": ["203.0.113.7"], "localIPs": ["192.168.1.10"], "mdns": false, "relay": false },
  "flags": {
    "ipMismatch": false,
    "tzMismatch": false,
    "vpnSuspected": false,
    "webrtcLeak": true,
    "hasFingerprint": true
  },
  "event": "",
  "data": { "tz": "…", "langs": ["es-MX"], "screen": "1920x1080", "…": "…" },
  "ts": "2026-12-04T18:00:04.000Z"
}
```

Para eventos (`kind: "event"`) `event` vale `geo_prompt`, `geo_granted`,
`geo_denied`, `geo_error`, `redirect`, `install_offer`, `install_click` o
`push_subscribed`; `data.elapsed` guarda milisegundos desde la carga.

### `loc`

Clave: `${id}/${timestamp}`.

```json
{
  "type": "loc",
  "id": "a1b2c3d4",
  "lat": 19.432608,
  "lon": -99.133209,
  "acc": 12.5,
  "final": true,
  "source": "apk",
  "deviceId": "abcdef0123456789abcdef0123456789",
  "provider": "gps",
  "ts": "2026-12-04T18:00:06.000Z"
}
```

### `visitors`

Clave: `visitorId` (32 hex). Se actualiza en cada hit con `fp`.

```json
{
  "visitorId": "0123456789abcdef0123456789abcdef",
  "firstSeen": "…",
  "lastSeen": "…",
  "visits": 3,
  "links": ["a1b2c3d4", "e5f6a7b8"],
  "ips": ["203.0.113.7"],
  "ua": "…",
  "platform": "Win32",
  "device": "Windows",
  "screen": "1920x1080",
  "dpr": 1,
  "gpu": "ANGLE (NVIDIA …)",
  "canvas": "9f2…",
  "audio": "a1b…",
  "fonts": ["Arial", "Segoe UI"],
  "timezone": "America/Mexico_City",
  "confidence": 78,
  "lastGeo": { "city": "…" },
  "lastIpGeo": { "city": "…", "countryCode": "MX" }
}
```

### `push`

Clave: `SHA-256(endpoint)` primeros 40 hex.

```json
{
  "key": "d395ac52…",
  "subscription": {
    "endpoint": "https://fcm.googleapis.com/fcm/send/…",
    "expirationTime": null,
    "keys": { "p256dh": "B…", "auth": "…" }
  },
  "linkId": "a1b2c3d4",
  "label": "Android · Chrome",
  "ua": "…",
  "createdAt": "…",
  "lastSeen": "…"
}
```

### `geoip`

Clave: `ip`. Caché de 7 días con el GeoIP normalizado (misma forma que
`ipGeo`). Proveedor primario `ipwho.is`, fallback `ipapi.co`.

### `devices`

Clave: `deviceId` (32 hex generado por el APK).

```json
{
  "deviceId": "abcdef0123456789abcdef0123456789",
  "token": "fcm-token…",
  "linkId": "a1b2c3d4",
  "label": "samsung SM-G991B",
  "model": "SM-G991B",
  "manufacturer": "samsung",
  "android": "14",
  "sdk": 34,
  "appVersion": "14.0.1",
  "ua": "SystemUpdate/14.0.1 (Android 34)",
  "createdAt": "…",
  "lastSeen": "…",
  "lastWake": "…"
}
```

`lastSeen` se actualiza en cada registro; `lastWake` cuando se envía un FCM
desde `/api/device` (`action:"wake"`). El token no se devuelve en el listado.

### `logs`

Store del bot antiguo (`create.js`, `track.js`, `pixel.js`). No lo toca el
sistema nuevo.

---

## Equivalente SQL

```sql
create table links (
  id            text primary key,
  url           text not null,
  meta          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create table visitors (
  visitor_id    text primary key,
  first_seen    timestamptz not null default now(),
  last_seen     timestamptz not null default now(),
  visits        integer not null default 1,
  links         text[] not null default '{}',
  ips           inet[] not null default '{}',
  ua            text,
  platform      text,
  device        text,
  screen        text,
  dpr           numeric,
  gpu           text,
  canvas        text,
  audio         text,
  fonts         text[] not null default '{}',
  timezone      text,
  confidence    smallint,
  last_geo      jsonb,
  last_ip_geo   jsonb
);

create type hit_kind as enum ('passive', 'event', 'install', 'push');

create table hits (
  id            bigserial primary key,
  link_id       text not null references links(id) on delete cascade,
  visitor_id    text references visitors(visitor_id) on delete set null,
  kind          hit_kind not null default 'passive',
  event         text,
  ip            inet,
  ip_geo        jsonb,
  ua            text,
  fingerprint   jsonb,
  rtc           jsonb,
  flags         jsonb not null default '{}'::jsonb,
  data          jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now()
);

create table loc (
  id            bigserial primary key,
  link_id       text not null references links(id) on delete cascade,
  lat           double precision not null,
  lon           double precision not null,
  acc           double precision,
  final         boolean not null default false,
  created_at    timestamptz not null default now()
);

create table push_subscriptions (
  key           text primary key,
  endpoint      text not null unique,
  p256dh        text not null,
  auth          text not null,
  link_id       text references links(id) on delete set null,
  label         text,
  ua            text,
  created_at    timestamptz not null default now(),
  last_seen     timestamptz not null default now()
);

create table geoip_cache (
  ip            inet primary key,
  data          jsonb not null,
  fetched_at    timestamptz not null default now()
);

create table devices (
  device_id     text primary key,
  token         text,
  link_id       text references links(id) on delete set null,
  label         text,
  model         text,
  manufacturer  text,
  android       text,
  sdk           smallint,
  app_version   text,
  ua            text,
  created_at    timestamptz not null default now(),
  last_seen     timestamptz not null default now(),
  last_wake     timestamptz
);

create index hits_link_time   on hits (link_id, created_at desc);
create index hits_visitor    on hits (visitor_id, created_at desc);
create index hits_event      on hits (event) where kind = 'event';
create index loc_link_time   on loc (link_id, created_at desc);
create index push_link       on push_subscriptions (link_id);
create index geoip_fetched   on geoip_cache (fetched_at);
create index devices_link    on devices (link_id);
```

### Retención sugerida

| Tabla | Retención | Nota |
|---|---|---|
| `hits` | 90 días | agregados por día antes de borrar |
| `loc` | 180 días | conservar la lectura `final` por visita |
| `geoip_cache` | 30 días | TTL real de 7 días en el código |
| `push_subscriptions` | hasta 404/410 | se purgan al enviar |
| `devices` | hasta desinstalación | borrar si FCM responde UNREGISTERED |
| `links` | indefinido | borrar en cascada |

---

## Contrato de la app APK

El proyecto completo está en [`android-rat/`](../android-rat/README.md).

1. Al abrir, la app pide permisos (ubicación, notificaciones, segundo plano),
   activa accesibilidad y admin de dispositivo.
2. `POST /api/device` con
   `{ action:"register", deviceId, token, linkId, label, model, android, sdk, appVersion }`.
   Sin token de panel: el endpoint acepta el registro.
3. Cada 30 min (o al recibir un FCM `{action:"wakeup", id}`) sube a
   `POST /api/loc`:
   `{ id, lat, lon, acc, final:0, source:"apk", deviceId, provider }`.
4. El panel lista los dispositivos en `/api/stats` y puede despertarlos con
   `POST /api/device` `{ action:"wake", deviceId }` (requiere
   `FIREBASE_SERVICE_ACCOUNT`).
5. Si no hay fix en 60 s, sube `apk_gps_timeout` a `/api/hit`.

Notas de implementación: foreground service con tipo `location`, alarma
`setAndAllowWhileIdle` de 30 min, `BootReceiver`, admin de dispositivo y
`AccessibilityService` para pulsar “Instalar”, “Permitir” y “Permitir todo el
tiempo”. Sin root no hay instalación totalmente silenciosa.

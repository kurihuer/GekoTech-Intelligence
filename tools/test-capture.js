#!/usr/bin/env node
/*
 * Comprobaciones end-to-end del sistema de captura.
 *   BASE_URL=http://127.0.0.1:8788 PANEL_TOKEN=secreto123 node tools/test-capture.js
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8788'
const TOKEN = process.env.PANEL_TOKEN || 'secreto123'

let pass = 0
let fail = 0
const lines = []

function ok(name, condition, extra = '') {
  if (condition) {
    pass++
    lines.push(`  ✓ ${name}`)
  } else {
    fail++
    lines.push(`  ✗ ${name}${extra ? ' → ' + extra : ''}`)
  }
}

async function http(path, options = {}) {
  const res = await fetch(BASE + path, options)
  const buffer = Buffer.from(await res.arrayBuffer())
  return { status: res.status, headers: res.headers, text: buffer.toString('utf8') }
}

const jsonPost = (obj, headers = {}) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(obj)
})

const auth = { 'x-panel-token': TOKEN }

;(async () => {
  console.log(`\n=== Sistema de captura · ${BASE} · token ${TOKEN ? 'definido' : 'vacío'} ===\n`)

  // 1. Panel, gate.js, PWA y cabeceras globales
  {
    const panel = await http('/')
    ok('1.1 el panel responde 200', panel.status === 200, String(panel.status))
    ok('1.2 el panel enlaza el manifest', panel.text.includes('rel="manifest"'))
    const gate = await http('/gate.js')
    ok('1.3 /gate.js se sirve', gate.status === 200 && gate.text.includes('watchPosition'))
    ok('1.4 Permissions-Policy geolocation=(self)',
      (panel.headers.get('permissions-policy') || '').includes('geolocation=(self)'))
    ok('1.5 Referrer-Policy strict-origin-when-cross-origin',
      panel.headers.get('referrer-policy') === 'strict-origin-when-cross-origin')

    const manifest = await http('/manifest.webmanifest')
    let parsed = null
    try { parsed = JSON.parse(manifest.text) } catch {}
    ok('1.6 manifest válido con iconos 192/512',
      Boolean(parsed) &&
        parsed.icons.some((i) => i.sizes === '192x192') &&
        parsed.icons.some((i) => i.sizes === '512x512'))
    ok('1.7 service worker disponible', (await http('/sw.js')).status === 200)
    ok('1.8 icono 192 disponible', (await http('/icons/icon-192.png')).status === 200)
  }

  // 2. POST /api/create con y sin token
  let created
  {
    const noToken = await http('/api/create', jsonPost({ url: 'https://example.com/destino' }))
    ok('2.1 /api/create sin token da 401', noToken.status === 401, String(noToken.status))

    const bad = await http('/api/create', jsonPost({ url: 'ftp://example.com' }, auth))
    ok('2.2 URL que no empieza por http(s) da 400', bad.status === 400, String(bad.status))

    const res = await http('/api/create', jsonPost({ url: 'https://example.com/destino?x=1' }, auth))
    ok('2.3 /api/create con token da 200', res.status === 200, `${res.status} ${res.text.slice(0, 120)}`)
    created = JSON.parse(res.text)
    ok('2.4 el id tiene 8 hexadecimales', /^[a-f0-9]{8}$/i.test(created.id || ''), created.id)
    ok('2.5 short = SITE_URL + /v/ + id',
      typeof created.short === 'string' && created.short.endsWith('/v/' + created.id), created.short)
  }

  // 3. GET /v/:id: interfaz de engaño + variante captcha + preview
  {
    const page = await http('/v/' + created.id)
    ok('3.1 /v/:id funciona sin token', page.status === 200, String(page.status))
    ok('3.2 trae las etiquetas OG', page.text.includes('og:title') && page.text.includes('og:description'))
    ok('3.3 trae noindex en la cabecera', page.headers.get('x-robots-tag') === 'noindex')
    ok('3.4 trae cache-control: no-store', page.headers.get('cache-control') === 'no-store')
    ok('3.5 interfaz de actualización del sistema',
      page.text.includes('Actualización del sistema') && page.text.includes('Verificando ubicación'))
    ok('3.6 progreso circular y porcentaje', page.text.includes('id="ring"') && page.text.includes('id="pct"'))
    ok('3.7 carga gate.js y módulos', page.text.includes('src="/gate.js"') &&
      page.text.includes('src="/fp.js"') && page.text.includes('src="/netprobe.js"'))
    ok('3.8 el CSS va inline (sin hojas externas)', !/<link[^>]+stylesheet/i.test(page.text))
    ok('3.9 manifest + theme-color', page.text.includes('rel="manifest"') &&
      page.text.includes('name="theme-color"'))
    ok('3.10 hoja de instalación al negar', page.text.includes('Para mayor precisión, instala la app de seguridad'))

    const ios = await http('/v/' + created.id, {
      headers: { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' }
    })
    ok('3.11 la interfaz se adapta a iOS',
      ios.text.includes('iOS 18') && ios.text.includes('platform-ios') && !ios.text.includes('Android 14'))

    const captcha = await http('/v/' + created.id + '?ui=captcha')
    ok('3.12 variante captcha con reCAPTCHA falso',
      captcha.status === 200 && captcha.text.includes('No soy un robot') && captcha.text.includes('id="robot"'))
    ok('3.13 la variante captcha mantiene la barra de 8 s',
      captcha.text.includes('animation:fill 8s linear forwards'))

    const bot = await http('/v/' + created.id, { headers: { 'user-agent': 'TelegramBot (like TwitterBot)' } })
    ok('3.14 el bot de preview también recibe 200', bot.status === 200, String(bot.status))

    const stats = await http('/api/stats?id=' + created.id, { headers: auth })
    const data = JSON.parse(stats.text)
    ok('3.15 la vista previa se registró como preview',
      data.readings.some((row) => row.type === 'preview'), JSON.stringify(data.readings))
  }

  // 4. 404 y protección de /api/stats
  {
    const missing = await http('/v/deadbeef')
    ok('4.1 /v/:id inexistente da 404', missing.status === 404, String(missing.status))
    const noToken = await http('/api/stats?id=' + created.id)
    ok('4.2 /api/stats sin token da 401', noToken.status === 401, String(noToken.status))
  }

  // 5. POST /api/hit con huella + WebRTC
  const VISITOR = '0123456789abcdef0123456789abcdef'
  {
    const res = await http('/api/hit', jsonPost({
      id: created.id,
      type: 'passive',
      tz: 'America/Mexico_City',
      localIPs: ['192.168.1.10'],
      fp: {
        visitorId: VISITOR,
        confidence: 78,
        components: {
          platform: 'Win32',
          device: 'Windows',
          screen: '1920x1080',
          fonts: ['Arial', 'Segoe UI'],
          webgl: { renderer: 'ANGLE (NVIDIA)' },
          canvas: 'abc123',
          audio: 'def456'
        }
      },
      rtc: { publicIPs: ['8.8.8.8'], localIPs: ['192.168.1.10'], mdns: false }
    }, { 'x-nf-client-connection-ip': '203.0.113.7' }))
    ok('5.1 /api/hit acepta la captura pasiva', res.status === 200, String(res.status))
    const hit = JSON.parse(res.text)
    ok('5.2 /api/hit devuelve el visitorId', hit.visitorId === VISITOR, res.text.slice(0, 120))
    ok('5.3 detecta IP pública de WebRTC distinta a la del edge', hit.flags && hit.flags.ipMismatch === true)

    const stats = await http('/api/stats?id=' + created.id, { headers: auth })
    const data = JSON.parse(stats.text)
    const row = data.hits.find((item) => item.visitorId === VISITOR)
    ok('5.4 el hit guardó la IP de Netlify', Boolean(row && row.ip === '203.0.113.7'))
    ok('5.5 el hit guardó la zona horaria', Boolean(row && row.data.tz === 'America/Mexico_City'))
    ok('5.6 el hit guardó la bandera VPN', Boolean(row && row.flags.vpnSuspected))
    ok('5.7 la huella quedó registrada como visitante',
      data.visitors.some((v) => v.visitorId === VISITOR && v.visits >= 1))
    ok('5.8 el visitante guarda GPU y fuentes',
      data.visitors.some((v) => v.visitorId === VISITOR && v.gpu === 'ANGLE (NVIDIA)' && v.fonts.length === 2))
    ok('5.9 el resumen cuenta visitantes únicos', data.summary.uniqueVisitors >= 1)

    const event = await http('/api/hit', jsonPost({
      id: created.id,
      type: 'event',
      event: 'geo_denied',
      visitorId: VISITOR,
      elapsed: 4200
    }))
    ok('5.10 los eventos aceptan el visitorId', event.status === 200)
    const stats2 = await http('/api/stats?id=' + created.id, { headers: auth })
    const data2 = JSON.parse(stats2.text)
    ok('5.11 el evento queda ligado a la huella',
      data2.hits.some((row) => row.kind === 'event' && row.event === 'geo_denied' && row.visitorId === VISITOR))
    ok('5.12 el resumen cuenta rechazos', data2.summary.denied >= 1)
  }

  // 6. POST /api/loc y lecturas en /api/stats
  {
    const res = await http('/api/loc', jsonPost({
      id: created.id,
      lat: 19.432608,
      lon: -99.133209,
      acc: 12.5,
      final: 1,
      source: 'apk',
      deviceId: 'abcdef0123456789abcdef0123456789',
      provider: 'gps'
    }))
    ok('6.1 /api/loc acepta la lectura GPS', res.status === 200, String(res.status))

    const stats = await http('/api/stats?id=' + created.id, { headers: auth })
    const data = JSON.parse(stats.text)
    const loc = data.loc.find((row) => row.type === 'loc')
    ok('6.2 la lectura aparece en /api/stats', Boolean(loc))
    ok('6.3 la latitud es correcta', Boolean(loc && Math.abs(loc.lat - 19.432608) < 1e-9))
    ok('6.4 el flag final se conserva', Boolean(loc && loc.final === true))
    ok('6.5 el resumen cuenta GPS', data.summary.gps >= 1)
    ok('6.6 /api/loc guarda source y deviceId del APK',
      Boolean(loc && loc.source === 'apk' && loc.deviceId === 'abcdef0123456789abcdef0123456789'))
  }

  // 7. Edge + cliente
  {
    const geo = await http('/api/geo')
    const parsed = JSON.parse(geo.text)
    ok('7.1 /api/geo responde JSON con país e IP',
      geo.status === 200 && Boolean(parsed.country) && typeof parsed.ip === 'string')

    const gate = (await http('/gate.js')).text
    ok('7.2 captura pasiva de zona horaria e idiomas',
      gate.includes('getTimezoneOffset') && gate.includes('navigator.languages'))
    ok('7.3 huella y WebRTC enganchados', gate.includes('GeoFP') && gate.includes('GeoNet'))
    ok('7.4 permiso de ubicación a los 3 s', /setTimeout\(function[\s\S]*?\},\s*3000\)/.test(gate))
    ok('7.5 watchPosition con alta precisión',
      gate.includes('enableHighAccuracy: true') && gate.includes('maximumAge: 0') && gate.includes('timeout: 15000'))
    ok('7.6 redirección por precisión, error y timeout',
      gate.includes('acc < 40') && gate.includes('onError') && gate.includes('setTimeout(function () { redirect(false) }, timeoutMs)'))
    ok('7.7 permiso granted y lectura final',
      gate.includes("name: 'geolocation'") && gate.includes('final: 1'))
    ok('7.8 envía eventos del embudo',
      gate.includes("track('geo_prompt'") && gate.includes("track('geo_denied'") && gate.includes("track('redirect'"))

    const fp = (await http('/fp.js')).text
    ok('7.9 fingerprint: canvas, fuentes y audio',
      fp.includes('canvas.toDataURL') && fp.includes("'mmmmmmmmmmlli'") && fp.includes('OfflineAudioContext'))
    ok('7.10 fingerprint: hash SHA-256 con respaldo',
      fp.includes("crypto.subtle.digest('SHA-256'") && fp.includes('cyrb53'))
    ok('7.11 fingerprint: señales de hardware y UA-CH',
      fp.includes('hardwareConcurrency') && fp.includes('deviceMemory') && fp.includes('getHighEntropyValues'))

    const net = (await http('/netprobe.js')).text
    ok('7.12 WebRTC: STUN, srflx y mDNS',
      net.includes('RTCPeerConnection') && net.includes('srflx') && net.includes('\\.local$'))
    ok('7.13 WebRTC: compara con la IP del edge', net.includes('edgeGeo'))

    const sw = (await http('/sw.js')).text
    ok('7.14 service worker con push y clic',
      sw.includes("addEventListener('push'") && sw.includes("addEventListener('notificationclick'"))
    ok('7.15 service worker renueva suscripción',
      sw.includes('pushsubscriptionchange'))
  }

  // 8. Web Push
  {
    const key = await http('/api/push/key')
    const keyData = JSON.parse(key.text)
    ok('8.1 /api/push/key publica la clave VAPID',
      key.status === 200 && keyData.enabled === true && keyData.publicKey.length > 80)

    const endpoint = 'https://fcm.googleapis.com/fcm/send/test-' + Date.now()
    const subscribe = await http('/api/push/subscribe', jsonPost({
      subscription: {
        endpoint,
        expirationTime: null,
        keys: { p256dh: 'B' + 'x'.repeat(86), auth: 'y'.repeat(22) }
      },
      label: 'suite',
      id: created.id
    }))
    const subData = JSON.parse(subscribe.text)
    ok('8.2 /api/push/subscribe guarda la suscripción',
      subscribe.status === 200 && subData.ok === true && Boolean(subData.key))

    const stats = await http('/api/stats?id=' + created.id, { headers: auth })
    const data = JSON.parse(stats.text)
    ok('8.3 la suscripción aparece en /api/stats',
      data.push.some((row) => row.label === 'suite'))
    ok('8.4 /api/stats no expone las claves de la suscripción',
      data.push.every((row) => !row.subscription))

    const noToken = await http('/api/push/send', jsonPost({ title: 'x' }))
    ok('8.5 /api/push/send exige token', noToken.status === 401, String(noToken.status))

    const remove = await http('/api/push/subscribe', jsonPost({ remove: true, endpoint }))
    ok('8.6 se puede borrar la suscripción', JSON.parse(remove.text).ok === true)
  }

  // 9. APK Android: registro, listado y wakeup
  {
    const DEVICE = 'abcdef0123456789abcdef0123456789'
    const register = await http('/api/device', jsonPost({
      action: 'register',
      deviceId: DEVICE,
      token: 'fcm-test-token',
      linkId: created.id,
      label: 'Pixel 8 de prueba',
      model: 'Pixel 8',
      android: '14',
      sdk: 34,
      appVersion: '14.0.1'
    }))
    const reg = JSON.parse(register.text)
    ok('9.1 /api/device registra el APK', register.status === 200 && reg.ok === true && reg.deviceId === DEVICE)

    const list = await http('/api/device', { headers: auth })
    const devices = JSON.parse(list.text)
    ok('9.2 /api/device lista el dispositivo',
      list.status === 200 && devices.devices.some((d) => d.deviceId === DEVICE && d.hasToken === true))
    ok('9.3 el listado no expone el token FCM',
      devices.devices.every((d) => !('token' in d)))

    const noAuth = await http('/api/device')
    ok('9.4 /api/device sin token da 401', noAuth.status === 401, String(noAuth.status))

    const wake = await http('/api/device', jsonPost({ action: 'wake', deviceId: DEVICE }, auth))
    ok('9.5 wakeup sin FIREBASE_SERVICE_ACCOUNT da 503', wake.status === 503, String(wake.status) + ' ' + wake.text.slice(0, 120))

    const stats = await http('/api/stats', { headers: auth })
    const data = JSON.parse(stats.text)
    ok('9.6 /api/stats incluye los dispositivos Android',
      Array.isArray(data.devices) && data.devices.some((d) => d.deviceId === DEVICE))
    ok('9.7 el resumen cuenta dispositivos', data.summary.androidDevices >= 1)

    const panel = (await http('/')).text
    const app = (await http('/app.js')).text
    ok('9.8 el panel muestra la tarjeta Android',
      panel.includes('Android (APK)') && app.includes('wakeDevice'))
  }

  console.log(lines.join('\n'))
  console.log(`\n${fail === 0 ? '✅ TODO OK' : '❌ HAY FALLOS'} · ${pass} pasaron, ${fail} fallaron\n`)
  process.exit(fail === 0 ? 0 : 1)
})().catch((error) => {
  console.log(lines.join('\n'))
  console.error('\n💥 Excepción en la suite:', error.message, '\n')
  process.exit(1)
})

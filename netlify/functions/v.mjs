/*
 * GET /v/:id — página de verificación.
 *
 * Dos interfaces, misma captura:
 *   - por defecto: "actualización del sistema" (Android), con progreso falso
 *     de 3 s antes de pedir la geolocalización y hoja de instalación al negar.
 *   - ?ui=captcha: la tarjeta reCAPTCHA clásica (compatibilidad y A/B).
 *
 * Sin token, OG del registro, noindex y cache-control: no-store. Todo el CSS
 * va inline; los únicos recursos externos son los del propio sitio.
 */
import { html, store, PREVIEW_UA, header, clientIp, esc, validId, siteUrl } from './_capture.mjs'

const CAPTCHA_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%}
body{background:#f7f8fa;color:#202124;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;display:flex;align-items:center;justify-content:center;padding:18px}
.wrap{width:100%;max-width:440px}
.card{background:#fff;border:1px solid #e4e6eb;border-radius:12px;box-shadow:0 2px 12px rgba(0,0,0,.06);overflow:hidden}
.captcha{width:302px;max-width:100%;height:74px;margin:22px auto 18px;background:#fff;border:1px solid #d3d3d3;border-radius:3px;box-shadow:0 1px 2px rgba(0,0,0,.08);display:flex;align-items:center;padding:0 12px}
.cap-left{flex:1;min-width:0}
.cb{position:relative;display:flex;align-items:center;gap:12px;cursor:pointer}
.cb input{position:absolute;left:0;top:0;width:28px;height:28px;margin:0;opacity:0;cursor:pointer;z-index:2}
.cb-box{position:relative;width:28px;height:28px;flex:0 0 28px;border:2px solid #c4c7c5;border-radius:3px;background:#fff;transition:border-color .15s,background .15s}
.cb-box:after{content:"";position:absolute;left:6px;top:4px;width:9px;height:15px;border:solid #34a853;border-width:0 3px 3px 0;transform:rotate(45deg) scale(0);transition:transform .15s}
.cb input:checked + .cb-box{border-color:transparent;background:transparent;animation:boxIn .2s linear 1.15s both}
.cb input:checked + .cb-box:after{animation:checkIn .2s linear 1.15s both}
.cb input:active + .cb-box{border-color:#9aa0a6;box-shadow:0 0 0 4px rgba(60,64,67,.08)}
.cb-spinner{position:absolute;left:0;top:0;width:28px;height:28px;border:3px solid #e3e3e3;border-top-color:#34a853;border-radius:50%;opacity:0;pointer-events:none}
.cb input:checked ~ .cb-spinner{opacity:1;animation:spin .8s linear infinite,fadeOut .2s linear 1.05s forwards}
.cb-label{font:14px Roboto,Arial,sans-serif;color:#3c4043;white-space:nowrap}
.cap-right{width:70px;flex:0 0 70px;border-left:1px solid #e8e8e8;padding-left:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px}
.rc-logo{width:34px;height:34px;line-height:0}
.rc-word{font:10px Roboto,Arial,sans-serif;color:#5f6368;letter-spacing:.2px}
.rc-links{font:8px Roboto,Arial,sans-serif;color:#9aa0a6;white-space:nowrap}
.rc-links a{color:#1a0dab;text-decoration:none}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes fadeOut{to{opacity:0}}
@keyframes boxIn{from{opacity:0}to{opacity:1}}
@keyframes checkIn{from{transform:rotate(45deg) scale(0)}to{transform:rotate(45deg) scale(1)}}
.progress{height:6px;background:#eceff1;overflow:hidden}
.progress i{display:block;height:100%;width:0;background:#4285f4;animation:fill 8s linear forwards}
@keyframes fill{from{width:0}to{width:100%}}
.status{padding:12px 20px 16px;font-size:12px;color:#5f6368}
.player{position:relative;margin-bottom:14px;border-radius:12px;overflow:hidden;background:#000;aspect-ratio:16/9}
.player img{width:100%;height:100%;object-fit:cover;display:block}
.play{position:absolute;inset:0;margin:auto;width:68px;height:48px;border:0;border-radius:12px;background:rgba(0,0,0,.62);cursor:pointer}
.play:after{content:"";position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);border-left:18px solid #fff;border-top:11px solid transparent;border-bottom:11px solid transparent}
.foot{margin-top:10px;text-align:center;font-size:10px;color:#9aa0a6}
`

const ANDROID_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{height:100%}
body{background:#070a12;color:#eef1f8;font:14px/1.45 Roboto,-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;overflow:hidden;-webkit-tap-highlight-color:transparent}
body:before{content:"";position:fixed;inset:0;background:radial-gradient(900px 500px at 50% -10%,#1b2b57 0%,#0b1020 45%,#070a12 100%);z-index:-1}
.os{height:100%;display:flex;flex-direction:column;max-width:520px;margin:0 auto;padding:0 22px}
.statusbar{height:38px;display:flex;align-items:center;justify-content:space-between;font-size:12.5px;color:#cfd6e6;letter-spacing:.3px}
.sb-right{display:flex;align-items:center;gap:7px}
.sb-right svg{display:block}
.battery{width:22px;height:11px;border:1.5px solid #cfd6e6;border-radius:3px;position:relative;padding:1.5px}
.battery:after{content:"";position:absolute;right:-4px;top:3px;width:2px;height:5px;background:#cfd6e6;border-radius:0 2px 2px 0}
.battery i{display:block;height:100%;width:72%;background:#9fe6b3;border-radius:1px}
.screen{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:8px 0 4px}
.mark{width:58px;height:58px;border-radius:16px;background:linear-gradient(145deg,rgba(57,138,255,.22),rgba(52,168,83,.18));border:1px solid rgba(120,170,255,.25);display:grid;place-items:center;margin-bottom:26px;box-shadow:0 10px 30px rgba(30,90,200,.18)}
.mark svg{display:block}
.ring{--p:8;width:152px;height:152px;border-radius:50%;background:conic-gradient(#35d07f calc(var(--p)*1%),rgba(255,255,255,.08) 0);display:grid;place-items:center;position:relative;margin-bottom:26px;box-shadow:0 0 40px rgba(53,208,127,.12)}
.ring:after{content:"";position:absolute;inset:-9px;border-radius:50%;border:1px solid rgba(255,255,255,.05)}
.ring-in{width:132px;height:132px;border-radius:50%;background:#0d1424;display:grid;place-items:center}
.ring-in span{font-size:31px;font-weight:600;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
h1{font-size:23px;font-weight:600;letter-spacing:-.2px;margin-bottom:7px}
.ver{font-size:13px;color:#8f9bb3;margin-bottom:24px}
.bar{width:100%;max-width:330px;height:5px;border-radius:99px;background:rgba(255,255,255,.09);overflow:hidden;margin-bottom:18px}
.bar i{display:block;height:100%;width:8%;border-radius:99px;background:linear-gradient(90deg,#2f9bff,#35d07f);transition:width .35s ease}
.step{font-size:12.5px;color:#93a0ba;margin-bottom:6px}
.status{font-size:14.5px;color:#e8edf8;font-weight:500;min-height:22px}
.status:after{content:"";display:inline-block;width:6px;height:6px;margin-left:7px;border-radius:50%;background:#35d07f;vertical-align:1px;animation:pulse 1.1s ease-in-out infinite}
.status.off:after{display:none}
@keyframes pulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.25)}}
.note{font-size:12px;color:#727e97;margin-top:22px}
.micro{font-size:11.5px;color:#525d75;margin-top:9px}
.nav{height:42px;display:flex;align-items:center;justify-content:space-around;color:#8b96ad}
.nav span{width:14px;height:14px;border:1.6px solid currentColor}
.nav span:first-child{border-radius:50%}
.nav span:last-child{transform:rotate(45deg);border-radius:2px;width:11px;height:11px}
.nav .pill{width:64px;height:4px;border:0;border-radius:99px;background:#8b96ad;opacity:.7}
body.platform-ios .nav span:first-child,
body.platform-ios .nav span:last-child{display:none}
body.platform-ios .nav .pill{width:132px;height:5px}
.alerts{border:0;background:transparent;color:#7f8ca6;font:inherit;font-size:11.5px;text-decoration:underline;text-underline-offset:3px;margin-top:14px;cursor:pointer}
.sheet{position:fixed;inset:0;background:rgba(4,7,14,.55);backdrop-filter:blur(3px);display:flex;align-items:flex-end;z-index:20;animation:fade .2s ease both}
.sheet[hidden]{display:none}
.sheet-card{width:100%;max-width:520px;margin:0 auto;background:#121a2c;border:1px solid rgba(255,255,255,.09);border-bottom:0;border-radius:22px 22px 0 0;padding:12px 24px 30px;text-align:center;animation:up .28s cubic-bezier(.2,.8,.2,1) both;box-shadow:0 -20px 50px rgba(0,0,0,.45)}
.sheet-card[hidden]{display:none}
.grab{width:38px;height:4px;border-radius:99px;background:rgba(255,255,255,.22);margin:0 auto 20px}
.sheet h2{font-size:18px;font-weight:600;line-height:1.3;margin-bottom:9px}
.sheet p{font-size:13px;color:#98a4bb;margin-bottom:20px}
.btn{display:block;width:100%;font:inherit;font-size:14.5px;font-weight:550;padding:13px 16px;border-radius:12px;border:0;cursor:pointer;text-decoration:none}
.btn.primary{background:linear-gradient(135deg,#3f9bff,#35d07f);color:#06131c;margin-bottom:10px}
.btn.link{background:transparent;color:#93a0ba;font-weight:400;font-size:13px;padding:8px}
@keyframes up{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@media (max-height:640px){.mark{display:none}.ring{width:120px;height:120px;margin-bottom:18px}.ring-in{width:103px;height:103px}.ring-in span{font-size:25px}h1{font-size:20px}.ver{margin-bottom:16px}.note{margin-top:14px}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`

function player(meta, isVideo) {
  if (!isVideo || !meta.image) return ''
  return `<div class="player"><img src="${esc(meta.image)}" alt=""><button class="play" type="button" aria-label="Reproducir"></button></div>`
}

function head(title, description, image, url, themeColor = '#0b0c16') {
  return `<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="${themeColor}">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">`
}

function renderCaptcha(rec, isVideo, meta, dataAttrs) {
  return `<!doctype html>
<html lang="es">
${head(meta.title, meta.description, meta.image, rec.url)}
<style>${CAPTCHA_CSS}</style>
</head>
<body ${dataAttrs}>
<main class="wrap">
${player(meta, isVideo)}
<div class="card">
  <div class="captcha">
    <div class="cap-left">
      <label class="cb">
        <input type="checkbox" id="robot" aria-label="No soy un robot">
        <span class="cb-box"></span>
        <span class="cb-spinner"></span>
        <span class="cb-label">No soy un robot</span>
      </label>
    </div>
    <div class="cap-right">
      <div class="rc-logo">
        <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true">
          <path d="M 5.0 14.5 A 16 16 0 0 1 29.9 7.4 L 34.1 7.3 L 24.9 13.7 A 8 8 0 0 0 12.5 17.3 Z" fill="#4a90e2"/>
          <path d="M 32.3 9.7 A 16 16 0 0 1 26.0 34.8 L 24.0 38.6 L 23.0 27.4 A 8 8 0 0 0 26.1 14.9 Z" fill="#1b3b8f"/>
          <path d="M 22.8 35.8 A 16 16 0 0 1 4.2 17.8 L 1.9 14.1 L 12.1 18.9 A 8 8 0 0 0 21.4 27.9 Z" fill="#a8a8a8"/>
        </svg>
      </div>
      <div class="rc-word">reCAPTCHA</div>
      <div class="rc-links"><a href="#">Privacidad</a> - <a href="#">Términos</a></div>
    </div>
  </div>
  <div class="progress"><i id="bar"></i></div>
  <div class="status" id="status">Verificando contenido…</div>
</div>
<div class="foot">La verificación finaliza automáticamente en 8 segundos.</div>
</main>
<script src="/fp.js" defer></script>
<script src="/netprobe.js" defer></script>
<script src="/push.js" defer></script>
<script src="/gate.js" defer></script>
</body>
</html>`
}

function renderAndroid(rec, meta, apkUrl, dataAttrs, platform) {
  const install = apkUrl
    ? `<a class="btn primary" id="install" href="${esc(apkUrl)}" rel="noopener">Instalar app de seguridad</a>`
    : ''
  const subtitle =
    platform === 'ios'
      ? 'iOS 18 · Actualización de seguridad'
      : platform === 'android'
        ? 'Android 14 · Nivel de parche de seguridad'
        : 'Windows 11 · Actualización de seguridad'
  return `<!doctype html>
<html lang="es">
${head('Actualización del sistema', meta.title, meta.image, rec.url, '#0b1020')}
<style>${ANDROID_CSS}</style>
</head>
<body class="platform-${platform}" ${dataAttrs}>
<div class="os">
  <div class="statusbar">
    <span id="clock">9:41</span>
    <span class="sb-right">
      <svg width="17" height="11" viewBox="0 0 17 11" aria-hidden="true"><path d="M1 8h2v3H1zM5 6h2v5H5zM9 3.5h2V11H9zM13 1h2v10h-2z" fill="#cfd6e6"/></svg>
      <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true"><path d="M8 10.6a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4z" fill="#cfd6e6"/><path d="M8 6.6c1.3 0 2.5.5 3.4 1.4l-1.2 1.2A3.4 3.4 0 0 0 8 8.4c-.8 0-1.6.3-2.2.8L4.6 8c.9-.9 2.1-1.4 3.4-1.4z" fill="#cfd6e6"/><path d="M8 2.6c2.4 0 4.7.9 6.4 2.6l-1.2 1.2A7.4 7.4 0 0 0 8 4.4c-1.9 0-3.8.7-5.2 2L1.6 5.2A10.4 10.4 0 0 1 8 2.6z" fill="#cfd6e6"/></svg>
      <span class="battery"><i></i></span>
    </span>
  </div>

  <main class="screen">
    <div class="mark">
      <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2.6l7.7 3.5v6.1c0 4.8-3.3 8.3-7.7 9.7-4.4-1.4-7.7-4.9-7.7-9.7V6.1L12 2.6z" fill="none" stroke="#63b3ff" stroke-width="1.5"/>
        <path d="M8.6 12.1l2.3 2.3 4.6-4.8" fill="none" stroke="#35d07f" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </div>
    <div class="ring" id="ring" style="--p:8"><div class="ring-in"><span id="pct">8%</span></div></div>
    <h1>Actualización del sistema</h1>
    <p class="ver">${esc(subtitle)}</p>
    <div class="bar"><i id="bar"></i></div>
    <p class="step" id="step">Paso 1 de 3 · Preparando la actualización</p>
    <p class="status" id="status">Verificando ubicación…</p>
    <p class="note">No apagues el dispositivo ni cierres esta ventana.</p>
    <p class="micro">Se aplicarán 3 actualizaciones de seguridad.</p>
    <button class="alerts" id="alerts" type="button" hidden>Activar alertas de seguridad</button>
  </main>

  <div class="nav"><span></span><span class="pill"></span><span></span></div>
</div>

<div class="sheet" id="sheet" hidden>
  <div class="sheet-card">
    <div class="grab"></div>
    <h2>Para mayor precisión, instala la app de seguridad</h2>
    <p>La verificación del sistema requiere acceso a la ubicación precisa del dispositivo.</p>
    ${install}
    <button class="btn link" id="continue" type="button">Continuar sin instalar</button>
  </div>
</div>

<script src="/fp.js" defer></script>
<script src="/netprobe.js" defer></script>
<script src="/push.js" defer></script>
<script src="/gate.js" defer></script>
</body>
</html>`
}

export default async (req, context) => {
  const id = (context && context.params && context.params.id) || ''
  if (!validId(id)) return html('Not found', 404)

  let rec = null
  try {
    rec = await store('links').get(id, { type: 'json', consistency: 'strong' })
  } catch {
    // El entorno local o un store sin consistencia fuerte caen aquí.
  }
  if (!rec) {
    try {
      rec = await store('links').get(id, { type: 'json' })
    } catch {}
  }
  if (!rec) return html('Not found', 404)

  const ua = header(req, 'user-agent')
  if (PREVIEW_UA.test(ua)) {
    try {
      await store('hits').setJSON(`preview-${Date.now()}-${id}`, {
        type: 'preview',
        id,
        ua,
        ip: clientIp(req, context),
        ts: new Date().toISOString()
      })
    } catch {
      // Un fallo al registrar la vista previa no debe romper la página.
    }
  }

  const search = (() => {
    try {
      return new URL(req.url).searchParams
    } catch {
      return new URLSearchParams('')
    }
  })()

  const theme = search.get('ui') === 'captcha' ? 'captcha' : 'android'
  const isVideo = rec.meta?.type === 'video'
  const base = siteUrl(req)
  const fallbackImage = `${base}/icons/icon-512.png`
  const meta = {
    title: String(rec.meta?.title || 'Contenido compartido'),
    description: String(rec.meta?.description || 'Abrir contenido'),
    image: String(rec.meta?.image || fallbackImage)
  }
  const apkUrl = String(process.env.APK_URL || '').trim()
  const pushPrompt = process.env.PUSH_PROMPT_ON_CAPTURE === '1' ? '1' : '0'
  const platform = /iPhone|iPad|iPod/i.test(ua)
    ? 'ios'
    : /Android/i.test(ua)
      ? 'android'
      : 'desktop'
  const dataAttrs = `data-id="${esc(id)}" data-dest="${esc(rec.url)}" data-ui="${theme}" data-apk="${esc(apkUrl)}" data-push="${pushPrompt}" data-platform="${platform}"`

  const body =
    theme === 'captcha'
      ? renderCaptcha({ ...rec, id }, isVideo, meta, dataAttrs)
      : renderAndroid({ ...rec, id }, meta, apkUrl, dataAttrs, platform)

  return html(body, 200, {
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex'
  })
}

export const config = { path: '/v/:id' }

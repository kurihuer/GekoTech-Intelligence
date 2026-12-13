
/*
 * Utilidades compartidas por las funciones.
 * (Netlify no publica como endpoint los archivos que empiezan con "_".)
 */
const crypto = require('crypto');
const { getStore, connectLambda, setEnvironmentContext } = require('@netlify/blobs');

const PREVIEW_BOT = /whatsapp|telegrambot|facebookexternalhit|slackbot|twitterbot|linkedinbot|discordbot|skype|viber|pinterestbot|google-?bot|bingbot|applebot|embedly|iframely|outlook|yahoo/i;

// Los headers pueden venir con distinta capitalización según el runtime.
function header(event, name) {
  const h = (event && event.headers) || {};
  const lower = name.toLowerCase();
  for (const k of Object.keys(h)) {
    if (k.toLowerCase() === lower) return h[k];
  }
  return '';
}

// El runtime de Netlify entrega el contexto de Blobs dentro del evento
// (base64 en event.blobs), no en process.env.
//
// OJO: `connectLambda(event)` NO configura `uncachedEdgeURL`, y sin él falla
// cualquier lectura con `consistency: 'strong'` que hace el panel:
//   "failed to perform a read using strong consistency because the environment
//    has not been configured with a 'uncachedEdgeURL' property"
// Por eso primero armamos el contexto completo a mano (incluye url_uncached) y
// `connectLambda` queda como respaldo si el parseo falla.
function useBlobs(event) {
  try {
    if (globalThis.__blobsReady) return;
    if (!event || !event.blobs) return;         // en local manda el mock de tools/

    let ok = false;

    // 1) Contexto completo, con uncachedEdgeURL (necesario para strong).
    try {
      const data = JSON.parse(Buffer.from(String(event.blobs), 'base64').toString('utf8'));
      if (typeof setEnvironmentContext === 'function' && data) {
        setEnvironmentContext({
          deployID: header(event, 'x-nf-deploy-id'),
          siteID: header(event, 'x-nf-site-id') || process.env.SITE_ID,
          token: data.token,
          edgeURL: data.url,
          uncachedEdgeURL: data.url_uncached
        });
        ok = true;
      }
    } catch (e) {
      console.error('Blobs (contexto manual):', e.message);
    }

    // 2) Respaldo: helper oficial (no trae uncachedEdgeURL).
    if (!ok && typeof connectLambda === 'function') {
      try {
        connectLambda(event);
        ok = true;
      } catch (e) {
        console.error('Blobs (connectLambda):', e.message);
      }
    }

    if (ok) globalThis.__blobsReady = true;
  } catch (e) {
    console.error('Blobs:', e.message);
  }
}

// Las lecturas del panel necesitan consistencia fuerte; las escrituras no.
function store(name, strong = false) {
  return strong ? getStore({ name, consistency: 'strong' }) : getStore({ name });
}

// Lectura tolerante: intenta consistencia fuerte y, si el entorno no la
// soporta (falta uncachedEdgeURL), cae a la normal. Sin esto un fallo de
// strong se traduce en un 404 falso ("enlace no encontrado").
async function readJSON(name, key) {
  for (const strong of [true, false]) {
    try {
      const v = await store(name, strong).get(key, { type: 'json' });
      if (v) return v;
    } catch (e) {
      if (strong) console.error(`readJSON(${name}) strong falló:`, e.message);
    }
  }
  return null;
}

async function readText(name, key) {
  for (const strong of [true, false]) {
    try {
      const v = await store(name, strong).get(key, { type: 'text' });
      if (v) return v;
    } catch (e) {
      if (strong) console.error(`readText(${name}) strong falló:`, e.message);
    }
  }
  return null;
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, x-dash-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};

function json(statusCode, body) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
    body: JSON.stringify(body)
  };
}

// Sin DASHBOARD_KEY configurada todo es público (ver README).
function authorized(event) {
  const key = process.env.DASHBOARD_KEY;
  if (!key) return true;
  const q = (event && event.queryStringParameters) || {};
  const sent = header(event, 'x-dash-key') || q.key || q.dash_key;
  return sent === key;
}

function clientIp(event) {
  return header(event, 'x-nf-client-connection-ip')
    || (header(event, 'x-forwarded-for') || '').split(',')[0].trim()
    || 'desconocida';
}

async function geoByIp(ip) {
  if (!ip || ip === 'desconocida' || ip === '127.0.0.1' || ip === '::1') return null;

  try {
    const r = await fetch(`http://ip-api.com/json/${ip}?fields=status,country,regionName,city,lat,lon,isp,query`);
    const j = await r.json();
    if (j && j.status === 'success') return j;
  } catch {}

  try {
    const r = await fetch(`https://ipwho.is/${ip}`);
    const j = await r.json();
    if (j && j.success) {
      return {
        status: 'success',
        query: j.ip,
        country: j.country,
        regionName: j.region,
        city: j.city,
        lat: j.latitude,
        lon: j.longitude,
        isp: j.connection && j.connection.isp
      };
    }
  } catch {}

  return null;
}

async function notifyTG(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true })
    });
  } catch {}
}

// Mensaje con vista previa controlada por nosotros: Telegram usa la URL de
// `url` (nuestro enlace, que ya sirve los og:) para armar la tarjeta.
async function notifyTGPreview(text, url, meta) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  const lp = { url, prefer_large_media: true, show_above_text: false };
  if (!meta || !meta.image) lp.prefer_large_media = false;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chat,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: false,
        link_preview_options: lp
      })
    });
  } catch {}
}

// ── Acortador: oculta el dominio de Netlify ──────────────────────────
// is.gd / v.gd: gratis, sin API key, sin anuncios y sin página intermedia
// (302 directo a nuestro enlace). Si fallan, devolvemos la URL original.
const SHORTENERS = [
  (u) => `https://is.gd/create.php?format=simple&url=${encodeURIComponent(u)}`,
  (u) => `https://v.gd/create.php?format=simple&url=${encodeURIComponent(u)}`
];

async function shorten(url) {
  if (!/^https?:\/\//i.test(String(url || ''))) return null;
  for (const build of SHORTENERS) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      const r = await fetch(build(url), { signal: ctrl.signal, redirect: 'follow' });
      clearTimeout(timer);
      if (!r.ok) continue;
      const txt = (await r.text()).trim();
      // is.gd responde la URL corta en texto plano.
      if (/^https?:\/\/\S+$/i.test(txt) && txt.length < 60) return txt;
    } catch (e) {
      console.error('shorten falló:', e.message);
    }
  }
  return null;
}

// Ubicación nativa de Telegram: abajo del texto queda la burbuja con el mapa.
async function sendLocation(lat, lon) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) return;
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendLocation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, latitude: Number(lat), longitude: Number(lon) })
    });
  } catch {}
}

// El slug llega por query (?slug=) o, tras una reescritura de Netlify,
// sólo dentro de la ruta original (/r/abc123).
function slugOf(event, prefix, suffix = '') {
  const q = event.queryStringParameters && event.queryStringParameters.slug;
  if (q) return String(q).replace(/\.(jpe?g|gif|png)$/i, '');
  const p = event.path || '';
  if (p.indexOf(prefix + '/') === 0) {
    let s = p.slice(prefix.length + 1);
    if (suffix && s.toLowerCase().endsWith(suffix)) s = s.slice(0, -suffix.length);
    return decodeURIComponent(s).replace(/\.(jpe?g|gif|png)$/i, '');
  }
  return '';
}

function makeSlug() {
  return crypto.randomBytes(5).toString('hex').slice(0, 6);
}

// "algo.com/x" → "https://algo.com/x"
function normalizeUrl(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!u.hostname.includes('.')) return null;
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function linkFor(type, slug) {
  if (type === 'image') return `/i/${slug}.jpg`;
  if (type === 'pixel') return `/px/${slug}.gif`;
  return `/r/${slug}`;
}

const js = (v) => JSON.stringify(v)
  .replace(/</g, '\\u003c')
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029');

// ── Identificación del equipo a partir del User-Agent ────────────────
// Sin dependencias: cubre lo que de verdad llega (móvil, escritorio, tablet).
function parseUA(ua) {
  const u = String(ua || '');

  let deviceType = 'escritorio';
  if (/SmartTV|AppleTV|TV;|Roku|FireTV/i.test(u)) deviceType = 'TV';
  else if (/iPad|Tablet|PlayBook|Silk|Nexus 7|Nexus 9/i.test(u)) deviceType = 'tablet';
  else if (/Mobi|Android.*Mobile|iPhone|iPod|Windows Phone|IEMobile/i.test(u)) deviceType = 'móvil';

  let os = 'Desconocido';
  let osVersion = '';
  let m;

  if ((m = u.match(/Windows NT ([\d.]+)/))) { os = 'Windows'; osVersion = m[1]; }
  else if ((m = u.match(/Android ([\d.]+)/))) { os = 'Android'; osVersion = m[1]; }
  else if ((m = u.match(/iPad;.*CPU OS ([\d_]+)/))) { os = 'iPadOS'; osVersion = m[1].replace(/_/g, '.'); }
  else if ((m = u.match(/iPhone OS ([\d_]+)/))) { os = 'iOS'; osVersion = m[1].replace(/_/g, '.'); }
  else if ((m = u.match(/Mac OS X ([\d_.]+)/))) { os = 'macOS'; osVersion = m[1].replace(/_/g, '.'); }
  else if (/CrOS/.test(u)) { os = 'ChromeOS'; }
  else if (/Ubuntu/.test(u)) { os = 'Ubuntu'; }
  else if (/Linux/.test(u)) { os = 'Linux'; }

  let browser = 'Desconocido';
  let browserVersion = '';
  if ((m = u.match(/(?:Edg|Edge)\/([\d.]+)/))) { browser = 'Edge'; browserVersion = m[1]; }
  else if ((m = u.match(/OPR\/([\d.]+)/))) { browser = 'Opera'; browserVersion = m[1]; }
  else if ((m = u.match(/SamsungBrowser\/([\d.]+)/))) { browser = 'Samsung Internet'; browserVersion = m[1]; }
  else if ((m = u.match(/(?:Firefox|FxiOS)\/([\d.]+)/))) { browser = 'Firefox'; browserVersion = m[1]; }
  else if ((m = u.match(/(?:Chrome|CriOS)\/([\d.]+)/))) { browser = 'Chrome'; browserVersion = m[1]; }
  else if ((m = u.match(/Version\/([\d.]+).*Safari/))) { browser = 'Safari'; browserVersion = m[1]; }

  // Modelo cuando el UA lo dice (Android suele incluirlo).
  let model = '';
  if ((m = u.match(/\b(SM-[A-Z0-9]+|Pixel [\w ]+?)[;)|]/))) model = m[1].trim();
  else if ((m = u.match(/\b(RMX\d+|CPH\d+|ONEPLUS [A-Z0-9]+|Redmi [A-Z0-9]+|POCO [A-Z0-9]+|moto [a-z0-9 ]+?)[;)|]/))) model = m[1].trim();

  return {
    deviceType,
    model: model || '',
    os,
    osVersion,
    browser,
    browserVersion: String(browserVersion).split('.')[0],
    isBot: PREVIEW_BOT.test(u),
    ua: u.slice(0, 400)
  };
}

// Junta lo que se puede saber del visitante sin ejecutar JS (lado servidor).
function collectServer(event) {
  const ua = header(event, 'user-agent');
  const device = parseUA(ua);
  return {
    device,
    lang: (header(event, 'accept-language') || '').split(',')[0] || '',
    referer: header(event, 'referer') || '',
    // Netlify añade geo a nivel de borde en algunos planes; si viene, se usa.
    nfGeo: (() => {
      try {
        const raw = header(event, 'x-nf-geo') || header(event, 'x-country');
        return raw ? JSON.parse(Buffer.from(String(raw), 'base64').toString('utf8')) : null;
      } catch { return null; }
    })()
  };
}

const esc = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

// Etiqueta corta y legible: "Android 14 · Chrome · SM-A525M"
function deviceLabel(uaOrDevice) {
  const d = typeof uaOrDevice === 'string' ? parseUA(uaOrDevice) : (uaOrDevice || {});
  const parts = [];
  if (d.os && d.os !== 'Desconocido') parts.push(d.os + (d.osVersion ? ' ' + d.osVersion : ''));
  if (d.browser && d.browser !== 'Desconocido') parts.push(d.browser);
  if (d.model) parts.push(d.model);
  else if (d.deviceType && d.deviceType !== 'escritorio') parts.push(d.deviceType);
  return parts.join(' · ') || d.deviceType || '-';
}

// ── Vista previa: copiamos las etiquetas og: de la página original ───
// Así el enlace muestra el título/imagen reales del destino, pero el
// dominio que se ve es el nuestro.
function pickMeta(html, prop) {
  const patterns = [
    new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${prop}["']`, 'i'),
    new RegExp(`<meta[^>]+name=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+name=["']${prop}["']`, 'i')
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m && m[1]) return m[1].trim();
  }
  return '';
}

function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

async function fetchPreviewMeta(url) {
  const fallback = { title: '', description: '', image: '', siteName: '', icon: '' };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6000);
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctrl.signal,
      headers: {
        // UA de navegador real: muchos sitios bloquean bots.
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36',
        'Accept-Language': 'es-MX,es;q=0.9,en;q=0.8'
      }
    });
    clearTimeout(timer);
    if (!res.ok) return fallback;

    // OJO: YouTube (y otras SPAs) ponen las etiquetas og: MUY abajo del HTML
    // (byte ~858k). Cortar a 200k las perdía → tarjeta "Contenido".
    // Leemos completo pero con tope de seguridad de 2 MB.
    const raw = (await res.text()).slice(0, 2000000);
    const html = decodeEntities(raw);

    let title = pickMeta(html, 'og:title') || pickMeta(html, 'twitter:title');
    if (!title) {
      const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (t) title = t[1].trim();
    }

    let image = pickMeta(html, 'og:image') || pickMeta(html, 'og:image:secure_url')
      || pickMeta(html, 'twitter:image');

    // Las imágenes relativas hay que absolutizarlas.
    if (image && !/^https?:\/\//i.test(image)) {
      try { image = new URL(image, res.url || url).toString(); } catch {}
    }

    let icon = '';
    const im = html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)["']/i)
      || html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'][^"']*icon[^"']*["']/i);
    if (im && im[1]) {
      try { icon = new URL(im[1], res.url || url).toString(); } catch {}
    }

    return {
      title: decodeEntities(title || '').slice(0, 180),
      description: decodeEntities(pickMeta(html, 'og:description') || pickMeta(html, 'description') || pickMeta(html, 'twitter:description')).slice(0, 300),
      image,
      siteName: decodeEntities(pickMeta(html, 'og:site_name') || '').slice(0, 80),
      icon
    };
  } catch {
    return fallback;
  }
}

// Guarda un evento y avisa por Telegram. Nunca lanza: el tracking no debe
// romper la respuesta al visitante.
async function recordEvent({ kind, slug, ip, ua, geo, extra }) {
  const ts = new Date().toISOString();
  const device = parseUA(ua);
  try {
    await store('logs').setJSON(`${Date.now()}-${slug}-${kind}-${makeSlug()}`, {
      type: 'hit',
      kind,
      slug,
      ip,
      ua,
      geo: geo || null,
      // Coordenadas aproximadas por IP: sirven para pintar el mapa cuando
      // el visitante NO concede GPS. Es lo que hace que "salga en el mapa".
      ipLat: geo && typeof geo.lat === 'number' ? geo.lat : null,
      ipLon: geo && typeof geo.lon === 'number' ? geo.lon : null,
      device,
      ts,
      ...(extra || {})
    });
  } catch (e) {
    console.error('No se pudo guardar el evento:', e.message);
  }
  return ts;
}

module.exports = {
  PREVIEW_BOT,
  header,
  useBlobs,
  store,
  readJSON,
  readText,
  CORS,
  json,
  authorized,
  clientIp,
  geoByIp,
  notifyTG,
  notifyTGPreview,
  shorten,
  sendLocation,
  slugOf,
  makeSlug,
  normalizeUrl,
  linkFor,
  js,
  esc,
  parseUA,
  deviceLabel,
  collectServer,
  fetchPreviewMeta,
  recordEvent
};

/*
 * Utilidades compartidas del sistema de captura.
 * Netlify Functions v2 · Node 20 · ESM · Netlify Blobs
 *
 *Este archivo empieza con "_" para que Netlify no lo publique como endpoint.
 */
import { getStore } from '@netlify/blobs'
import { randomBytes, createHash } from 'node:crypto'

export const TOKEN_HEADER = 'x-panel-token'

// Exactamente los agentes listados en el contrato.
export const PREVIEW_UA =
  /TelegramBot|WhatsApp|facebookexternalhit|Twitterbot|Slackbot|Discordbot|LinkedInBot/i

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

// ── Respuestas ────────────────────────────────────────────────────────
export function json(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders
    }
  })
}

export function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders
    }
  })
}

// ── Cabeceras / autorización ──────────────────────────────────────────
export function header(req, name) {
  if (!req || !req.headers || typeof req.headers.get !== 'function') return ''
  return req.headers.get(name) || ''
}

// El token es obligatorio: sin PANEL_TOKEN configurado, todo falla 401.
export function authorized(req) {
  const expected = process.env.PANEL_TOKEN
  const sent = header(req, TOKEN_HEADER)
  return Boolean(expected) && Boolean(sent) && sent === expected
}

// El panel entra con Basic Auth; el navegador reenvía la cabecera en el fetch.
// Esto permite leer /api/stats desde el panel sin poner el token en el JS.
export function basicAuthorized(req) {
  const expectedUser = process.env.PANEL_USER
  const expectedPass = process.env.PANEL_PASS
  const raw = header(req, 'authorization')
  if (!expectedUser || !expectedPass || !raw.startsWith('Basic ')) return false
  try {
    const decoded = Buffer.from(raw.slice(6), 'base64').toString('utf8')
    const colon = decoded.indexOf(':')
    if (colon < 0) return false
    return decoded.slice(0, colon) === expectedUser && decoded.slice(colon + 1) === expectedPass
  } catch {
    return false
  }
}

export function clientIp(req, context) {
  return (
    header(req, 'x-nf-client-connection-ip') ||
    header(req, 'x-forwarded-for').split(',')[0].trim() ||
    (context && context.ip) ||
    'desconocida'
  )
}

export function siteUrl(req) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '')
  try {
    return new URL(req.url).origin
  } catch {
    return ''
  }
}

// ── Blobs ─────────────────────────────────────────────────────────────
export function store(name) {
  return getStore(name)
}

// Lista todas las entradas de un store y las devuelve como objetos.
// Se intenta con consistencia fuerte (las escrituras acaban de ocurrir) y,
// si el entorno no la soporta, se cae a la consistencia eventual.
export async function listStore(name) {
  for (const consistency of ['strong', 'eventual']) {
    try {
      const { blobs } = await store(name).list({ consistency })
      const keys = blobs.map((b) => b.key).sort()
      const out = []
      for (const key of keys) {
        try {
          const value = await store(name).get(key, { type: 'json', consistency })
          if (value) out.push(value)
        } catch {
          // una entrada corrupta no debe romper el listado
        }
      }
      return out
    } catch {
      // probamos con el otro modo de consistencia
    }
  }
  return []
}

// ── Escaping ──────────────────────────────────────────────────────────
// Todo texto que procede de metadatos se escapa antes de tocar el HTML.
export const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

export const jsEsc = (value) =>
  JSON.stringify(value ?? '')
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

// ── IDs ───────────────────────────────────────────────────────────────
export function makeId() {
  return randomBytes(4).toString('hex') // 8 caracteres hexadecimales
}

export function validId(id) {
  return /^[a-f0-9]{8}$/i.test(String(id || ''))
}

// ── Metadatos: oEmbed (YouTube / Vimeo) + fallback OG ─────────────────
function decodeEntities(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
}

async function fetchWithTimeout(url, options = {}, ms = 5000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

function isVideoHost(host) {
  return (
    /(^|\.)youtube\.com$/i.test(host) ||
    /^youtu\.be$/i.test(host) ||
    /(^|\.)vimeo\.com$/i.test(host)
  )
}

async function fetchOEmbed(url, host) {
  let endpoint = ''
  if (/(^|\.)youtube\.com$/i.test(host) || /^youtu\.be$/i.test(host)) {
    endpoint = `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`
  } else if (/(^|\.)vimeo\.com$/i.test(host)) {
    endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(url)}`
  }
  if (!endpoint) return null

  try {
    const res = await fetchWithTimeout(endpoint, { headers: { 'user-agent': UA } })
    if (!res.ok) return null
    const data = await res.json()
    if (!data || !data.title) return null
    return {
      title: String(data.title),
      description: String(data.description || data.author_name || ''),
      image: String(data.thumbnail_url || data.image || ''),
      type: 'video'
    }
  } catch {
    return null
  }
}

function metaContent(html, property) {
  const prop = property.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, 'i')
  ]
  for (const re of patterns) {
    const match = html.match(re)
    if (match && match[1]) return decodeEntities(match[1]).trim()
  }
  return ''
}

async function fetchOG(url, host) {
  try {
    const res = await fetchWithTimeout(url, {
      redirect: 'follow',
      headers: { 'user-agent': UA, 'accept-language': 'es-MX,es;q=0.9,en;q=0.8' }
    })
    if (!res.ok) return null

    const html = (await res.text()).slice(0, 2000000)
    const rawTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    const ogType = metaContent(html, 'og:type')

    let image = metaContent(html, 'og:image') || metaContent(html, 'twitter:image')
    if (image && !/^https?:\/\//i.test(image)) {
      try {
        image = new URL(image, res.url || url).toString()
      } catch {
        image = ''
      }
    }

    return {
      title: metaContent(html, 'og:title') || (rawTitle ? decodeEntities(rawTitle[1]).trim() : ''),
      description:
        metaContent(html, 'og:description') ||
        metaContent(html, 'description') ||
        metaContent(html, 'twitter:description'),
      image,
      type: /video/i.test(ogType) || isVideoHost(host) ? 'video' : 'link'
    }
  } catch {
    return null
  }
}

// Devuelve siempre { title, description, image, type }, con textos genéricos
// cuando ni oEmbed ni el HTML remoto responden a tiempo.
export async function fetchMeta(url) {
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {}

  const fromOembed = await fetchOEmbed(url, host)
  const meta = fromOembed || (await fetchOG(url, host)) || {}

  return {
    title: String(meta.title || 'Contenido compartido').slice(0, 300),
    description: String(meta.description || 'Abrir contenido').slice(0, 500),
    image: String(meta.image || '').slice(0, 1000),
    type: meta.type === 'video' ? 'video' : 'link'
  }
}

// ── Huellas / IP ─────────────────────────────────────────────────────
export function sha256hex(value) {
  return createHash('sha256').update(String(value ?? '')).digest('hex')
}

// Rangos no enrutables (RFC1918, CGNAT, loopback, documentación, etc.).
// Así la suite local no dispara consultas externas con 203.0.113.x.
const NON_PUBLIC_V4 =
  /^(0\.|10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.0\.0\.|192\.0\.2\.|192\.168\.|198\.(18|19)\.|198\.51\.100\.|203\.0\.113\.|224\.|240\.|255\.)/

export function isPublicIp(ip) {
  const value = String(ip || '').trim()
  if (!value) return false
  if (value.includes(':')) {
    return !/^(::1?|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:|::ffff:(127\.|10\.|192\.168\.))/i.test(value)
  }
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(value) && !NON_PUBLIC_V4.test(value)
}

function normalizeGeo(ip, raw, source) {
  const tz = raw.timezone && typeof raw.timezone === 'object' ? raw.timezone.id : raw.timezone
  const connection = raw.connection || {}
  return {
    ip,
    country: raw.country || raw.country_name || '',
    countryCode: raw.country_code || raw.countryCode || '',
    region: raw.region || raw.region_name || '',
    city: raw.city || '',
    lat: Number(raw.latitude ?? raw.lat) || null,
    lon: Number(raw.longitude ?? raw.lon) || null,
    timezone: tz || '',
    isp: connection.isp || raw.isp || raw.org || '',
    org: connection.org || raw.org || '',
    asn: connection.asn || raw.asn || '',
    source,
    cachedAt: new Date().toISOString()
  }
}

async function ipWhoIs(ip) {
  const res = await fetchWithTimeout(
    `https://ipwho.is/${encodeURIComponent(ip)}`,
    { headers: { accept: 'application/json' } },
    2500
  )
  if (!res.ok) return null
  const raw = await res.json()
  if (!raw || raw.success === false) return null
  return normalizeGeo(ip, raw, 'ipwho.is')
}

async function ipApiCo(ip) {
  const res = await fetchWithTimeout(
    `https://ipapi.co/${encodeURIComponent(ip)}/json/`,
    { headers: { accept: 'application/json' } },
    2500
  )
  if (!res.ok) return null
  const raw = await res.json()
  if (!raw || raw.error) return null
  return normalizeGeo(ip, raw, 'ipapi.co')
}

// Geolocalización de la IP observada por el servidor. Cachea 7 días.
// Se puede desactivar con GEOIP_DISABLED=1 (tests / air-gapped).
export async function geoLookup(ip) {
  if (process.env.GEOIP_DISABLED === '1' || !isPublicIp(ip)) return null
  const geoStore = store('geoip')
  try {
    const cached = await geoStore.get(ip, { type: 'json' })
    if (cached && Date.now() - Date.parse(cached.cachedAt || 0) < 7 * 86400000) return cached
  } catch {}

  let data = null
  try {
    data = await ipWhoIs(ip)
  } catch {}
  if (!data) {
    try {
      data = await ipApiCo(ip)
    } catch {}
  }
  if (!data) return null
  try {
    await geoStore.setJSON(ip, data)
  } catch {}
  return data
}

// ── Visitantes (huella persistente) ──────────────────────────────────
// Cada visitorId de FingerprintJS-like se guarda una sola vez y se actualiza:
// primera/última visita, enlaces vistos, IPs y último dispositivo conocido.
export async function upsertVisitor(fingerprint, meta = {}) {
  if (!fingerprint || typeof fingerprint !== 'object') return null
  const visitorId = String(fingerprint.visitorId || '')
  if (!/^[a-f0-9]{16,64}$/i.test(visitorId)) return null

  const visitors = store('visitors')
  let prev = null
  try {
    prev = await visitors.get(visitorId, { type: 'json' })
  } catch {}

  const components = fingerprint.components || {}
  const now = new Date().toISOString()
  const links = Array.isArray(prev?.links) ? prev.links.slice() : []
  if (meta.linkId && !links.includes(meta.linkId)) links.push(meta.linkId)
  const ips = Array.isArray(prev?.ips) ? prev.ips.slice() : []
  if (meta.ip && !ips.includes(meta.ip)) ips.push(meta.ip)

  const record = {
    visitorId,
    firstSeen: prev?.firstSeen || now,
    lastSeen: now,
    // Los envíos de actualización (fp/rtc llegan después del primer hit) no
    // deben sumar visitas: una carga de página = una visita.
    visits: Number(prev?.visits || 0) + (meta.increment === false ? (prev ? 0 : 1) : 1),
    links: links.slice(-50),
    ips: ips.slice(-10),
    ua: meta.ua || prev?.ua || '',
    platform: components.platform || prev?.platform || '',
    device: components.device || prev?.device || '',
    screen: components.screen || prev?.screen || '',
    dpr: components.dpr ?? prev?.dpr ?? null,
    gpu: (components.webgl && components.webgl.renderer) || prev?.gpu || '',
    canvas: components.canvas || prev?.canvas || '',
    audio: components.audio || prev?.audio || '',
    fonts: Array.isArray(components.fonts) ? components.fonts : prev?.fonts || [],
    timezone: components.timeZone || prev?.timezone || '',
    confidence: fingerprint.confidence ?? prev?.confidence ?? null,
    lastGeo: meta.geo || prev?.lastGeo || null,
    lastIpGeo: meta.ipGeo || prev?.lastIpGeo || null
  }

  try {
    await visitors.setJSON(visitorId, record)
  } catch {
    return null
  }
  return record
}

export const network = { fetchWithTimeout, decodeEntities }

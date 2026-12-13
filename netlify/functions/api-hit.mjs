/*
 * POST /api/hit — captura pasiva del cliente (sin token).
 *
 * Guarda: IP de Netlify, GeoIP de esa IP, huella del navegador (fingerprint),
 * IPs de WebRTC, banderas antifraude y eventos del embudo (permiso, rechazo…).
 * La huella se agrega al store "visitors" para reidentificar al visitante
 * entre distintos enlaces /v/:id.
 */
import { json, store, clientIp, header, geoLookup, upsertVisitor, isPublicIp } from './_capture.mjs'

const KINDS = new Set(['passive', 'event', 'install', 'push'])

export default async (req, context) => {
  if (req.method === 'OPTIONS') {
    return json({ ok: true }, 204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'POST, OPTIONS'
    })
  }
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  let body
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid json' }, 400)
  }

  const id = String(body?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  if (!id) return json({ error: 'missing id' }, 400)

  // Un hit legítimo pesa pocos KB; esto evita llenar Blobs con payloads basura.
  if (JSON.stringify(body).length > 64 * 1024) return json({ error: 'payload too large' }, 413)

  const ip = clientIp(req, context)
  const ua = header(req, 'user-agent')
  const fingerprint =
    body?.fp && typeof body.fp === 'object' && /^[a-f0-9]{16,64}$/i.test(String(body.fp.visitorId || ''))
      ? {
          visitorId: String(body.fp.visitorId).toLowerCase(),
          confidence: Number(body.fp.confidence) || null,
          components: body.fp.components && typeof body.fp.components === 'object' ? body.fp.components : {}
        }
      : null
  const eventVisitorId = /^[a-f0-9]{16,64}$/i.test(String(body?.visitorId || ''))
    ? String(body.visitorId).toLowerCase()
    : ''
  const visitorId = fingerprint ? fingerprint.visitorId : eventVisitorId

  const rtc = body?.rtc && typeof body.rtc === 'object' ? body.rtc : null
  const publicIPs = ((rtc && rtc.publicIPs) || []).filter((value) => isPublicIp(value)).slice(0, 4)
  const localIPs = ((rtc && rtc.localIPs) || []).slice(0, 8)

  // GeoIP de la IP real observada por el edge (con caché de 7 días).
  let ipGeo = null
  try {
    ipGeo = await geoLookup(ip)
  } catch {}

  const tz = String(body?.tz || '')
  const ipMismatch = publicIPs.length > 0 && !publicIPs.includes(ip)
  const tzMismatch = Boolean(ipGeo?.timezone && tz && ipGeo.timezone !== tz)
  const flags = {
    ipMismatch,
    tzMismatch,
    vpnSuspected: ipMismatch || tzMismatch,
    webrtcLeak: localIPs.length > 0,
    hasFingerprint: Boolean(fingerprint)
  }

  const kind = KINDS.has(String(body?.type || '')) ? String(body.type) : 'passive'
  const now = new Date()
  const record = {
    type: 'hit',
    kind,
    id,
    ip,
    ipGeo,
    geo: (context && context.geo) || null,
    ua,
    visitorId,
    fingerprint,
    rtc: rtc ? { publicIPs, localIPs, mdns: Boolean(rtc.mdns), relay: Boolean(rtc.relay) } : null,
    flags,
    event: kind === 'event' ? String(body?.event || '').slice(0, 40) : '',
    data: body,
    ts: now.toISOString()
  }

  const key = `${now.getTime()}-${id}-${Math.random().toString(16).slice(2, 6)}`
  try {
    await store('hits').setJSON(key, record)
  } catch (error) {
    return json({ error: 'storage error', detail: String(error.message || error) }, 500)
  }

  // La huella se actualiza fuera del camino crítico: si falla, el hit ya está.
  if (fingerprint) {
    try {
      await upsertVisitor(fingerprint, {
        linkId: id,
        ip,
        ua,
        increment: !body?.update,
        geo: (context && context.geo) || null,
        ipGeo
      })
    } catch {}
  }

  return json({ ok: true, visitorId: fingerprint ? fingerprint.visitorId : '', ip, flags })
}

export const config = { path: '/api/hit' }

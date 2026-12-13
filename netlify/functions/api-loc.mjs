/*
 * POST /api/loc — lecturas GPS. Clave en Blobs: ${id}/${timestamp}.
 * Acepta el contrato del navegador y el del APK (source/deviceId/provider).
 */
import { json, store } from './_capture.mjs'

const clean = (value, max = 64) =>
  String(value || '').replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, max)

export default async (req) => {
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
  const lat = Number(body?.lat)
  const lon = Number(body?.lon)
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return json({ error: 'invalid coordinates' }, 400)
  }

  const timestamp = Date.now()
  const record = {
    type: 'loc',
    id,
    lat,
    lon,
    acc: Number.isFinite(Number(body.acc)) ? Number(body.acc) : null,
    final: Boolean(body.final),
    source: clean(body.source, 16),
    deviceId: clean(body.deviceId, 64),
    provider: clean(body.provider, 24),
    ts: new Date(timestamp).toISOString()
  }

  try {
    await store('loc').setJSON(`${id}/${timestamp}`, record)
  } catch (error) {
    return json({ error: 'storage error', detail: String(error.message || error) }, 500)
  }

  return json({ ok: true })
}

export const config = { path: '/api/loc' }

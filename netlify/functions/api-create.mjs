/*
 * POST /api/create
 * Crea un enlace /v/:id con sus metadatos (oEmbed / OG) en el store "links".
 */
import { json, authorized, store, makeId, fetchMeta, siteUrl } from './_capture.mjs'

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return json({ ok: true }, 204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type, x-panel-token',
      'access-control-allow-methods': 'POST, OPTIONS'
    })
  }

  // El token se exige antes que cualquier otra validación.
  if (!authorized(req)) return json({ error: 'unauthorized' }, 401)
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  let payload
  try {
    payload = await req.json()
  } catch {
    return json({ error: 'invalid json' }, 400)
  }

  const url = typeof payload?.url === 'string' ? payload.url.trim() : ''
  if (!/^https?:\/\/\S+/i.test(url)) return json({ error: 'invalid url' }, 400)
  try {
    // Validación extra: además del prefijo, debe ser una URL parseable.
    new URL(url)
  } catch {
    return json({ error: 'invalid url' }, 400)
  }

  const meta = await fetchMeta(url)
  const id = makeId()
  const record = { url, meta, createdAt: new Date().toISOString() }

  try {
    await store('links').setJSON(id, record)
  } catch (error) {
    return json({ error: 'storage error', detail: String(error.message || error) }, 500)
  }

  const base = siteUrl(req).replace(/\/+$/, '')
  return json({ id, short: `${base}/v/${id}` })
}

export const config = { path: '/api/create' }

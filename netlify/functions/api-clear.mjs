/*
 * POST /api/clear — borra todos los registros capturados (hits, GPS, logs,
 * visitantes y caché GeoIP). Requiere el token del panel o Basic Auth.
 * No borra los enlaces (/v/:id), las suscripciones push ni los dispositivos APK.
 */
import { json, authorized, basicAuthorized } from './_capture.mjs'
import { getStore } from '@netlify/blobs'

const STORES = ['hits', 'loc', 'logs', 'visitors', 'geoip']

export default async (req) => {
  if (!authorized(req) && !basicAuthorized(req)) return json({ error: 'unauthorized' }, 401)
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  const cleared = {}
  for (const name of STORES) {
    try {
      const store = getStore(name)
      const { blobs } = await store.list({ consistency: 'strong' })
      await Promise.all(blobs.map((blob) => store.delete(blob.key)))
      cleared[name] = blobs.length
    } catch (error) {
      cleared[name] = 'error: ' + String(error.message || error)
    }
  }

  return json({ ok: true, cleared })
}

export const config = { path: '/api/clear' }

/*
 * POST /api/push/send — envía una notificación a las suscripciones guardadas.
 * Requiere el token del panel o la sesión Basic Auth.
 *
 * Body: { title, body, url?, tag?, id? }
 *   id  → sólo a suscriptores ligados a ese enlace /v/:id
 */
import { json, authorized, basicAuthorized, listStore, store } from './_capture.mjs'
import { configurePush, pushReady, sendNotification, PUSH_STORE } from './_push.mjs'

const MAX_TITLE = 120
const MAX_BODY = 320

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return json({ ok: true }, 204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type, x-panel-token',
      'access-control-allow-methods': 'POST, OPTIONS'
    })
  }
  if (!authorized(req) && !basicAuthorized(req)) return json({ error: 'unauthorized' }, 401)
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)
  if (!pushReady()) return json({ error: 'push not configured', detail: 'Faltan VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY' }, 503)

  let payload
  try {
    payload = await req.json()
  } catch {
    return json({ error: 'invalid json' }, 400)
  }

  const title = String(payload?.title || '').trim().slice(0, MAX_TITLE)
  const message = String(payload?.body || '').trim().slice(0, MAX_BODY)
  if (!title) return json({ error: 'missing title' }, 400)

  let url = String(payload?.url || '/').trim().slice(0, 1000)
  if (!/^(https?:\/\/|\/)/i.test(url)) url = '/'

  const filterId = String(payload?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  const notification = JSON.stringify({
    title,
    body: message || 'Actualización disponible',
    url,
    tag: String(payload?.tag || 'geolink').slice(0, 40),
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-72.png'
  })

  if (!configurePush()) return json({ error: 'vapid error' }, 500)

  const rows = await listStore(PUSH_STORE)
  const targets = filterId ? rows.filter((row) => row.linkId === filterId) : rows

  let sent = 0
  const failed = []
  const removed = []
  const pushStore = store(PUSH_STORE)

  await Promise.all(
    targets.map(async (row) => {
      try {
        await sendNotification(row.subscription, notification, {
          TTL: 3600,
          urgency: 'normal'
        })
        sent++
      } catch (error) {
        const status = error && (error.statusCode || error.status)
        // 404/410: el navegador revocó el permiso o desinstaló la PWA.
        if (status === 404 || status === 410) {
          removed.push(row.key)
          try {
            await pushStore.delete(row.key)
          } catch {}
        }
        failed.push({ key: row.key, status: status || 0, error: String((error && error.body) || (error && error.message) || error).slice(0, 160) })
      }
    })
  )

  return json({
    ok: true,
    total: targets.length,
    sent,
    failed: failed.length,
    removed: removed.length,
    details: failed.slice(0, 5)
  })
}

export const config = { path: '/api/push/send' }

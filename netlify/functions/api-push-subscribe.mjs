/*
 * POST /api/push/subscribe — guarda (o renueva) la suscripción push.
 * POST con { remove: true, endpoint } la borra.
 * Sin token: la suscripción la crea el navegador del visitante.
 */
import { json, store, header } from './_capture.mjs'
import { subscriptionKey, validSubscription, PUSH_STORE } from './_push.mjs'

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

  const endpoint = String(body?.subscription?.endpoint || body?.endpoint || '')

  if (body?.remove) {
    if (!endpoint) return json({ error: 'missing endpoint' }, 400)
    const key = subscriptionKey(endpoint)
    try {
      await store(PUSH_STORE).delete(key)
    } catch {}
    return json({ ok: true, removed: key })
  }

  const subscription = body?.subscription
  if (!validSubscription(subscription)) return json({ error: 'invalid subscription' }, 400)

  const key = subscriptionKey(subscription.endpoint)
  const pushStore = store(PUSH_STORE)
  let previous = null
  try {
    previous = await pushStore.get(key, { type: 'json' })
  } catch {}

  const now = new Date().toISOString()
  const record = {
    key,
    subscription: {
      endpoint: subscription.endpoint,
      expirationTime: subscription.expirationTime || null,
      keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth }
    },
    linkId: String(body?.id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
    label: String(body?.label || '').slice(0, 80),
    ua: header(req, 'user-agent'),
    createdAt: previous?.createdAt || now,
    lastSeen: now
  }

  try {
    await pushStore.setJSON(key, record)
  } catch (error) {
    return json({ error: 'storage error', detail: String(error.message || error) }, 500)
  }

  return json({ ok: true, key, created: !previous })
}

export const config = { path: '/api/push/subscribe' }

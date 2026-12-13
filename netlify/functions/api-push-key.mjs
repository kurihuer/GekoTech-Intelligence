/*
 * GET /api/push/key — clave pública VAPID para suscribir el navegador.
 * Sin token: la necesita el Service Worker y el panel.
 */
import { json } from './_capture.mjs'
import { pushKeys, pushReady } from './_push.mjs'

export default async (req) => {
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405)
  const keys = pushKeys()
  return json({
    enabled: pushReady(),
    publicKey: keys.publicKey
  })
}

export const config = { path: '/api/push/key' }

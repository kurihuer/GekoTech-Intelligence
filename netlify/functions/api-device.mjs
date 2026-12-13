/*
 * /api/device — registro y "wakeup" de la app Android.
 *
 * POST { action:"register", deviceId, token?, linkId?, label?, model?, android? }
 *      → sin token; guarda el dispositivo y su token FCM.
 * POST { action:"wake", deviceId? , all?:true }  → requiere token del panel.
 * GET  ?id=            → requiere token; lista dispositivos (sin tokens).
 *
 * El envío usa FCM HTTP v1 con la cuenta de servicio de
 * FIREBASE_SERVICE_ACCOUNT (JSON). Sin esa variable, "wake" responde 503.
 */
import { json, authorized, basicAuthorized, store, listStore } from './_capture.mjs'
import { createSign } from 'node:crypto'

const DEVICE_STORE = 'devices'
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'

let cachedAccess = { token: '', expiresAt: 0 }

const clean = (value, max = 80) =>
  String(value || '').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, max)

function base64url(value) {
  return Buffer.from(value).toString('base64url')
}

function serviceAccount() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || ''
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed.client_email || !parsed.private_key || !parsed.project_id) return null
    return parsed
  } catch {
    return null
  }
}

async function fcmAccessToken(sa) {
  if (cachedAccess.token && Date.now() < cachedAccess.expiresAt) return cachedAccess.token

  const now = Math.floor(Date.now() / 1000)
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600
    })
  )
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  signer.end()
  const signature = signer.sign(sa.private_key).toString('base64url')
  const assertion = `${header}.${claims}.${signature}`

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    })
  })
  if (!res.ok) throw new Error(`OAuth FCM ${res.status}: ${(await res.text()).slice(0, 200)}`)
  const data = await res.json()
  if (!data.access_token) throw new Error('OAuth FCM sin access_token')
  cachedAccess = {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(60, (Number(data.expires_in) || 3600) - 300) * 1000
  }
  return cachedAccess.token
}

async function sendWake(sa, accessToken, device) {
  const res = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        message: {
          token: device.token,
          data: { action: 'wakeup', id: String(device.linkId || '') },
          android: { priority: 'high', ttl: '3600s' }
        }
      })
    }
  )
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 240)
    const error = new Error(`FCM ${res.status}: ${detail}`)
    error.statusCode = res.status
    throw error
  }
  return res.json()
}

function publicDevice(row) {
  return {
    deviceId: row.deviceId,
    linkId: row.linkId || '',
    label: row.label || '',
    model: row.model || '',
    android: row.android || '',
    appVersion: row.appVersion || '',
    hasToken: Boolean(row.token),
    createdAt: row.createdAt || '',
    lastSeen: row.lastSeen || '',
    lastWake: row.lastWake || ''
  }
}

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return json({ ok: true }, 204, {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type, x-panel-token',
      'access-control-allow-methods': 'POST, GET, OPTIONS'
    })
  }

  if (req.method === 'GET') {
    if (!authorized(req) && !basicAuthorized(req)) return json({ error: 'unauthorized' }, 401)
    const id = new URL(req.url).searchParams.get('id') || ''
    const rows = await listStore(DEVICE_STORE)
    const filtered = id ? rows.filter((row) => row.linkId === id) : rows
    filtered.sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')))
    return json({ count: filtered.length, devices: filtered.map(publicDevice) })
  }

  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405)

  let body
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid json' }, 400)
  }

  const action = String(body?.action || 'register')

  if (action === 'register') {
    const deviceId = clean(body?.deviceId, 64).toLowerCase()
    if (!/^[a-f0-9]{16,64}$/.test(deviceId)) return json({ error: 'invalid deviceId' }, 400)

    const deviceStore = store(DEVICE_STORE)
    let previous = null
    try {
      previous = await deviceStore.get(deviceId, { type: 'json' })
    } catch {}

    const now = new Date().toISOString()
    const record = {
      deviceId,
      token: String(body?.token || '').slice(0, 4096),
      linkId: String(body?.linkId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64),
      label: String(body?.label || '').slice(0, 80),
      model: String(body?.model || '').slice(0, 80),
      manufacturer: String(body?.manufacturer || '').slice(0, 80),
      android: String(body?.android || '').slice(0, 40),
      sdk: Number(body?.sdk) || null,
      appVersion: String(body?.appVersion || '').slice(0, 40),
      ua: String(req.headers.get('user-agent') || '').slice(0, 300),
      createdAt: previous?.createdAt || now,
      lastSeen: now,
      lastWake: previous?.lastWake || null
    }

    try {
      await deviceStore.setJSON(deviceId, record)
    } catch (error) {
      return json({ error: 'storage error', detail: String(error.message || error) }, 500)
    }
    return json({ ok: true, deviceId, created: !previous })
  }

  if (action === 'wake') {
    if (!authorized(req) && !basicAuthorized(req)) return json({ error: 'unauthorized' }, 401)
    const sa = serviceAccount()
    if (!sa) return json({ error: 'fcm not configured', detail: 'Falta FIREBASE_SERVICE_ACCOUNT' }, 503)

    const deviceId = clean(body?.deviceId, 64).toLowerCase()
    const rows = await listStore(DEVICE_STORE)
    const targets = deviceId ? rows.filter((row) => row.deviceId === deviceId) : rows
    const withToken = targets.filter((row) => row.token)

    if (!withToken.length) {
      return json({ ok: true, total: 0, sent: 0, failed: 0, detail: 'Sin dispositivos con token' })
    }

    let accessToken
    try {
      accessToken = await fcmAccessToken(sa)
    } catch (error) {
      return json({ error: 'fcm auth', detail: String(error.message || error) }, 502)
    }

    const deviceStore = store(DEVICE_STORE)
    let sent = 0
    const failed = []

    await Promise.all(
      withToken.map(async (row) => {
        try {
          await sendWake(sa, accessToken, row)
          sent++
          try {
            await deviceStore.setJSON(row.deviceId, { ...row, lastWake: new Date().toISOString() })
          } catch {}
        } catch (error) {
          failed.push({
            deviceId: row.deviceId,
            status: error.statusCode || 0,
            error: String(error.message || error).slice(0, 180)
          })
        }
      })
    )

    return json({
      ok: true,
      total: withToken.length,
      sent,
      failed: failed.length,
      details: failed.slice(0, 5)
    })
  }

  return json({ error: 'unknown action' }, 400)
}

export const config = { path: '/api/device' }

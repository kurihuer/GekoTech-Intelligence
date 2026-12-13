/*
 * GET /api/stats?id= — lee todas las lecturas/hits de un id (requiere token).
 * Sin `id` devuelve todo, incluidos visitantes únicos y el resumen del embudo.
 */
import { json, authorized, basicAuthorized, listStore } from './_capture.mjs'

function publicPush(row) {
  return {
    key: row.key || '',
    label: row.label || '',
    linkId: row.linkId || '',
    ua: row.ua || '',
    createdAt: row.createdAt || '',
    lastSeen: row.lastSeen || ''
  }
}

export default async (req) => {
  if (!authorized(req) && !basicAuthorized(req)) return json({ error: 'unauthorized' }, 401)
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405)

  const id = new URL(req.url).searchParams.get('id') || ''
  const [hits, locations, visitors, push, devices] = await Promise.all([
    listStore('hits'),
    listStore('loc'),
    listStore('visitors'),
    listStore('push'),
    listStore('devices')
  ])

  const myHits = id ? hits.filter((row) => row.id === id) : hits
  const myLocs = id ? locations.filter((row) => row.id === id) : locations
  const readings = [...myHits, ...myLocs].sort((a, b) =>
    String(a.ts || '').localeCompare(String(b.ts || ''))
  )
  const myVisitors = id
    ? visitors.filter((row) => Array.isArray(row.links) && row.links.includes(id))
    : visitors

  const events = myHits.filter((row) => row.kind === 'event')
  const summary = {
    hits: myHits.length,
    loc: myLocs.length,
    gps: myLocs.length,
    events: events.length,
    denied: events.filter((row) => row.event === 'geo_denied').length,
    granted: events.filter((row) => row.event === 'geo_granted').length,
    uniqueVisitors: new Set(myHits.map((row) => row.visitorId).filter(Boolean)).size,
    vpnSuspected: myHits.filter((row) => row.flags && row.flags.vpnSuspected).length,
    pushSubscriptions: push.length,
    androidDevices: devices.length
  }

  return json({
    id,
    count: readings.length,
    readings,
    hits: myHits,
    loc: myLocs,
    visitors: myVisitors,
    push: push.map(publicPush),
    devices: devices.map((row) => ({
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
    })),
    summary
  })
}

export const config = { path: '/api/stats' }

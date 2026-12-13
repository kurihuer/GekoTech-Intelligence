/*
 * sw.js — Service Worker de GeoLink: shell offline + Web Push.
 * El panel y /v/:id comparten este mismo SW (scope "/").
 */
'use strict'

var CACHE = 'geolink-v2'
var SHELL = [
  '/',
  '/app.js',
  '/styles.css',
  '/gate.js',
  '/fp.js',
  '/netprobe.js',
  '/push.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
]

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(function (cache) {
        return Promise.all(
          SHELL.map(function (url) {
            return cache.add(new Request(url, { cache: 'reload' })).catch(function () {})
          })
        )
      })
      .then(function () { return self.skipWaiting() })
  )
})

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches
      .keys()
      .then(function (keys) {
        return Promise.all(
          keys.map(function (key) { return key === CACHE ? null : caches.delete(key) })
        )
      })
      .then(function () { return self.clients.claim() })
  )
})

self.addEventListener('fetch', function (event) {
  var request = event.request
  if (request.method !== 'GET') return

  var url
  try {
    url = new URL(request.url)
  } catch (e) {
    return
  }
  if (url.origin !== self.location.origin) return
  if (/^\/(api|v)\//.test(url.pathname) || url.pathname === '/sw.js') return
  if (SHELL.indexOf(url.pathname) === -1 && request.mode !== 'navigate') return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(function () {
        return caches.match('/').then(function (cached) {
          return cached || new Response('Sin conexión', { status: 503, headers: { 'content-type': 'text/plain' } })
        })
      })
    )
    return
  }

  event.respondWith(
    fetch(request)
      .then(function (response) {
        if (response && response.ok) {
          var copy = response.clone()
          caches.open(CACHE).then(function (cache) { cache.put(request, copy) }).catch(function () {})
        }
        return response
      })
      .catch(function () {
        return caches.match(request).then(function (cached) {
          return cached || new Response('Sin conexión', { status: 503 })
        })
      })
  )
})

// ── Push ──────────────────────────────────────────────────────────────
self.addEventListener('push', function (event) {
  var payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch (e) {
    payload = { title: 'GeoLink', body: event.data ? event.data.text() : '' }
  }

  var title = payload.title || 'GeoLink'
  var options = {
    body: payload.body || 'Actualización disponible',
    icon: payload.icon || '/icons/icon-192.png',
    badge: payload.badge || '/icons/badge-72.png',
    tag: payload.tag || 'geolink',
    renotify: true,
    vibrate: [80, 40, 80],
    data: { url: payload.url || '/' },
    actions: [{ action: 'open', title: 'Abrir' }]
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  var target = (event.notification.data && event.notification.data.url) || '/'

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i]
        if (client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
          if (client.navigate) client.navigate(target)
          return client.focus()
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target)
    })
  )
})

// El navegador rota la suscripción: la volvemos a guardar en el servidor.
self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    fetch('/api/push/key')
      .then(function (res) { return res.json() })
      .then(function (data) {
        if (!data || !data.enabled) return null
        var old = event.oldSubscription
        var options = (old && old.options) || {}
        return self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: options.applicationServerKey || data.publicKey
        })
      })
      .then(function (subscription) {
        if (!subscription) return null
        return fetch('/api/push/subscribe', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ subscription: subscription.toJSON() })
        })
      })
      .catch(function () {})
  )
})

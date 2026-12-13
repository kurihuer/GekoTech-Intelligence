/*
 * push.js — cliente de Web Push (VAPID) reutilizable por el panel y /v/:id.
 *
 *   GeoPush.status()            → { supported, permission, subscribed }
 *   GeoPush.subscribe({ id })  → pide permiso, suscribe y guarda en el servidor
 *   GeoPush.unsubscribe()      → revoca y borra la suscripción
 *   GeoPush.test()             → envía una notificación de prueba (panel)
 */
(function (global) {
  'use strict'

  function supported() {
    return Boolean(
      global.navigator &&
        'serviceWorker' in global.navigator &&
        'PushManager' in global &&
        'Notification' in global
    )
  }

  function withTimeout(promise, ms, fallback) {
    return Promise.race([
      promise.catch(function () { return fallback }),
      new Promise(function (resolve) { setTimeout(function () { resolve(fallback) }, ms) })
    ])
  }

  function urlBase64ToUint8Array(base64String) {
    var padding = '='.repeat((4 - (base64String.length % 4)) % 4)
    var base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
    var raw = global.atob(base64)
    var output = new Uint8Array(raw.length)
    for (var i = 0; i < raw.length; ++i) output[i] = raw.charCodeAt(i)
    return output
  }

  function register() {
    if (!supported()) return Promise.resolve(null)
    try {
      return withTimeout(
        global.navigator.serviceWorker
          .register('/sw.js', { scope: '/' })
          .then(function () {
            return global.navigator.serviceWorker.ready
          }),
        6000,
        null
      )
    } catch (e) {
      return Promise.resolve(null)
    }
  }

  function getKey() {
    return fetch('/api/push/key', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then(function (res) { return res.ok ? res.json() : null })
      .catch(function () { return null })
  }

  function status() {
    if (!supported()) {
      return Promise.resolve({ supported: false, permission: 'unsupported', subscribed: false })
    }
    return register()
      .then(function (registration) {
        if (!registration) return { supported: false, permission: Notification.permission, subscribed: false }
        return registration.pushManager.getSubscription().then(function (subscription) {
          return {
            supported: true,
            permission: Notification.permission,
            subscribed: Boolean(subscription)
          }
        })
      })
      .catch(function () {
        return { supported: false, permission: 'error', subscribed: false }
      })
  }

  function subscribe(options) {
    var opts = options || {}
    if (!supported()) return Promise.reject(new Error('push-not-supported'))

    // El permiso se pide primero, dentro del gesto del usuario; si esperamos
    // al fetch de la clave el navegador puede considerar que se perdió.
    return Notification.requestPermission().then(function (permission) {
      if (permission !== 'granted') throw new Error('permission-denied')
      return register().then(function (registration) {
        if (!registration) throw new Error('service-worker-error')
        return getKey().then(function (key) {
          if (!key || !key.enabled || !key.publicKey) throw new Error('push-not-configured')
          return registration.pushManager
            .subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(key.publicKey)
            })
            .then(function (subscription) {
              return fetch('/api/push/subscribe', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  subscription: subscription.toJSON(),
                  id: opts.id || '',
                  label: opts.label || ''
                })
              })
                .then(function (res) { return res.json().catch(function () { return {} }) })
                .then(function (out) {
                  if (!out || !out.ok) throw new Error((out && out.error) || 'subscribe-error')
                  return subscription
                })
            })
        })
      })
    })
  }

  function unsubscribe() {
    if (!supported()) return Promise.resolve({ ok: true, removed: false })
    return register().then(function (registration) {
      if (!registration) return { ok: true, removed: false }
      return registration.pushManager.getSubscription().then(function (subscription) {
        if (!subscription) return { ok: true, removed: false }
        var endpoint = subscription.endpoint
        return subscription.unsubscribe().then(function () {
          return fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ remove: true, endpoint: endpoint })
          }).catch(function () {})
        }).then(function () {
          return { ok: true, removed: true }
        })
      })
    })
  }

  function test(title, body) {
    return fetch('/api/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: title || 'GeoLink',
        body: body || 'Notificación de prueba',
        url: '/'
      })
    }).then(function (res) { return res.json() })
  }

  global.GeoPush = {
    supported: supported,
    register: register,
    status: status,
    subscribe: subscribe,
    unsubscribe: unsubscribe,
    test: test
  }
})(typeof window !== 'undefined' ? window : this)

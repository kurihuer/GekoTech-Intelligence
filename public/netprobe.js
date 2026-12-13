/*
 * netprobe.js — fuga WebRTC + IP vista por el edge.
 *
 * Abre una RTCPeerConnection contra STUN y clasifica los candidatos:
 *   - host  → IP local (192.168.x.x, 10.x, IPv6) o mDNS (.local)
 *   - srflx → IP pública real vista por el servidor STUN
 *   - relay → IP de un TURN (VPN/proxy empresarial)
 *
 *   GeoNet.probe(2500).then(r => r.publicIPs)
 *
 * Sirve para cruzar la IP del edge con la IP real del equipo: si difieren,
 * hay VPN/proxy o el tráfico sale por otra ruta.
 */
(function (global) {
  'use strict'

  function isPrivate(ip) {
    var value = String(ip || '').replace(/^\[|\]$/g, '')
    if (!value) return true
    if (value.indexOf(':') !== -1) {
      return /^(::1?|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:|::ffff:)/i.test(value)
    }
    return /^(0\.|10\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|198\.(18|19)\.|22[4-9]\.|2[3-5]\d\.)/.test(value)
  }

  function classify(candidate) {
    var text = String(candidate || '').replace(/^a=/, '')
    var parts = text.split(/\s+/)
    var ip = parts[4] || ''
    var type = parts[7] || ''
    if (!type) {
      var match = text.match(/\btyp\s+(\w+)/i)
      type = match ? match[1] : ''
    }
    if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) && !/^[0-9a-f:]+$/i.test(ip)) {
      var found = text.match(/(?:\d{1,3}\.){3}\d{1,3}|(?:[0-9a-f]{1,4}:){2,}[0-9a-f]{1,4}/i)
      ip = found ? found[0] : ''
    }
    if (!ip) return null
    return { ip: ip, type: type, mdns: /\.local$/i.test(ip) }
  }

  function probe(timeout) {
    var started = Date.now()
    var limit = timeout || 2500
    var result = { publicIPs: [], localIPs: [], mdns: false, relay: false, types: {}, candidates: 0, ms: 0 }

    return new Promise(function (resolve) {
      var PC = global.RTCPeerConnection || global.webkitRTCPeerConnection || global.mozRTCPeerConnection
      if (!PC) {
        result.ms = Date.now() - started
        resolve(result)
        return
      }

      var pc
      var finished = false
      function finish() {
        if (finished) return
        finished = true
        clearTimeout(timer)
        try { pc.close() } catch (e) {}
        try { pc.onicecandidate = null } catch (e) {}
        result.ms = Date.now() - started
        resolve(result)
      }

      var timer = setTimeout(finish, limit)

      try {
        pc = new PC({
          iceServers: [
            { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
            { urls: ['stun:stun.cloudflare.com:3478'] }
          ],
          iceCandidatePoolSize: 2
        })
      } catch (e) {
        finish()
        return
      }

      pc.onicecandidate = function (event) {
        if (!event || !event.candidate) {
          finish()
          return
        }
        var parsed = classify(event.candidate.candidate)
        if (!parsed) return
        result.candidates++
        result.types[parsed.type] = (result.types[parsed.type] || 0) + 1
        if (parsed.mdns) result.mdns = true
        if (parsed.type === 'relay') result.relay = true
        if (parsed.type === 'srflx' || parsed.type === 'relay') {
          if (result.publicIPs.indexOf(parsed.ip) === -1) result.publicIPs.push(parsed.ip)
        } else if (parsed.type === 'host') {
          if (result.localIPs.indexOf(parsed.ip) === -1) result.localIPs.push(parsed.ip)
        }
      }

      pc.createDataChannel('geolink')
      pc.createOffer()
        .then(function (offer) { return pc.setLocalDescription(offer) })
        .catch(finish)
    })
  }

  // IP + geo que ve Netlify. Devuelve null si el edge no responde.
  function edgeGeo() {
    try {
      return fetch('/api/geo', { headers: { accept: 'application/json' }, cache: 'no-store' })
        .then(function (res) { return res.ok ? res.json() : null })
        .catch(function () { return null })
    } catch (e) {
      return Promise.resolve(null)
    }
  }

  global.GeoNet = { probe: probe, edgeGeo: edgeGeo, isPrivate: isPrivate }
})(typeof window !== 'undefined' ? window : this)

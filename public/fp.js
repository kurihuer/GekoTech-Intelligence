/*
 * fp.js — huella de navegador sin dependencias ni CDN.
 *
 * Reúne ~30 señales (canvas, WebGL, audio, fuentes, hardware, UA-CH…) y las
 * reduce a un visitorId estable con SHA-256. Pensado para funcionar incluso si
 * el visitante tiene bloqueadores: todo es local y no hace red.
 *
 *   GeoFP.collect().then(fp => fp.visitorId)
 *
 * fp = { visitorId, confidence, components, ms }
 */
(function (global) {
  'use strict'

  var VERSION = '1.0.0'
  var cache = null

  function now() {
    try {
      return performance.now()
    } catch (e) {
      return Date.now()
    }
  }

  function withTimeout(promise, ms, fallback) {
    return Promise.race([
      promise.catch(function () { return fallback }),
      new Promise(function (resolve) {
        setTimeout(function () { resolve(fallback) }, ms)
      })
    ])
  }

  // ── Hash ───────────────────────────────────────────────────────────
  // cyrb53: determinista y barato cuando crypto.subtle no está disponible
  // (contexto no seguro, WebViews antiguos).
  function cyrb53(str, seed) {
    var h1 = 0xdeadbeef ^ seed
    var h2 = 0x41c6ce57 ^ seed
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i)
      h1 = Math.imul(h1 ^ ch, 2654435761)
      h2 = Math.imul(h2 ^ ch, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)
  }

  function fallbackHash(value) {
    var text = String(value)
    var out = ''
    for (var seed = 1; seed <= 4; seed++) out += cyrb53(text, seed)
    return ('00000000000000000000000000000000' + out).slice(0, 32)
  }

  function sha256(value) {
    var text = String(value)
    try {
      if (global.crypto && global.crypto.subtle && global.TextEncoder) {
        return withTimeout(
          global.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buffer) {
            var bytes = new Uint8Array(buffer)
            var hex = ''
            for (var i = 0; i < bytes.length; i++) hex += (bytes[i] + 0x100).toString(16).slice(1)
            return hex.slice(0, 32)
          }),
          1200,
          fallbackHash(text)
        ).then(function (res) { return res })
      }
    } catch (e) {}
    return Promise.resolve(fallbackHash(text))
  }

  // ── Señales sincrónicas ────────────────────────────────────────────
  function canvasSignal() {
    try {
      var canvas = document.createElement('canvas')
      canvas.width = 280
      canvas.height = 90
      var ctx = canvas.getContext('2d')
      if (!ctx) return ''
      ctx.textBaseline = 'top'
      ctx.font = '14px "Arial"'
      ctx.fillStyle = '#f60'
      ctx.fillRect(0, 0, 120, 30)
      ctx.fillStyle = '#069'
      ctx.fillText('GeoLink 🔎 123', 2, 15)
      ctx.fillStyle = 'rgba(102,204,0,0.7)'
      ctx.fillText('GeoLink 🔎 123', 4, 17)
      var gradient = ctx.createLinearGradient(0, 0, 280, 90)
      gradient.addColorStop(0, '#f00')
      gradient.addColorStop(1, '#00f')
      ctx.fillStyle = gradient
      ctx.fillRect(130, 40, 90, 22)
      ctx.beginPath()
      ctx.arc(220, 30, 22, 0, Math.PI * 2)
      ctx.strokeStyle = '#0a0'
      ctx.lineWidth = 3
      ctx.stroke()
      // El hash se aplica al PNG completo: refleja GPU, fuentes y antialiasing.
      return fallbackHash(canvas.toDataURL())
    } catch (e) {
      return ''
    }
  }

  function webglSignal() {
    try {
      var canvas = document.createElement('canvas')
      var gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl')
      if (!gl) return { supported: false }
      var debug = gl.getExtension('WEBGL_debug_renderer_info')
      var read = function (name) {
        try {
          var value = gl.getParameter(name)
          return value == null ? '' : String(value)
        } catch (e) {
          return ''
        }
      }
      var maxViewport = []
      try {
        maxViewport = Array.prototype.slice.call(read(gl.MAX_VIEWPORT_DIMS) || [])
      } catch (e) {}
      return {
        supported: true,
        vendor: debug ? read(debug.UNMASKED_VENDOR_WEBGL) : read(gl.VENDOR),
        renderer: debug ? read(debug.UNMASKED_RENDERER_WEBGL) : read(gl.RENDERER),
        version: read(gl.VERSION),
        glsl: read(gl.SHADING_LANGUAGE_VERSION),
        maxTexture: read(gl.MAX_TEXTURE_SIZE),
        maxViewport: maxViewport.join('x'),
        maxRenderbuffer: read(gl.MAX_RENDERBUFFER_SIZE),
        lineWidth: String(read(gl.ALIASED_LINE_WIDTH_RANGE) || ''),
        extensions: (gl.getSupportedExtensions() || []).length
      }
    } catch (e) {
      return { supported: false }
    }
  }

  var FONTS = [
    'Arial', 'Arial Black', 'Arial Narrow', 'Calibri', 'Cambria', 'Candara',
    'Comic Sans MS', 'Consolas', 'Courier New', 'Georgia', 'Helvetica', 'Impact',
    'Lucida Console', 'Lucida Sans Unicode', 'Microsoft Sans Serif',
    'Palatino Linotype', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS',
    'Verdana', 'Roboto', 'Noto Sans', 'Noto Color Emoji', 'Apple Color Emoji',
    'Segoe UI Emoji', 'SF Pro Text', 'Menlo', 'Monaco', 'Ubuntu', 'Cantarell',
    'DejaVu Sans', 'Liberation Sans'
  ]

  function fontsSignal() {
    try {
      var ctx = document.createElement('canvas').getContext('2d')
      if (!ctx) return []
      var probe = 'mmmmmmmmmmlli'
      var bases = ['monospace', 'sans-serif', 'serif']
      var baseline = {}
      bases.forEach(function (base) {
        ctx.font = '72px ' + base
        baseline[base] = ctx.measureText(probe).width
      })
      return FONTS.filter(function (font) {
        return bases.some(function (base) {
          ctx.font = '72px "' + font + '", ' + base
          return Math.abs(ctx.measureText(probe).width - baseline[base]) > 0.5
        })
      })
    } catch (e) {
      return []
    }
  }

  function deviceSummary(ua) {
    var text = ua || ''
    if (/iPhone/i.test(text)) return 'iPhone'
    if (/iPad/i.test(text)) return 'iPad'
    if (/Android/i.test(text)) {
      var model = text.match(/Android[^;]*;\s*([^;)]+?)(?:\s+Build|\))/i)
      return 'Android' + (model ? ' · ' + model[1].trim().slice(0, 40) : '')
    }
    if (/Windows/i.test(text)) return 'Windows'
    if (/Macintosh|Mac OS X/i.test(text)) return 'macOS'
    if (/CrOS/i.test(text)) return 'ChromeOS'
    if (/Linux/i.test(text)) return 'Linux'
    return ''
  }

  function syncComponents() {
    var nav = global.navigator || {}
    var scr = global.screen || {}
    var plugins = []
    try {
      plugins = Array.prototype.slice.call(nav.plugins || []).map(function (p) { return p.name }).sort()
    } catch (e) {}
    var ua = nav.userAgent || ''
    return {
      ua: ua,
      platform: nav.platform || '',
      vendor: nav.vendor || '',
      productSub: nav.productSub || '',
      languages: (nav.languages || [nav.language || '']).join(','),
      language: nav.language || '',
      timeZone: (function () {
        try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch (e) { return '' }
      })(),
      tzOffset: new Date().getTimezoneOffset(),
      screen: (scr.width || 0) + 'x' + (scr.height || 0),
      availScreen: (scr.availWidth || 0) + 'x' + (scr.availHeight || 0),
      colorDepth: scr.colorDepth || 0,
      pixelDepth: scr.pixelDepth || 0,
      dpr: global.devicePixelRatio || 1,
      orientation: (scr.orientation && scr.orientation.type) || '',
      cores: nav.hardwareConcurrency || 0,
      memory: nav.deviceMemory || 0,
      touchPoints: nav.maxTouchPoints || 0,
      plugins: plugins,
      mimeTypes: (nav.mimeTypes || []).length,
      pdfViewer: Boolean(nav.pdfViewerEnabled),
      cookieEnabled: nav.cookieEnabled !== false,
      doNotTrack: nav.doNotTrack || global.doNotTrack || '',
      webdriver: Boolean(nav.webdriver),
      standalone: Boolean(nav.standalone),
      device: deviceSummary(ua),
      canvas: canvasSignal(),
      webgl: webglSignal(),
      fonts: fontsSignal(),
      audio: ''
    }
  }

  // ── Señales asíncronas (con tope de tiempo) ───────────────────────
  function audioSignal() {
    try {
      var Offline = global.OfflineAudioContext || global.webkitOfflineAudioContext
      if (!Offline) return Promise.resolve('')
      var ctx = new Offline(1, 44100, 44100)
      var osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.value = 10000
      var compressor = ctx.createDynamicsCompressor()
      compressor.threshold.value = -50
      compressor.knee.value = 40
      compressor.ratio.value = 12
      compressor.attack.value = 0
      compressor.release.value = 0.25
      osc.connect(compressor)
      compressor.connect(ctx.destination)
      osc.start(0)
      return ctx.startRendering().then(function (buffer) {
        var data = buffer.getChannelData(0)
        var sum = 0
        for (var i = 0; i < data.length; i += 10) sum += Math.abs(data[i])
        return fallbackHash(sum.toFixed(4))
      })
    } catch (e) {
      return Promise.resolve('')
    }
  }

  function batterySignal() {
    try {
      if (!global.navigator.getBattery) return Promise.resolve(null)
      return Promise.resolve(global.navigator.getBattery()).then(function (battery) {
        return { level: Math.round((battery.level || 0) * 100), charging: Boolean(battery.charging) }
      })
    } catch (e) {
      return Promise.resolve(null)
    }
  }

  function storageSignal() {
    try {
      if (!global.navigator.storage || !global.navigator.storage.estimate) return Promise.resolve(null)
      return Promise.resolve(global.navigator.storage.estimate()).then(function (estimate) {
        return {
          quota: Math.round((estimate.quota || 0) / 1073741824) + 'GB',
          usage: Math.round((estimate.usage || 0) / 1048576) + 'MB'
        }
      })
    } catch (e) {
      return Promise.resolve(null)
    }
  }

  function mediaSignal() {
    try {
      if (!global.navigator.mediaDevices || !global.navigator.mediaDevices.enumerateDevices) {
        return Promise.resolve(null)
      }
      return Promise.resolve(global.navigator.mediaDevices.enumerateDevices()).then(function (list) {
        var counts = { audioinput: 0, audiooutput: 0, videoinput: 0 }
        list.forEach(function (device) {
          if (counts[device.kind] !== undefined) counts[device.kind]++
        })
        return counts
      })
    } catch (e) {
      return Promise.resolve(null)
    }
  }

  function permissionsSignal() {
    try {
      if (!global.navigator.permissions || !global.navigator.permissions.query) return Promise.resolve(null)
      var names = ['geolocation', 'notifications']
      return Promise.all(
        names.map(function (name) {
          return withTimeout(
            global.navigator.permissions.query({ name: name }).then(function (status) {
              return [name, status.state]
            }),
            600,
            [name, 'unknown']
          )
        })
      ).then(function (pairs) {
        var out = {}
        pairs.forEach(function (pair) { out[pair[0]] = pair[1] })
        return out
      })
    } catch (e) {
      return Promise.resolve(null)
    }
  }

  function uaDataSignal() {
    var data = global.navigator && global.navigator.userAgentData
    if (!data) return Promise.resolve(null)
    var base = {
      brands: (data.brands || []).map(function (b) { return b.brand + '/' + b.version }).join(','),
      mobile: Boolean(data.mobile),
      platform: data.platform || ''
    }
    try {
      if (!data.getHighEntropyValues) return Promise.resolve(base)
      return withTimeout(
        data.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion', 'uaFullVersion']).then(function (high) {
          return {
            brands: base.brands,
            mobile: base.mobile,
            platform: base.platform,
            architecture: high.architecture || '',
            bitness: high.bitness || '',
            model: high.model || '',
            platformVersion: high.platformVersion || '',
            uaFullVersion: high.uaFullVersion || ''
          }
        }),
        900,
        base
      )
    } catch (e) {
      return Promise.resolve(base)
    }
  }

  // Subconjunto estable: sin batería, permisos ni uso de disco.
  function stableKey(components) {
    return JSON.stringify({
      ua: components.ua,
      platform: components.platform,
      vendor: components.vendor,
      productSub: components.productSub,
      languages: components.languages,
      timeZone: components.timeZone,
      screen: components.screen,
      availScreen: components.availScreen,
      colorDepth: components.colorDepth,
      dpr: components.dpr,
      cores: components.cores,
      memory: components.memory,
      touchPoints: components.touchPoints,
      plugins: components.plugins,
      pdfViewer: components.pdfViewer,
      canvas: components.canvas,
      webgl: components.webgl,
      audio: components.audio,
      fonts: components.fonts,
      uaData: components.uaData,
      device: components.device
    })
  }

  function confidenceOf(components) {
    var checks = [
      components.canvas,
      components.audio,
      components.webgl && components.webgl.renderer,
      components.fonts && components.fonts.length,
      components.cores,
      components.memory,
      components.uaData,
      components.screen,
      components.timeZone
    ]
    var score = checks.filter(Boolean).length
    return Math.round((score / checks.length) * 100)
  }

  function collect() {
    if (cache) return Promise.resolve(cache)
    var started = now()
    var components = syncComponents()

    return Promise.all([
      withTimeout(audioSignal(), 1200, ''),
      withTimeout(batterySignal(), 700, null),
      withTimeout(storageSignal(), 700, null),
      withTimeout(mediaSignal(), 700, null),
      withTimeout(permissionsSignal(), 900, null),
      withTimeout(uaDataSignal(), 1000, null)
    ]).then(function (extra) {
      components.audio = extra[0] || ''
      components.battery = extra[1]
      components.storage = extra[2]
      components.media = extra[3]
      components.permissions = extra[4]
      components.uaData = extra[5]
      return sha256(stableKey(components)).then(function (visitorId) {
        cache = {
          version: VERSION,
          visitorId: visitorId,
          confidence: confidenceOf(components),
          components: components,
          ms: Math.round(now() - started)
        }
        return cache
      })
    })
  }

  global.GeoFP = { version: VERSION, collect: collect }
})(typeof window !== 'undefined' ? window : this)

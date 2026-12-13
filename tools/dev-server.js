#!/usr/bin/env node
/*
 * Servidor local que imita Netlify: rutas antiguas (/r /i /px), rutas nuevas
 * (/api/*, /v/:id, /api/geo) y archivos de public/. Blobs se emulan en .devdata/.
 *
 *   node tools/dev-server.js          → http://127.0.0.1:8788
 *   PORT=9000 node tools/dev-server.js
 */
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const Module = require('node:module')
const { pathToFileURL } = require('node:url')

const ROOT = path.join(__dirname, '..')
const PUBDIR = path.join(ROOT, 'public')
const FN_DIR = path.join(ROOT, 'netlify', 'functions')
const PORT = Number(process.env.PORT || 8788)

// ── Carga .env (sin dependencias) ─────────────────────────────────────
try {
  const envFile = path.join(ROOT, '.env')
  if (fs.existsSync(envFile)) {
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i)
      if (m && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
      }
    }
  }
} catch {}

// ── Blobs: mock para CommonJS y loader ESM para las Functions v2 ──────
const blobsMock = require('./blobs-mock')
const origLoad = Module._load
Module._load = function (request) {
  if (request === '@netlify/blobs') return blobsMock
  return origLoad.apply(this, arguments)
}
try {
  const { register } = require('node:module')
  register(
    pathToFileURL(path.join(__dirname, 'blobs-loader.mjs')).href,
    pathToFileURL(__filename).href
  )
} catch {}

// ── Carga de funciones ────────────────────────────────────────────────
const loadLegacy = (name) => require(path.join(FN_DIR, name + '.js')).handler

async function loadV2(name) {
  const file = path.join(FN_DIR, name + '.mjs')
  const mod = await import(pathToFileURL(file).href + '?v=' + Date.now())
  return mod.default
}

const LEGACY_ROUTES = {
  '/r': 'track',
  '/i': 'track-image',
  '/px': 'pixel'
}

const V2_ROUTES = {
  '/api/create': 'api-create',
  '/api/hit': 'api-hit',
  '/api/loc': 'api-loc',
  '/api/stats': 'api-stats',
  '/api/clear': 'api-clear',
  '/api/push/key': 'api-push-key',
  '/api/push/subscribe': 'api-push-subscribe',
  '/api/push/send': 'api-push-send',
  '/api/device': 'api-device'
}

const MOCK_GEO = {
  city: 'San Francisco',
  country: { code: 'US', name: 'United States' },
  latitude: 37.7749,
  longitude: -122.4194,
  timezone: 'America/Los_Angeles',
  subdivision: { code: 'CA', name: 'California' },
  postalCode: '94103'
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8'
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
  })
}

const GLOBAL_HEADERS = {
  'x-content-type-options': 'nosniff',
  'permissions-policy': 'geolocation=(self)',
  'referrer-policy': 'strict-origin-when-cross-origin'
}

function effectiveHeaders(pathname, headers) {
  const out = { ...GLOBAL_HEADERS, ...(headers || {}) }
  if (/^\/v\//.test(pathname || '')) {
    out['cache-control'] = 'no-store'
    out['x-robots-tag'] = 'noindex'
  }
  return out
}

function send(res, status, headers, body, pathname) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body == null ? '' : String(body), 'utf8')
  const merged = effectiveHeaders(pathname, headers)
  const safe = {}
  for (const [key, value] of Object.entries(merged)) {
    if (key.toLowerCase() !== 'content-length') safe[key] = value
  }
  safe['content-length'] = buf.length
  res.writeHead(status, safe)
  res.end(buf)
}

function sendResponse(res, response, pathname) {
  const headers = {}
  response.headers.forEach((value, key) => { headers[key] = value })
  response.arrayBuffer().then((buffer) =>
    send(res, response.status, headers, Buffer.from(buffer), pathname)
  )
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '')
  const file = path.join(PUBDIR, rel)
  if (!file.startsWith(PUBDIR)) return send(res, 403, {}, 'forbidden', pathname)
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { 'content-type': 'text/plain' }, 'not found', pathname)
    // El panel de producción recibe el token desde la Edge Function; en local
    // lo inyectamos igual para que /api/stats y /api/push/send funcionen.
    if (/^index\.html$/.test(rel) && process.env.PANEL_TOKEN) {
      const injected = buf
        .toString('utf8')
        .replace(
          '</head>',
          `<script>window.__PANEL_TOKEN__=${JSON.stringify(process.env.PANEL_TOKEN)};window.__DASH_KEY__=${JSON.stringify(process.env.DASHBOARD_KEY || '')}</script></head>`
        )
      return send(res, 200, { 'content-type': MIME['.html'] }, injected, pathname)
    }
    send(res, 200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' }, buf, pathname)
  })
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const pathname = u.pathname
  const rawBody = await readBody(req)
  const host = req.headers.host || 'localhost'
  const headers = {}
  for (const [k, v] of Object.entries(req.headers)) {
    headers[k.toLowerCase()] = Array.isArray(v) ? v.join(',') : v
  }
  const query = {}
  for (const [k, v] of u.searchParams) query[k] = v

  try {
    // Visor local de resultados (sólo dev-server, no se despliega).
    if (pathname === '/__stats') {
      const id = u.searchParams.get('id') || ''
      const rows = []
      for (const name of ['hits', 'loc']) {
        const st = blobsMock.getStore(name)
        const { blobs } = await st.list()
        for (const b of blobs) {
          try {
            const value = await st.get(b.key, { type: 'json' })
            if (value && value.id === id) rows.push(value)
          } catch {}
        }
      }
      rows.sort((a, b) => String(a.ts || '').localeCompare(String(b.ts || '')))
      const body = `<!doctype html><meta charset="utf-8"><title>Resultado ${id}</title>
<style>body{font:14px system-ui;padding:20px;background:#f7f8fa}pre{background:#fff;padding:16px;border-radius:8px;border:1px solid #ddd;white-space:pre-wrap}a{color:#4285f4}</style>
<h3>Resultado de ${id}</h3><p><a href="/">← panel</a> · <a href="/">recargar</a></p><pre>${JSON.stringify(rows, null, 2)}</pre>`
      return send(res, 200, { 'content-type': 'text/html; charset=utf-8' }, body, pathname)
    }

    // Edge function emulada: /api/geo
    if (pathname === '/api/geo') {
      const geo = { ...MOCK_GEO, ip: headers['x-nf-client-connection-ip'] || '127.0.0.1' }
      return sendResponse(res, new Response(JSON.stringify(geo), {
        headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
      }), pathname)
    }

    // Functions v2: /v/:id
    const vMatch = pathname.match(/^\/v\/([^/]+)\/?$/)
    if (vMatch) {
      const handler = await loadV2('v')
      const request = new Request(`http://${host}${req.url}`, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : rawBody,
        duplex: 'half'
      })
      const context = {
        params: { id: decodeURIComponent(vMatch[1]) },
        geo: MOCK_GEO,
        ip: headers['x-nf-client-connection-ip'] || '127.0.0.1',
        site: { url: `http://${host}` }
      }
      return sendResponse(res, await handler(request, context), pathname)
    }

    // Functions v2: /api/*
    if (V2_ROUTES[pathname]) {
      const handler = await loadV2(V2_ROUTES[pathname])
      const request = new Request(`http://${host}${req.url}`, {
        method: req.method,
        headers,
        body: ['GET', 'HEAD'].includes(req.method) ? undefined : rawBody,
        duplex: 'half'
      })
      const context = {
        params: {},
        geo: MOCK_GEO,
        ip: headers['x-nf-client-connection-ip'] || '127.0.0.1',
        site: { url: `http://${host}` }
      }
      return sendResponse(res, await handler(request, context), pathname)
    }

    // Funciones antiguas (bot): /.netlify/functions/* y /r /i /px
    let fnName = null
    let slug = null
    if (pathname.startsWith('/.netlify/functions/')) {
      fnName = pathname.replace('/.netlify/functions/', '').split('/')[0]
    } else {
      for (const [prefix, name] of Object.entries(LEGACY_ROUTES)) {
        if (pathname.startsWith(prefix + '/')) {
          fnName = name
          slug = decodeURIComponent(pathname.slice(prefix.length + 1))
          break
        }
      }
    }

    if (!fnName) return serveStatic(res, pathname)
    if (slug !== null) query.slug = slug

    const out = await loadLegacy(fnName)({
      httpMethod: req.method,
      headers,
      body: rawBody,
      path: pathname,
      rawUrl: `http://${host}${req.url}`,
      queryStringParameters: query,
      isBase64Encoded: false
    })
    const responseHeaders = { ...(out.headers || {}) }
    let body = out.body ?? ''
    if (out.isBase64Encoded) body = Buffer.from(body, 'base64')
    else if (typeof body === 'string') body = Buffer.from(body, 'utf8')
    send(res, out.statusCode || 200, responseHeaders, body, pathname)
  } catch (err) {
    console.error('[dev] error:', err)
    send(res, 500, { 'content-type': 'text/plain' }, 'ERROR: ' + err.message, pathname)
  }
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`dev-server → http://127.0.0.1:${PORT}`)
  console.log(`  panel:    http://127.0.0.1:${PORT}/`)
  console.log(`  captura:  /api/create · /v/:id · /api/hit · /api/loc · /api/stats · /api/geo`)
  console.log(`  PANEL_TOKEN=${process.env.PANEL_TOKEN ? 'definido' : '(sin definir)'}`)
  console.log(`  SITE_URL=${process.env.SITE_URL || '(sin definir)'}`)
})

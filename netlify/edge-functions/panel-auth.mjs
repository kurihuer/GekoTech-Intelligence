/*
 * Protege el panel con Basic Auth (PANEL_USER / PANEL_PASS).
 * No toca /v/:id, /api/* ni los archivos que necesita la página de captura.
 * Las credenciales se envían en la cabecera Authorization que el navegador
 * reutiliza automáticamente en las peticiones fetch al mismo origen.
 */
function deny() {
  return new Response('Acceso restringido', {
    status: 401,
    headers: {
      'www-authenticate': 'Basic realm="Panel GeoLink", charset="UTF-8"',
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store'
    }
  })
}

export default async (request, context) => {
  const user = Netlify.env.get('PANEL_USER')
  const pass = Netlify.env.get('PANEL_PASS')

  // Si no están configuradas, cerramos el panel en lugar de dejarlo abierto.
  if (!user || !pass) {
    return new Response('Panel sin credenciales configuradas', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }
    })
  }

  const raw = request.headers.get('authorization') || ''
  if (!raw.startsWith('Basic ')) return deny()

  let decoded = ''
  try {
    decoded = atob(raw.slice(6))
  } catch {
    return deny()
  }
  const colon = decoded.indexOf(':')
  if (colon < 0) return deny()

  if (decoded.slice(0, colon) !== user || decoded.slice(colon + 1) !== pass) return deny()

  const response = await context.next()
  const type = response.headers.get('content-type') || ''
  if (!type.includes('text/html')) return response

  // El panel ya pasó la autenticación: le entregamos el token para que pueda
  // leer /api/stats con x-panel-token sin depender de que el navegador
  // reenvíe la cabecera Basic en el fetch. La clave del bot antiguo
  // (DASHBOARD_KEY) se inyecta aparte: son secretos distintos.
  const token = Netlify.env.get('PANEL_TOKEN') || ''
  const dashKey = Netlify.env.get('DASHBOARD_KEY') || ''
  const body = (await response.text()).replace(
    '</head>',
    '<script>window.__PANEL_TOKEN__=' + JSON.stringify(token) +
      ';window.__DASH_KEY__=' + JSON.stringify(dashKey) + '</script></head>'
  )
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  return new Response(body, { status: response.status, headers })
}

export const config = {
  path: '/*',
  excludedPath: [
    '/v/*',
    '/api/*',
    '/gate.js',
    '/fp.js',
    '/netprobe.js',
    '/push.js',
    '/sw.js',
    '/manifest.webmanifest',
    '/icons/*',
    '/apk/*',
    '/listo.html',
    '/app.js',
    '/styles.css',
    '/r/*',
    '/i/*',
    '/px/*',
    '/.netlify/*',
    '/assets/*'
  ]
}

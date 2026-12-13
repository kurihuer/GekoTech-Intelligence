/*
 * GET /api/geo — geolocalización que Netlify calcula en el edge + IP vista.
 * La IP pública del edge permite al cliente comparar con la IP de WebRTC.
 */
export default (request, context) => {
  const geo = (context && context.geo) || {}
  const ip =
    (request.headers.get('x-nf-client-connection-ip') || '').trim() ||
    (context && context.ip) ||
    ''
  return new Response(JSON.stringify({ ...geo, ip }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  })
}

export const config = { path: '/api/geo' }

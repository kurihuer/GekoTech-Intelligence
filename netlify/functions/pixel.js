/*
 * GET /px/:slug.gif → GIF 1×1 transparente + registro del hit.
 */
const {
  header, useBlobs, readJSON, clientIp, geoByIp, notifyTG, slugOf, esc, recordEvent
} = require('./_lib');

// GIF de 1×1 transparente.
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

exports.handler = async (event) => {
  useBlobs(event);

  const slug = slugOf(event, '/px', '.gif');

  if (slug) {
    const ip = clientIp(event);
    const ua = header(event, 'user-agent');

    const meta = await readJSON('links', slug);

    // Un píxel desconocido igual devuelve el GIF: no debe romper el email/HTML.
    if (meta) {
      const geo = await geoByIp(ip);
      await recordEvent({
        kind: 'pixel', slug, ip, ua, geo, extra: { dest: meta.url, type_event: 'pixel' }
      });
      await notifyTG(
        `📧 <b>Píxel abierto</b>\n` +
        `IP: <code>${esc(ip)}</code>\n` +
        `Ciudad aprox: ${esc((geo && geo.city) || '-')}\n` +
        `Slug: ${esc(slug)}`
      );
    }
  }

  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'image/gif',
      'Content-Length': String(GIF.length),
      'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      'Access-Control-Allow-Origin': '*'
    },
    body: GIF.toString('base64'),
    isBase64Encoded: true
  };
};

module.exports.handler = exports.handler;

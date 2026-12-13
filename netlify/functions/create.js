const {
  header, useBlobs, store, CORS, json, authorized,
  makeSlug, normalizeUrl, linkFor
} = require('./_lib');

const TYPES = new Set(['link', 'image', 'pixel']);

exports.handler = async (event) => {
  useBlobs(event);

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (!authorized(event)) return json(401, { ok: false, message: 'No autorizado' });

  let payload = {};
  if (event.body) {
    try {
      payload = JSON.parse(event.body);
    } catch {
      return json(400, { ok: false, message: 'JSON inválido' });
    }
  }

  // También acepta ?url=...&type=... para probar desde el navegador.
  const q = event.queryStringParameters || {};
  const url = normalizeUrl(payload.url || q.url);
  const type = String(payload.type || q.type || 'link').toLowerCase();

  if (!url) return json(400, { ok: false, message: 'URL inválida o ausente' });
  if (!TYPES.has(type)) return json(400, { ok: false, message: 'type debe ser link, image o pixel' });

  const slug = makeSlug();
  const created = new Date().toISOString();
  const record = { slug, url, type, created, ip: header(event, 'x-nf-client-connection-ip') };

  try {
    // Metadatos que consultan track / track-image / pixel.
    await store('links').setJSON(slug, record);

    // track-image lee la URL como string crudo desde el store "images".
    if (type === 'image') await store('images').set(slug, url);

    // Registro de creación, visible en el panel.
    await store('logs').setJSON(`${Date.now()}-${slug}-created`, {
      ...record, ts: created, type_event: 'created'
    });
  } catch (error) {
    return json(500, { ok: false, error: error.message });
  }

  return json(200, { ok: true, slug, type, url, link: linkFor(type, slug) });
};

module.exports.handler = exports.handler;

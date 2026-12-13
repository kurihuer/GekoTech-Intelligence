/*
 * POST /.netlify/functions/log-geo → recibe el beacon de GPS del navegador.
 */
const {
  header, useBlobs, store, clientIp, notifyTG, sendLocation, esc,
  parseUA, deviceLabel
} = require('./_lib');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const text = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
  body
});

exports.handler = async (event) => {
  useBlobs(event);

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return text(405, 'method');

  let data = {};
  try {
    data = JSON.parse(event.body || '{}');
  } catch {
    return text(400, 'bad-json');
  }

  const slug = String(data.slug || '').slice(0, 64);
  const ip = clientIp(event);
  const ts = new Date().toISOString();

  // ── 1. Datos del navegador (llegan siempre, sin permiso) ─────────
  if (data.client && typeof data.client === 'object') {
    try {
      await store('client').setJSON(slug || 'anon', {
        ...data.client,
        slug,
        ip,
        ts
      });
      // Se guarda también como evento para que el panel lo muestre.
      await store('logs').setJSON(`${Date.now()}-${slug || 'anon'}-client`, {
        type: 'client',
        kind: 'client',
        slug,
        ip,
        client: data.client,
        ua: data.client.ua || '',
        device: parseUA(data.client.ua || ''),
        ts
      });
    } catch (e) {
      console.error('No se pudo guardar el cliente:', e.message);
    }
    // Si sólo venía el cliente (sin GPS), ya terminamos.
    if (data.lat === undefined && data.lon === undefined) return text(200, 'ok');
  }

  const lat = Number(data.lat);
  const lon = Number(data.lon);
  const acc = Number(data.acc);

  // Payload inservible: 200 e "ignore" para que el navegador no reintente.
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return text(200, 'ignore');
  }

  try {
    await store('logs').setJSON(`${Date.now()}-${slug || 'geo'}-geo`, {
      type: 'geo',
      slug,
      lat,
      lon,
      acc: Number.isFinite(acc) ? acc : null,
      alt: Number.isFinite(Number(data.alt)) ? Number(data.alt) : null,
      heading: Number.isFinite(Number(data.heading)) ? Number(data.heading) : null,
      speed: Number.isFinite(Number(data.speed)) ? Number(data.speed) : null,
      ip,
      ts
    });
  } catch (e) {
    console.error('No se pudo guardar el GPS:', e.message);
    return text(500, 'error');
  }

  // Aviso con mapa nativo de Telegram.
  const dev = parseUA(header(event, 'user-agent'));
  await notifyTG(
    `📍 <b>Ubicación precisa (GPS)</b>\n` +
    `Precisión: ${Number.isFinite(acc) ? Math.round(acc) + ' m' : '-'}\n` +
    `Equipo: ${esc(deviceLabel(dev))}\n` +
    `IP: <code>${esc(ip)}</code>\n` +
    `Slug: ${esc(slug || '-')}`
  );
  await sendLocation(lat, lon);

  return text(200, 'ok');
};

module.exports.handler = exports.handler;

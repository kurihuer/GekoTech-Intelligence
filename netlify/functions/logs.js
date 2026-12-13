/*
 * GET /.netlify/functions/logs → últimos registros (JSON) para el panel.
 * Query opcionales: ?limit=200&slug=abc
 */
const { useBlobs, store, json, authorized } = require('./_lib');

// Blobs con consistencia fuerte necesita uncachedEdgeURL. Si el contexto no lo
// trae, caemos a consistencia normal en vez de devolver el panel vacío.
async function listKeys() {
  try {
    const { blobs } = await store('logs', true).list();
    return { keys: blobs.map((b) => b.key), strong: true };
  } catch (e) {
    console.error('list strong falló, usando normal:', e.message);
    const { blobs } = await store('logs', false).list();
    return { keys: blobs.map((b) => b.key), strong: false };
  }
}

async function getEntry(key, strong) {
  for (const mode of strong ? [true, false] : [false]) {
    try {
      const v = await store('logs', mode).get(key, { type: 'json' });
      if (v) return v;
    } catch { /* probamos el siguiente modo */ }
  }
  return null;
}

exports.handler = async (event) => {
  useBlobs(event);

  if (!authorized(event)) return json(401, { ok: false, message: 'No autorizado' });

  const q = event.queryStringParameters || {};
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 300, 1), 1000);

  let entries = [];
  try {
    const { keys, strong } = await listKeys();
    // Las claves son `${timestamp}-...`, así que el orden alfabético inverso
    // ya deja lo más reciente primero.
    const sorted = keys.sort().reverse();
    const picked = q.slug ? sorted.filter((k) => k.includes(`-${q.slug}-`)) : sorted;

    const rows = await Promise.all(picked.slice(0, limit).map((k) => getEntry(k, strong)));
    entries = rows.filter(Boolean);
  } catch (e) {
    console.error('Error listando logs:', e.message);
    return json(500, { ok: false, error: e.message, logs: [] });
  }

  // El panel espera un array plano.
  return json(200, entries);
};

module.exports.handler = exports.handler;

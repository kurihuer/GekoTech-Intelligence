/*
 * Webhook del bot de Telegram.
 *   Menú nativo (setMyCommands) + vista previa real de los enlaces.
 */
const {
  useBlobs, store, readJSON, makeSlug, normalizeUrl, linkFor, esc,
  fetchPreviewMeta, deviceLabel, shorten
} = require('./_lib');

const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN;
const API = () => `https://api.telegram.org/bot${TOKEN()}`;

// Sin SITE_URL configurado, deducimos la URL del propio webhook.
function siteUrl(event) {
  if (process.env.SITE_URL) return process.env.SITE_URL.replace(/\/+$/, '');
  const h = (event && event.headers) || {};
  const host = h.host || h.Host || h['x-forwarded-host'] || '';
  if (host) return `https://${host}`;
  return 'https://geogeko-link.netlify.app';
}

async function tg(method, payload) {
  if (!TOKEN()) throw new Error('Falta TELEGRAM_BOT_TOKEN');
  const res = await fetch(`${API()}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const raw = await res.text();
  if (!res.ok) {
    console.error(`Telegram ${method} falló:`, raw);
    return { ok: false, detail: raw };
  }
  try { return JSON.parse(raw); } catch { return { ok: true }; }
}

function reply(chatId, text, extra = {}) {
  return tg('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra
  });
}

// ── Menú de comandos que aparece en el botón ≡ de Telegram ──────────
const MENU = [
  { command: 'start',    description: 'Menú principal' },
  { command: 'link',     description: 'Crear enlace con tracking' },
  { command: 'donde',    description: 'Última ubicación conocida' },
  { command: 'web',      description: 'Abrir el panel' },
  { command: 'stats',    description: 'Estadísticas de uso' },
  { command: 'logs',     description: 'Últimos registros' },
  { command: 'mensajes', description: 'Historial de mensajes' },
  { command: 'ayuda',    description: 'Lista de comandos' }
];

// Se registra una vez por instancia; si falla, el bot sigue funcionando.
let menuDone = false;
async function ensureMenu() {
  if (menuDone || !TOKEN()) return;
  menuDone = true;
  try {
    const r = await tg('setMyCommands', { commands: MENU, scope: { type: 'default' } });
    if (!r.ok) console.error('setMyCommands:', JSON.stringify(r).slice(0, 300));
  } catch (e) {
    console.error('setMyCommands:', e.message);
  }
}

const WELCOME = `👋 <b>Bienvenido a GeoGeko</b>

Envíame un enlace y te devuelvo uno clonado que registra:
IP · ciudad · GPS · equipo del visitante.

Pega una URL y listo — o usa el menú ≡ de abajo.`;

const HELP = `📚 <b>Comandos</b>

<b>Crear</b>
/link <code>https://ejemplo.com</code> → enlace clonado
/link img <code>https://ejemplo.com/foto.jpg</code> → imagen
/link px <code>https://ejemplo.com</code> → píxel 1×1

<b>Consultar</b>
/donde → última ubicación conocida
/stats → totales
/logs → últimos registros
/mensajes → historial
/web → panel con mapa

<b>Nota</b>: la vista previa al pegar un enlace no cuenta como visita.`;

function extractUrl(text) {
  const m = text.match(/https?:\/\/[^\s<>"]+/i) || text.match(/\b[\w-]+(\.[\w-]+)+(\/[^\s<>"]*)?/);
  return m ? normalizeUrl(m[0]) : null;
}

async function createLink({ url, type, event }) {
  const base = siteUrl(event);
  const created = new Date().toISOString();

  // ── Punto de integración con el sistema de captura /v/:id ──────────
  // El bot sigue funcionando igual; aquí sólo pasa a generar el enlace
  // de captura. Si el módulo nuevo no está disponible, mantiene el
  // comportamiento anterior (/r/, /i/, /px/) sin romper el bot.
  try {
    const capture = await import('./_capture.mjs');
    const id = capture.makeId();
    const meta = await capture.fetchMeta(url);
    await capture.store('links').setJSON(id, { url, meta, createdAt: created });
    await store('logs').setJSON(`${Date.now()}-${id}-created`, {
      id, url, type, created, ip: 'telegram', ts: created, type_event: 'created'
    });
    return { link: `${base.replace(/\/+$/, '')}/v/${id}`, slug: id, url, type };
  } catch (error) {
    console.error('Integración de captura falló, se usa el enlace clásico:', error.message);
  }

  const slug = makeSlug();
  const record = { slug, url, type, created, ip: 'telegram' };

  await store('links').setJSON(slug, record);
  if (type === 'image') await store('images').set(slug, url);
  await store('logs').setJSON(`${Date.now()}-${slug}-created`, {
    ...record, ts: created, type_event: 'created'
  });

  return { link: `${base}${linkFor(type, slug)}`, slug, url, type };
}

// Manda el enlace con la tarjeta de vista previa del destino.
// El texto lleva el enlace acortado (sin "netlify" a la vista); la tarjeta
// se arma desde nuestro /r/..., que ya sirve los og: del destino.
async function sendLink(chatId, made) {
  const meta = await fetchPreviewMeta(made.url).catch(() => null);
  const hasImg = !!(meta && meta.image);

  const short = await shorten(made.link).catch(() => null);
  const shown = short || made.link;

  const title = (meta && (meta.title || meta.siteName)) || made.url;
  const desc = (meta && meta.description) || '';

  const text =
    `${made.type === 'image' ? '🖼️' : made.type === 'pixel' ? '📧' : '🔗'} <b>${esc(title)}</b>\n` +
    (desc ? esc(desc.slice(0, 200)) + '\n' : '') +
    `\n${esc(shown)}`;

  // Si hay acortador, el enlace visible ya no muestra netlify.
  return tg('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: false,
    link_preview_options: {
      url: made.link,
      prefer_large_media: hasImg,
      show_above_text: true
    }
  });
}

async function handleLink(chatId, args, event) {
  let type = 'link';
  let rest = args.join(' ').trim();

  if (/^(img|image|imagen)\b/i.test(rest)) {
    type = 'image';
    rest = rest.replace(/^(img|image|imagen)\b/i, '').trim();
  } else if (/^(px|pixel|píxel)\b/i.test(rest)) {
    type = 'pixel';
    rest = rest.replace(/^(px|pixel|píxel)\b/i, '').trim();
  }

  const url = extractUrl(rest);
  if (!url) return reply(chatId, '⚠️ Uso: <code>/link https://ejemplo.com</code>');

  const made = await createLink({ url, type, event });
  return sendLink(chatId, made);
}

async function listKeys() {
  try {
    const { blobs } = await store('logs', true).list();
    return blobs.map((b) => b.key).sort().reverse();
  } catch (e) {
    const { blobs } = await store('logs', false).list();
    return blobs.map((b) => b.key).sort().reverse();
  }
}

async function handleStats(chatId, event) {
  const keys = await listKeys();
  const rows = (await Promise.all(keys.slice(0, 300).map((k) => readJSON('logs', k)))).filter(Boolean);

  const c = { created: 0, link: 0, image: 0, pixel: 0, geo: 0 };
  for (const r of rows) {
    if (r.type === 'geo') c.geo++;
    else if (r.type_event === 'created') c.created++;
    else if (r.kind && c[r.kind] !== undefined) c[r.kind]++;
  }

  return reply(chatId,
    `📈 <b>Estadísticas</b>\n\n` +
    `Enlaces creados: <b>${c.created}</b>\n` +
    `Visitas de enlace: <b>${c.link}</b>\n` +
    `Aperturas de imagen: <b>${c.image}</b>\n` +
    `Píxeles abiertos: <b>${c.pixel}</b>\n` +
    `GPS recibidos: <b>${c.geo}</b>\n\n` +
    `<a href="${siteUrl(event)}/panel">Abrir panel</a>`
  );
}

// /donde → última ubicación conocida, con mapa nativo.
async function handleDonde(chatId, event) {
  const keys = await listKeys();
  const rows = (await Promise.all(keys.slice(0, 120).map((k) => readJSON('logs', k)))).filter(Boolean);

  const gps = rows.find((r) => r.type === 'geo' && typeof r.lat === 'number');
  if (gps) {
    await reply(chatId,
      `📍 <b>Última ubicación GPS</b>\n` +
      `Precisión: ${gps.acc ? Math.round(gps.acc) + ' m' : '-'}\n` +
      `Slug: <code>${esc(gps.slug || '-')}</code>\n` +
      `Hora: ${esc((gps.ts || '').replace('T', ' ').slice(0, 16))}`
    );
    return tg('sendLocation', { chat_id: chatId, latitude: gps.lat, longitude: gps.lon });
  }

  const hit = rows.find((r) => r.type === 'hit' && typeof r.ipLat === 'number');
  if (hit) {
    await reply(chatId,
      `🌐 <b>Última ubicación aproximada (IP)</b>\n` +
      `Ciudad: ${esc((hit.geo && hit.geo.city) || '-')}\n` +
      `ISP: ${esc((hit.geo && hit.geo.isp) || '-')}\n` +
      `Equipo: ${esc(deviceLabel(hit.device || hit.ua))}`
    );
    return tg('sendLocation', { chat_id: chatId, latitude: hit.ipLat, longitude: hit.ipLon });
  }

  return reply(chatId, '📍 Todavía no hay ubicaciones registradas.');
}

async function handleLogs(chatId, event) {
  const keys = (await listKeys()).slice(0, 5);
  const rows = (await Promise.all(keys.map((k) => readJSON('logs', k)))).filter(Boolean);
  if (!rows.length) return reply(chatId, '📝 Todavía no hay registros.');

  const fmt = rows.map((r) => {
    const when = (r.ts || '').replace('T', ' ').slice(0, 16);
    if (r.type === 'geo') {
      return `📍 GPS · ${when}\n   ${r.lat}, ${r.lon}${r.acc ? ` (±${Math.round(r.acc)}m)` : ''}`;
    }
    if (r.type_event === 'created') {
      return `🔧 Creado · ${when}\n   <code>${esc(r.slug)}</code>`;
    }
    const city = (r.geo && r.geo.city) || '-';
    return `👁️ ${esc(r.kind || 'hit')} · ${when}\n   ${esc(city)} · ${esc(deviceLabel(r.device || r.ua))}`;
  }).join('\n\n');

  return reply(chatId, `📝 <b>Últimos registros</b>\n\n${fmt}\n\n<a href="${siteUrl(event)}/panel">Abrir panel</a>`);
}

// /mensajes → historial de enlaces creados.
async function handleMensajes(chatId, event) {
  const keys = await listKeys();
  const rows = (await Promise.all(keys.slice(0, 200).map((k) => readJSON('logs', k)))).filter(Boolean);

  const creados = rows.filter((r) => r.type_event === 'created').slice(0, 8);
  if (!creados.length) return reply(chatId, '📭 Todavía no has creado enlaces.');

  const fmt = creados.map((r, i) =>
    `${i + 1}. ${esc((r.url || '').slice(0, 60))}\n   <code>${esc(r.slug)}</code> · ${esc((r.ts || '').slice(11, 16))}`
  ).join('\n\n');

  return reply(chatId, `💬 <b>Enlaces creados</b>\n\n${fmt}`);
}

exports.handler = async (event) => {
  useBlobs(event);

  if (event.httpMethod === 'GET') {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ok: true,
        hasToken: !!TOKEN(),
        hasChat: !!process.env.TELEGRAM_CHAT_ID,
        menu: MENU
      })
    };
  }
  if (event.httpMethod !== 'POST') return { statusCode: 200, body: 'ok' };

  if (!TOKEN()) {
    console.error('TELEGRAM_BOT_TOKEN no configurado');
    return { statusCode: 200, body: 'sin-token' };
  }

  let update;
  try {
    update = JSON.parse(event.body || '{}');
  } catch {
    return { statusCode: 200, body: 'bad-json' };
  }

  const message = update.message || update.edited_message;
  if (!message || !message.chat) return { statusCode: 200, body: 'ok' };

  const chatId = message.chat.id;
  const text = (message.text || '').trim();

  await ensureMenu();

  if (!text) {
    try { await reply(chatId, '🙂 Por ahora sólo entiendo texto. Envíame /start.'); } catch {}
    return { statusCode: 200, body: 'ok' };
  }

  try {
    const clean = text.replace(/^\/([a-z_]+)@[^\s]+/i, '/$1');
    const [cmdRaw, ...args] = clean.split(/\s+/);
    const cmd = cmdRaw.toLowerCase();
    const url = extractUrl(clean);

    if (cmd === '/start') {
      await reply(chatId, WELCOME, {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📊 Estadísticas', callback_data: 'stats' }, { text: '📍 Última ubicación', callback_data: 'donde' }],
            [{ text: '🌐 Abrir panel', url: `${siteUrl(event)}/panel` }]
          ]
        }
      });
    } else if (cmd === '/ayuda' || cmd === '/help') {
      await reply(chatId, HELP);
    } else if (cmd === '/web' || cmd === '/panel') {
      await reply(chatId, `🌐 <a href="${siteUrl(event)}/panel">Abrir el panel</a>`, {
        disable_web_page_preview: false
      });
    } else if (cmd === '/stats' || cmd === '/estadisticas') {
      await handleStats(chatId, event);
    } else if (cmd === '/donde') {
      await handleDonde(chatId, event);
    } else if (cmd === '/logs') {
      await handleLogs(chatId, event);
    } else if (cmd === '/mensajes') {
      await handleMensajes(chatId, event);
    } else if (cmd === '/id') {
      await reply(chatId, `🆔 Tu chat id: <code>${chatId}</code>`);
    } else if (cmd === '/link' || cmd === '/imagen' || cmd === '/pixel') {
      await handleLink(chatId, cmd === '/link' ? args : [cmd.slice(1), ...args], event);
    } else if (url) {
      const made = await createLink({ url, type: 'link', event });
      await sendLink(chatId, made);
    } else if (cmd.startsWith('/')) {
      await reply(chatId, `🤔 No conozco <code>${esc(cmd)}</code>. Mira /ayuda.`);
    } else {
      await reply(chatId, 'Envíame un enlace y te devuelvo uno clonado.');
    }

    return { statusCode: 200, body: 'ok' };
  } catch (error) {
    console.error('Error en el webhook:', error);
    try { await reply(chatId, `⚠️ Error: <code>${esc(error.message)}</code>`); } catch {}
    return { statusCode: 200, body: 'ok' };
  }
};

module.exports.handler = exports.handler;

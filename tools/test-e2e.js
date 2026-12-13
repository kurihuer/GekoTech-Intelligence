#!/usr/bin/env node
/*
 * Pruebas de humo end-to-end contra tools/dev-server.js
 *   node tools/test-e2e.js
 *   BASE_URL=http://127.0.0.1:8788 node tools/test-e2e.js
 *   DASHBOARD_KEY=secreto node tools/test-e2e.js   (valida la protección)
 */
const BASE = process.env.BASE_URL || 'http://127.0.0.1:8788';
const KEY  = process.env.DASHBOARD_KEY || '';

let pass = 0, fail = 0;
const results = [];

function ok(name, cond, extra = '') {
  if (cond) { pass++; results.push(`  ✓ ${name}`); }
  else { fail++; results.push(`  ✗ ${name}${extra ? ' → ' + extra : ''}`); }
}

async function http(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buf, text: buf.toString('utf8') };
}

const json = (obj, extraHeaders = {}) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...extraHeaders },
  body: JSON.stringify(obj)
});

const keyHeader = KEY ? { 'x-dash-key': KEY } : {};

async function makeLink(type, url) {
  const r = await http('/.netlify/functions/create', json({ url, type }, keyHeader));
  if (r.status !== 200) throw new Error(`create(${type}) = ${r.status} ${r.text}`);
  return JSON.parse(r.text);
}

async function getLogs() {
  const r = await http('/.netlify/functions/logs', { headers: keyHeader });
  if (r.status !== 200) throw new Error(`logs = ${r.status} ${r.text}`);
  return JSON.parse(r.text);
}

(async () => {
  console.log(`\n=== geo-link E2E · ${BASE} ${KEY ? '· con DASHBOARD_KEY' : '· sin clave'} ===\n`);

  // 1. Panel
  {
    const r = await http('/');
    ok('panel responde 200', r.status === 200, `status ${r.status}`);
    ok('panel incluye formulario', r.text.includes('Generar enlace'));
    ok('panel sirve app.js', (await http('/app.js')).status === 200);
    ok('panel sirve styles.css', (await http('/styles.css')).status === 200);
  }

  // 2. Enlace clonado
  let linkSlug;
  {
    const data = await makeLink('link', 'https://example.com/destino?x=1');
    linkSlug = data.slug;
    ok('create(link) devuelve /r/', /\/r\/[a-z0-9]{6}$/.test(data.link), data.link);

    const r = await http(`/r/${data.slug}`);
    ok('GET /r/xxx responde 200 HTML', r.status === 200 && r.text.includes('Cargando contenido'));
    ok('el HTML trae el destino real', r.text.includes('https://example.com/destino?x=1'));
    ok('el HTML trae sendBeacon a log-geo', r.text.includes('/.netlify/functions/log-geo'));
  }

  // 3. Preview bot (WhatsApp) → HTML con etiquetas del destino, sin registrar
  {
    const before = (await getLogs()).length;
    const r = await http(`/r/${linkSlug}`, { headers: { 'user-agent': 'WhatsApp/2.23.1 A' } });
    // Servimos nuestras propias og: copiadas del destino, para que la tarjeta
    // se vea igual pero el dominio mostrado sea el nuestro.
    ok('preview WhatsApp devuelve HTML 200',
      r.status === 200 && r.text.includes('og:title'), `${r.status}`);
    ok('preview apunta al destino real',
      r.text.includes('example.com/destino'), r.text.slice(0, 200));
    ok('preview no redirige (302) al destino',
      r.status !== 302, String(r.status));
    const after = (await getLogs()).length;
    ok('preview no ensucia los registros', after === before, `${before} → ${after}`);
  }

  // 4. Registro del hit
  {
    const logs = await getLogs();
    const hit = logs.find((l) => l.type === 'hit' && l.kind === 'link' && l.slug === linkSlug);
    ok('el hit del enlace quedó registrado', !!hit);
    ok('el hit trae IP', !!hit && typeof hit.ip === 'string' && hit.ip.length > 0, hit && hit.ip);
    ok('el hit trae timestamp ISO', !!hit && !Number.isNaN(Date.parse(hit.ts)));
  }

  // 5. GPS (log-geo)
  {
    const r = await http('/.netlify/functions/log-geo',
      json({ slug: linkSlug, lat: 19.432608, lon: -99.133209, acc: 12.5 }));
    ok('log-geo acepta POST', r.status === 200, `${r.status} ${r.text}`);

    const logs = await getLogs();
    const geo = logs.find((l) => l.type === 'geo' && l.slug === linkSlug);
    ok('la ubicación GPS quedó registrada', !!geo);
    ok('la latitud es correcta', !!geo && Math.abs(geo.lat - 19.432608) < 1e-9, geo && geo.lat);

    const bad = await http('/.netlify/functions/log-geo', json({ slug: 'x' }));
    ok('log-geo ignora payload sin lat/lon', bad.status === 200 && bad.text === 'ignore');
  }

  // 6. Imagen
  {
    const data = await makeLink('image', 'https://picsum.photos/1200/800.jpg');
    ok('create(image) devuelve /i/xxx.jpg', /\/i\/[a-z0-9]{6}\.jpg$/.test(data.link), data.link);

    const r = await http(`/i/${data.slug}`);
    ok('GET /i/xxx.jpg responde HTML', r.status === 200 && r.text.includes('<img src="https://picsum.photos/1200/800.jpg"'));
    ok('la imagen dispara tracking GPS', r.text.includes('navigator.geolocation'));

    const logs = await getLogs();
    ok('la apertura de imagen quedó registrada',
      logs.some((l) => l.type === 'hit' && l.kind === 'image' && l.slug === data.slug));

    const prev = await http(`/i/${data.slug}`, { headers: { 'user-agent': 'TelegramBot (like TwitterBot)' }, redirect: 'manual' });
    ok('preview Telegram redirige a la imagen real', prev.status === 302, String(prev.status));
  }

  // 6b. Datos del equipo y coordenadas por IP
  {
    const data = await makeLink('link', 'https://example.com/device');
    const ua = 'Mozilla/5.0 (Linux; Android 14; SM-A525M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36';
    const r = await http(`/r/${data.slug}`, { headers: { 'user-agent': ua } });
    ok('el HTML trae el script de datos del equipo', r.text.includes('hardwareConcurrency'));

    const logs = await getLogs();
    const hit = logs.find((l) => l.type === 'hit' && l.slug === data.slug);
    ok('el hit trae el equipo parseado', !!hit && hit.device && hit.device.os === 'Android', hit && JSON.stringify(hit.device));
    ok('el equipo detecta el modelo', !!hit && hit.device.model === 'SM-A525M', hit && hit.device.model);
    ok('el equipo detecta el navegador', !!hit && hit.device.browser === 'Chrome', hit && hit.device.browser);
    ok('el equipo detecta que es móvil', !!hit && hit.device.deviceType === 'móvil', hit && hit.device.deviceType);
    ok('el hit guarda ipLat/ipLon para el mapa', !!hit && 'ipLat' in hit && 'ipLon' in hit);

    // El bloque "client" llega aparte, sin GPS.
    const c = await http('/.netlify/functions/log-geo',
      json({ slug: data.slug, client: { tz: 'America/Mexico_City', lang: 'es-MX', screen: '412x915', ua } }));
    ok('log-geo acepta sólo datos de cliente', c.status === 200 && c.text === 'ok', `${c.status} ${c.text}`);

    const logs2 = await getLogs();
    const cl = logs2.find((l) => l.type === 'client' && l.slug === data.slug);
    ok('el bloque de cliente quedó registrado', !!cl);
    ok('el cliente guarda su zona horaria', !!cl && cl.client.tz === 'America/Mexico_City', cl && cl.client.tz);
  }

  // 7. Píxel
  {
    const data = await makeLink('pixel', 'https://example.com/campana');
    ok('create(pixel) devuelve /px/xxx.gif', /\/px\/[a-z0-9]{6}\.gif$/.test(data.link), data.link);

    const r = await http(`/px/${data.slug}`);
    ok('píxel devuelve image/gif', r.status === 200 && (r.headers.get('content-type') || '').startsWith('image/gif'));
    ok('píxel es un GIF válido (GIF89a)', r.buf.subarray(0, 6).toString('latin1') === 'GIF89a');

    const logs = await getLogs();
    ok('el píxel quedó registrado', logs.some((l) => l.type === 'pixel' && l.slug === data.slug));
  }

  // 8. Validaciones
  {
    const bad = await http('/.netlify/functions/create', json({ url: 'no-es-url', type: 'link' }, keyHeader));
    ok('create rechaza URL inválida con 400', bad.status === 400, String(bad.status));

    const r404 = await http('/r/noexiste');
    ok('slug inexistente responde 404', r404.status === 404, String(r404.status));

    const rNoSlug = await http('/.netlify/functions/track');
    ok('track sin slug responde 400', rNoSlug.status === 400, String(rNoSlug.status));

    const g404 = await http('/.netlify/functions/track-image?slug=nada.jpg');
    ok('imagen inexistente responde 404', g404.status === 404, String(g404.status));
  }

  // 9. Protección con DASHBOARD_KEY
  {
    if (KEY) {
      const r = await http('/.netlify/functions/create', json({ url: 'https://a.com', type: 'link' }));
      ok('create sin clave responde 401', r.status === 401, String(r.status));

      const l = await http('/.netlify/functions/logs');
      ok('logs sin clave responde 401', l.status === 401, String(l.status));

      const okReq = await http('/.netlify/functions/logs', { headers: keyHeader });
      ok('logs con clave responde 200', okReq.status === 200, String(okReq.status));
    } else {
      results.push('  · (sin DASHBOARD_KEY: se omite la prueba de 401)');
    }
  }

  // 10. Webhook de Telegram (sin token debe ser inofensivo)
  {
    const r = await http('/.netlify/functions/telegram-webhook',
      json({ message: { text: 'hola', chat: { id: 1 } }, update_id: 1 }));
    ok('webhook tolera POST sin token', r.status === 200, `${r.status} ${r.text}`);
    const g = await http('/.netlify/functions/telegram-webhook');
    ok('webhook responde a GET', g.status === 200);
  }

  console.log(results.join('\n'));
  console.log(`\n${fail === 0 ? '✅ TODO OK' : '❌ HAY FALLOS'} · ${pass} pasaron, ${fail} fallaron\n`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
  console.log(results.join('\n'));
  console.error('\n💥 Excepción en la suite:', e.message, '\n');
  process.exit(1);
});

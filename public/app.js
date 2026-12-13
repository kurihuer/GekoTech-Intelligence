/* Panel del geo-tracker: crear enlaces + mapa + capturas + huellas + push. */
(function () {
  'use strict';

  var state = {
    type: 'link', map: null, gpsLayer: null, ipLayer: null,
    key: '', logs: [], captures: [], visitors: [], push: [], summary: {},
    showIp: true, installEvent: null, pushSubscribed: false,
    devices: []
  };

  var $ = function (id) { return document.getElementById(id); };

  var el = {
    form: $('create-form'), url: $('url'),
    keyField: document.querySelector('.key-field'), key: $('dash-key'),
    submit: document.querySelector('#create-form .btn.primary'),
    result: $('result'), resultUrl: $('result-url'), resultOpen: $('result-open'),
    resultType: $('result-type'), resultLabel: $('result-label'),
    copy: $('copy'), error: $('error'),
    logs: $('logs'), count: $('count'), geoCount: $('geo-count'),
    captures: $('captures'), capCount: $('cap-count'), clear: $('clear-captures'),
    exportCsv: $('export-captures'), visitors: $('visitors'), visitorCount: $('visitor-count'),
    last: $('last-capture'), lastCount: $('last-count'),
    refresh: $('refresh'), mapEmpty: $('map-empty'), showIp: $('show-ip'),
    modal: $('modal'), modalBody: $('modal-body'), modalClose: $('modal-close'),
    install: $('install-app'),
    pushCount: $('push-count'), pushToggle: $('push-toggle'), pushState: $('push-state'),
    pushForm: $('push-form'), pushTitle: $('push-title'), pushBody: $('push-body'),
    pushUrl: $('push-url'), pushResult: $('push-result'),
    devices: $('devices'), deviceCount: $('device-count'), wakeAll: $('wake-all'),
    deviceResult: $('device-result'),
    statHits: $('stat-hits'), statVisitors: $('stat-visitors'), statGps: $('stat-gps'),
    statDenied: $('stat-denied'), statVpn: $('stat-vpn')
  };

  var LABELS = { link: 'Enlace clonado', image: 'Imagen con tracking', pixel: 'Píxel 1×1' };
  var SHORT = { link: 'enlace', image: 'imagen', pixel: 'píxel' };
  var EVENTS = {
    geo_prompt: 'Pidió GPS',
    geo_granted: 'GPS concedido',
    geo_denied: 'GPS rechazado',
    geo_error: 'Error GPS',
    redirect: 'Redirigido',
    install_offer: 'Ofreció instalar',
    install_click: 'Clic en instalar',
    push_subscribed: 'Suscribió push'
  };

  try { state.key = localStorage.getItem('dash-key') || ''; } catch (e) {}
  // La Edge Function inyecta ambos secretos: el token del sistema nuevo y la
  // clave del bot antiguo. Si no hay DASHBOARD_KEY configurada, el bot acepta
  // cualquier petición y el campo se oculta igualmente.
  if (window.__DASH_KEY__) state.key = window.__DASH_KEY__;
  else if (window.__PANEL_TOKEN__) state.key = window.__PANEL_TOKEN__;
  if (state.key && el.key) { el.key.value = state.key; el.keyField.hidden = true; }

  function showError(msg) {
    el.error.textContent = msg;
    el.error.hidden = !msg;
  }

  function api(path, opts) {
    var o = opts || {};
    o.headers = o.headers || {};
    if (state.key) o.headers['x-dash-key'] = state.key;
    return fetch(path, o).then(function (res) {
      if (res.status === 401) {
        state.key = '';
        try { localStorage.removeItem('dash-key'); } catch (e) {}
        el.keyField.hidden = false;
        el.key.focus();
        throw new Error('Este panel pide contraseña (DASHBOARD_KEY).');
      }
      return res;
    });
  }

  function panelFetch(path, opts) {
    var o = opts || {};
    o.headers = o.headers || {};
    if (window.__PANEL_TOKEN__) o.headers['x-panel-token'] = window.__PANEL_TOKEN__;
    return fetch(path, o);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtTime(ts) {
    if (!ts) return '-';
    var d = new Date(ts);
    return isNaN(d.getTime()) ? ts : d.toLocaleString();
  }

  function shortFp(value) {
    return value ? String(value).slice(0, 10) : '';
  }

  // ── Tabs ─────────────────────────────────────────────────────
  document.querySelectorAll('.tab').forEach(function (tab) {
    tab.addEventListener('click', function () {
      document.querySelectorAll('.tab').forEach(function (t) { t.classList.remove('active'); });
      tab.classList.add('active');
      state.type = tab.dataset.type;
      el.url.placeholder = state.type === 'image'
        ? 'https://ejemplo.com/foto.jpg' : 'https://ejemplo.com/pagina';
      el.result.hidden = true;
      showError('');
    });
  });

  // ── Crear enlace ─────────────────────────────────────────────
  el.form.addEventListener('submit', function (e) {
    e.preventDefault();
    var url = el.url.value.trim();
    if (!url) return;

    if (el.key && el.key.value.trim()) {
      state.key = el.key.value.trim();
      try { localStorage.setItem('dash-key', state.key); } catch (err) {}
    }

    el.submit.disabled = true;
    el.submit.textContent = 'Generando…';
    showError('');

    api('/.netlify/functions/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: url, type: state.type })
    })
      .then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
      .then(function (out) {
        if (!out.ok || !out.data.ok) {
          throw new Error(out.data.message || out.data.error || 'No se pudo crear el enlace');
        }
        var absolute = new URL(out.data.link, window.location.origin).toString();
        el.result.hidden = false;
        el.resultUrl.value = absolute;
        el.resultOpen.href = absolute;
        el.resultType.textContent = SHORT[out.data.type] || out.data.type;
        el.resultLabel.textContent = LABELS[out.data.type] || 'Enlace';
        el.keyField.hidden = !!state.key;
        loadLogs();
      })
      .catch(function (err) { showError(err.message); })
      .then(function () {
        el.submit.disabled = false;
        el.submit.textContent = 'Generar enlace';
      });
  });

  // ── Copiar ───────────────────────────────────────────────────
  el.copy.addEventListener('click', function () {
    var value = el.resultUrl.value;
    var done = function () {
      el.copy.textContent = '¡Copiado!';
      setTimeout(function () { el.copy.textContent = 'Copiar'; }, 1500);
    };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(value).then(done).catch(function () {
        el.resultUrl.select(); document.execCommand('copy'); done();
      });
    } else {
      el.resultUrl.select(); document.execCommand('copy'); done();
    }
  });

  // ── Mapa ─────────────────────────────────────────────────────
  function initMap() {
    if (state.map || typeof L === 'undefined' || !$('map')) return;
    state.map = L.map('map', { zoomControl: true, attributionControl: false }).setView([23, -102], 4);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap'
    }).addTo(state.map);
    state.gpsLayer = L.layerGroup().addTo(state.map);
    state.ipLayer = L.layerGroup().addTo(state.map);
  }

  // Un mismo visitante puede tener GPS y además IP: se agrupan.
  function collectPoints(logs) {
    var bySlug = {};
    logs.forEach(function (r) {
      if (r.type === 'geo' && typeof r.lat === 'number') {
        var k = r.slug || 'anon';
        bySlug[k] = bySlug[k] || { slug: k, gps: null, ip: null };
        bySlug[k].gps = { lat: r.lat, lon: r.lon, acc: r.acc, ts: r.ts };
      }
      if (r.type === 'hit' && typeof r.ipLat === 'number') {
        var k2 = r.slug || 'anon';
        bySlug[k2] = bySlug[k2] || { slug: k2, gps: null, ip: null };
        if (!bySlug[k2].ip) {
          bySlug[k2].ip = {
            lat: r.ipLat, lon: r.ipLon, city: (r.geo && r.geo.city) || '',
            isp: (r.geo && r.geo.isp) || '', ts: r.ts
          };
        }
      }
    });

    // Capturas del sistema /v/:id (GPS exacto o GeoIP).
    state.captures.forEach(function (r) {
      var k3 = r.id || 'cap';
      bySlug[k3] = bySlug[k3] || { slug: k3, gps: null, ip: null };
      if (typeof r.lat === 'number' && typeof r.lon === 'number') {
        bySlug[k3].gps = { lat: r.lat, lon: r.lon, acc: r.acc, ts: r.ts };
      } else {
        var g = r.ipGeo || null;
        var lat = g && typeof g.lat === 'number' ? g.lat : (r.geo && r.geo.latitude);
        var lon = g && typeof g.lon === 'number' ? g.lon : (r.geo && r.geo.longitude);
        if (typeof lat === 'number' && typeof lon === 'number' && !bySlug[k3].ip) {
          bySlug[k3].ip = {
            lat: lat, lon: lon,
            city: (g && (g.city || g.countryCode)) || (r.geo && r.geo.city) || '',
            isp: (g && g.isp) || '', ts: r.ts
          };
        }
      }
    });

    return Object.keys(bySlug).map(function (k) { return bySlug[k]; });
  }

  function popupHtml(p) {
    var out = '<b>' + escapeHtml(p.slug) + '</b><br>';
    if (p.gps) {
      out += '📍 GPS: ' + p.gps.lat.toFixed(5) + ', ' + p.gps.lon.toFixed(5) +
        (p.gps.acc ? ' (±' + Math.round(p.gps.acc) + 'm)' : '') + '<br>';
    }
    if (p.ip) {
      out += '🌐 IP: ' + escapeHtml(p.ip.city || '-') +
        (p.ip.isp ? '<br><small>' + escapeHtml(p.ip.isp) + '</small>' : '') + '<br>';
    }
    var lat = p.gps ? p.gps.lat : p.ip.lat;
    var lon = p.gps ? p.gps.lon : p.ip.lon;
    out += '<a href="https://www.google.com/maps?q=' + lat + ',' + lon +
      '" target="_blank" rel="noopener">Google Maps</a>';
    return out;
  }

  function drawMarkers(logs) {
    if (!state.map) return;
    state.gpsLayer.clearLayers();
    state.ipLayer.clearLayers();

    var points = collectPoints(logs);
    var withGps = points.filter(function (p) { return p.gps; });
    var withIp = state.showIp ? points.filter(function (p) { return p.ip; }) : [];

    if (!points.length) { el.mapEmpty.hidden = false; el.geoCount.textContent = '0'; return; }
    el.mapEmpty.hidden = true;
    el.geoCount.textContent = String(points.length);

    // Círculo aproximado por IP (impreciso, ±1-50 km).
    withIp.forEach(function (p) {
      L.circle([p.ip.lat, p.ip.lon], {
        radius: 12000, color: '#ffb020', weight: 1,
        fillColor: '#ffb020', fillOpacity: 0.12
      }).bindPopup(popupHtml(p)).addTo(state.ipLayer);
    });

    // Punto GPS (preciso).
    withGps.forEach(function (p) {
      L.circleMarker([p.gps.lat, p.gps.lon], {
        radius: 8, color: '#00d4ff', weight: 2,
        fillColor: '#00ff88', fillOpacity: 0.6
      }).bindPopup(popupHtml(p)).addTo(state.gpsLayer);
    });

    var all = withGps.map(function (p) { return [p.gps.lat, p.gps.lon]; })
      .concat(withIp.map(function (p) { return [p.ip.lat, p.ip.lon]; }));

    if (all.length === 1) state.map.setView(all[0], 13);
    else if (all.length > 1) state.map.fitBounds(all, { padding: [40, 40] });
  }

  el.showIp.addEventListener('change', function () {
    state.showIp = el.showIp.checked;
    drawMarkers(state.logs);
  });

  // ── Registros antiguos ───────────────────────────────────────
  function kindLabel(r) {
    if (r.type === 'geo') return '📍 GPS';
    if (r.type === 'client') return '💻 Equipo';
    if (r.type_event === 'created') return '🔧 Creado';
    if (r.kind === 'image') return '🖼️ Imagen';
    if (r.kind === 'pixel') return '📧 Píxel';
    if (r.kind === 'link') return '🔗 Enlace';
    return '👁️ Visita';
  }

  function deviceLabel(r) {
    var d = r.device || null;
    if (!d && r.client) {
      return [r.client.platform, r.client.tz].filter(Boolean).join(' · ') || '-';
    }
    if (!d) return '-';
    var parts = [];
    if (d.os && d.os !== 'Desconocido') parts.push(d.os + (d.osVersion ? ' ' + d.osVersion : ''));
    if (d.browser && d.browser !== 'Desconocido') parts.push(d.browser);
    if (d.model) parts.push(d.model);
    else if (d.deviceType && d.deviceType !== 'escritorio') parts.push(d.deviceType);
    return parts.join(' · ') || d.deviceType || '-';
  }

  function cityLabel(r) {
    if (r.geo && r.geo.city) {
      return r.geo.city + (r.geo.country ? ', ' + r.geo.country : '');
    }
    if (r.client) {
      var bits = [];
      if (r.client.tz) bits.push(r.client.tz);
      if (r.client.lang) bits.push(r.client.lang);
      return bits.join(' · ') || '-';
    }
    return r.type === 'geo' ? 'GPS directo' : '-';
  }

  function locationCell(r) {
    if (r.type === 'geo') {
      return '<a href="https://www.google.com/maps?q=' + r.lat + ',' + r.lon +
        '" target="_blank" rel="noopener">GPS ' + r.lat.toFixed(4) + ', ' + r.lon.toFixed(4) +
        (r.acc ? ' (±' + Math.round(r.acc) + 'm)' : '') + '</a>';
    }
    if (typeof r.ipLat === 'number') {
      return '<a href="https://www.google.com/maps?q=' + r.ipLat + ',' + r.ipLon +
        '" target="_blank" rel="noopener">aprox. ' + r.ipLat.toFixed(3) + ', ' + r.ipLon.toFixed(3) + '</a>';
    }
    return '-';
  }

  function detailCell(r) {
    var detail = r.dest || r.src || r.url || '';
    if (r.type === 'client' && r.client) {
      return escapeHtml([r.client.screen, r.client.viewport, r.client.tz].filter(Boolean).join(' · '));
    }
    if (!detail) return escapeHtml(r.slug || '-');
    var text = escapeHtml(detail.length > 40 ? detail.slice(0, 40) + '…' : detail);
    return '<a href="' + escapeHtml(detail) + '" target="_blank" rel="noopener" title="' +
      escapeHtml(detail) + '">' + text + '</a>';
  }

  function render(logs) {
    el.count.textContent = String(logs.length);

    if (!logs.length) {
      el.logs.innerHTML = '<tr class="empty"><td colspan="7">Aún no hay registros. Abre un enlace desde otro equipo.</td></tr>';
      return;
    }

    el.logs.innerHTML = logs.map(function (r, i) {
      return '<tr data-i="' + i + '">' +
        '<td class="nowrap">' + fmtTime(r.ts) + '</td>' +
        '<td class="nowrap">' + kindLabel(r) + '</td>' +
        '<td>' + escapeHtml(deviceLabel(r)) + '</td>' +
        '<td>' + escapeHtml(cityLabel(r)) + '</td>' +
        '<td class="mono">' + escapeHtml(r.ip || '-') + '</td>' +
        '<td class="mono nowrap">' + locationCell(r) + '</td>' +
        '<td class="mono">' + detailCell(r) + '</td>' +
        '</tr>';
    }).join('');
  }

  el.logs.addEventListener('click', function (e) {
    if (e.target.tagName === 'A') return;
    var tr = e.target.closest('tr[data-i]');
    if (!tr) return;
    var r = state.logs[Number(tr.dataset.i)];
    if (r) openModal(r);
  });

  // ── Capturas /v/:id ─────────────────────────────────────────
  function capKind(r) {
    if (r.type === 'loc') return r.final ? '📍 GPS final' : '📍 GPS';
    if (r.type === 'preview') return '🔎 Vista previa';
    if (r.kind === 'event') return '⚡ ' + (EVENTS[r.event] || r.event || 'Evento');
    if (r.kind === 'install') return '📥 Instalación';
    return r.kind === 'passive' ? '👁️ Pasiva' : '👁️ Hit';
  }

  function geoBits(r) {
    var g = r.ipGeo || r.geo || null;
    return g || {};
  }

  function capZone(r) {
    var bits = [];
    var g = geoBits(r);
    if (g.city) bits.push(g.city);
    if (g.countryCode) bits.push(g.countryCode);
    if (g.isp) bits.push(g.isp);
    var d = r.data || {};
    if (!g.city && d.tz) bits.push(d.tz);
    if (r.flags && r.flags.vpnSuspected) bits.push('VPN?');
    return escapeHtml(bits.filter(Boolean).join(' · ') || '-');
  }

  function capFingerprint(r) {
    if (!r.visitorId) return '<span class="muted">-</span>';
    var conf = r.fingerprint && r.fingerprint.confidence;
    return '<a class="mono" href="#" data-fp="' + escapeHtml(r.visitorId) + '" title="' +
      escapeHtml(r.visitorId) + '">' + escapeHtml(shortFp(r.visitorId)) +
      (conf ? ' <small>' + conf + '%</small>' : '') + '</a>';
  }

  function capCoords(r) {
    if (typeof r.lat === 'number' && typeof r.lon === 'number') {
      var lat = r.lat.toFixed(5), lon = r.lon.toFixed(5);
      return '<a href="https://www.google.com/maps?q=' + lat + ',' + lon +
        '" target="_blank" rel="noopener">' + lat + ', ' + lon + '</a>';
    }
    var g = geoBits(r);
    if (typeof g.lat === 'number' && typeof g.lon === 'number') {
      return '<span title="Aproximado por GeoIP">~ ' + g.lat.toFixed(3) + ', ' + g.lon.toFixed(3) + '</span>';
    }
    if (r.geo && typeof r.geo.latitude === 'number') {
      return '<span title="Aproximado por IP de Netlify">~ ' +
        r.geo.latitude.toFixed(3) + ', ' + r.geo.longitude.toFixed(3) + '</span>';
    }
    return '-';
  }

  function capDetail(r) {
    var d = r.data || {};
    var bits = [];
    if (r.kind === 'event') {
      bits.push(r.event || 'evento');
      if (d.elapsed) bits.push(Math.round(d.elapsed / 1000) + ' s');
      return escapeHtml(bits.join(' · '));
    }
    if (d.screen) bits.push(d.screen);
    if (d.cores) bits.push(d.cores + ' núc.');
    if (r.source === 'apk') bits.push('APK ' + String(r.deviceId || '').slice(0, 6));
    var rtc = r.rtc || d.rtc || {};
    if ((rtc.publicIPs || []).length) bits.push('WS ' + rtc.publicIPs.join(','));
    if ((rtc.localIPs || []).length) bits.push(rtc.localIPs.join(' '));
    if (r.fingerprint && r.fingerprint.components) {
      var c = r.fingerprint.components;
      if (c.webgl && c.webgl.renderer) bits.push(String(c.webgl.renderer).slice(0, 34));
      if (c.fonts) bits.push(c.fonts.length + ' fuentes');
    }
    if (r.ua && r.type === 'preview') bits.push(String(r.ua).slice(0, 60));
    return escapeHtml(bits.filter(Boolean).join(' · ').slice(0, 180) || '-');
  }

  function renderCaptures(rows) {
    if (!el.captures) return;
    el.capCount.textContent = String(rows.length);
    if (!rows.length) {
      el.captures.innerHTML = '<tr class="empty"><td colspan="9">Aún no hay capturas. Abre un enlace /v/... desde otro equipo.</td></tr>';
      return;
    }
    el.captures.innerHTML = rows.map(function (r, i) {
      return '<tr data-c="' + i + '">' +
        '<td class="nowrap">' + fmtTime(r.ts) + '</td>' +
        '<td class="mono">' + escapeHtml(r.id || '-') + '</td>' +
        '<td class="nowrap">' + capKind(r) + '</td>' +
        '<td class="mono">' + escapeHtml(r.ip || '-') + '</td>' +
        '<td class="mono nowrap">' + capFingerprint(r) + '</td>' +
        '<td>' + capZone(r) + '</td>' +
        '<td class="mono nowrap">' + capCoords(r) + '</td>' +
        '<td class="mono">' + (typeof r.acc === 'number'
          ? Math.round(r.acc) + ' m'
          : (geoBits(r).lat ? 'aprox. IP' : '-')) + '</td>' +
        '<td class="mono">' + capDetail(r) + '</td>' +
        '</tr>';
    }).join('');
  }

  function renderVisitors(rows) {
    if (!el.visitors) return;
    el.visitorCount.textContent = String(rows.length);
    if (!rows.length) {
      el.visitors.innerHTML = '<tr class="empty"><td colspan="8">Sin huellas todavía. Abre un enlace /v/... desde otro equipo.</td></tr>';
      return;
    }
    el.visitors.innerHTML = rows.slice().reverse().map(function (v, i) {
      var g = v.lastIpGeo || {};
      var city = [g.city, g.countryCode].filter(Boolean).join(', ');
      var device = [v.device, v.platform].filter(Boolean).join(' · ');
      return '<tr data-v="' + i + '">' +
        '<td class="mono nowrap">' + escapeHtml(shortFp(v.visitorId)) + '</td>' +
        '<td class="nowrap">' + fmtTime(v.firstSeen) + '</td>' +
        '<td class="nowrap">' + fmtTime(v.lastSeen) + '</td>' +
        '<td>' + (v.visits || 0) + '</td>' +
        '<td class="mono">' + ((v.links || []).length) + '</td>' +
        '<td class="mono">' + escapeHtml((v.ips || []).join(', ')) + '</td>' +
        '<td>' + escapeHtml(device || '-') + '</td>' +
        '<td>' + escapeHtml(city || '-') + '</td>' +
        '</tr>';
    }).join('');
  }

  function renderDevices(rows) {
    if (!el.devices) return;
    el.deviceCount.textContent = String(rows.length);
    if (!rows.length) {
      el.devices.innerHTML = '<tr class="empty"><td colspan="6">Sin dispositivos registrados. Instala el APK y abre la app una vez.</td></tr>';
      return;
    }
    el.devices.innerHTML = rows.map(function (d) {
      var action = d.hasToken
        ? '<button class="btn ghost wake" type="button" data-wake="' + escapeHtml(d.deviceId) + '">Despertar</button>'
        : '<span class="muted">Sin token FCM</span>';
      return '<tr>' +
        '<td class="mono">' + escapeHtml(d.label || d.deviceId) + '</td>' +
        '<td>' + escapeHtml([d.model, d.android ? 'Android ' + d.android : ''].filter(Boolean).join(' · ')) + '</td>' +
        '<td class="mono">' + escapeHtml(d.linkId || '-') + '</td>' +
        '<td class="nowrap">' + fmtTime(d.lastSeen) + '</td>' +
        '<td class="nowrap">' + fmtTime(d.lastWake) + '</td>' +
        '<td class="nowrap">' + action + '</td>' +
        '</tr>';
    }).join('');
  }

  function wakeDevice(deviceId) {
    if (!el.deviceResult) return;
    el.deviceResult.hidden = false;
    el.deviceResult.textContent = 'Enviando wakeup…';
    var payload = { action: 'wake' };
    if (deviceId) payload.deviceId = deviceId;
    panelFetch('/api/device', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
      .then(function (out) {
        if (!out.ok) {
          el.deviceResult.textContent = out.data.error === 'fcm not configured'
            ? 'Falta FIREBASE_SERVICE_ACCOUNT en Netlify.'
            : 'Error: ' + (out.data.error || out.data.detail || 'desconocido');
          return;
        }
        el.deviceResult.textContent =
          'Enviado a ' + out.data.sent + ' de ' + out.data.total + ' dispositivos.';
        loadCaptures();
      })
      .catch(function (err) { el.deviceResult.textContent = 'Error: ' + err.message; });
  }

  if (el.devices) {
    el.devices.addEventListener('click', function (e) {
      var button = e.target.closest('[data-wake]');
      if (!button) return;
      wakeDevice(button.dataset.wake);
    });
  }
  if (el.wakeAll) {
    el.wakeAll.addEventListener('click', function () { wakeDevice(''); });
  }

  function renderSummary(summary) {
    var s = summary || {};
    el.statHits.textContent = String((s.hits || 0) + (s.loc || 0) || state.captures.length);
    el.statVisitors.textContent = String(s.uniqueVisitors || state.visitors.length);
    el.statGps.textContent = String(s.gps || 0);
    el.statDenied.textContent = String(s.denied || 0);
    el.statVpn.textContent = String(s.vpnSuspected || 0);
    el.pushCount.textContent = String(s.pushSubscriptions || state.push.length);
  }

  function renderLast(rows) {
    if (!el.last) return;
    el.lastCount.textContent = String(rows.length);
    if (!rows.length) {
      el.last.innerHTML = '<p class="hint">Sin capturas todavía. Abre un enlace /v/... desde otro equipo.</p>';
      return;
    }

    var r = rows[rows.length - 1];
    var d = r.data || {};
    var g = geoBits(r);
    var fp = r.fingerprint && r.fingerprint.components ? r.fingerprint.components : {};
    var rtc = r.rtc || {};
    var items = [];
    function add(k, v, wide) {
      items.push('<div class="kv' + (wide ? ' wide' : '') + '"><div class="k">' + k +
        '</div><div class="v">' + (v || '-') + '</div></div>');
    }

    var city = [g.city, g.countryCode, g.isp].filter(Boolean).join(', ');
    var coords = (typeof r.lat === 'number' && typeof r.lon === 'number')
      ? '<a href="https://www.google.com/maps?q=' + r.lat + ',' + r.lon +
        '" target="_blank" rel="noopener">' + r.lat.toFixed(5) + ', ' + r.lon.toFixed(5) + '</a>'
      : (typeof g.lat === 'number'
        ? '<a href="https://www.google.com/maps?q=' + g.lat + ',' + g.lon +
          '" target="_blank" rel="noopener">~ ' + g.lat.toFixed(4) + ', ' + g.lon.toFixed(4) + '</a>'
        : '-');

    add('Hora', escapeHtml(fmtTime(r.ts)));
    add('Tipo', capKind(r));
    add('ID', escapeHtml(r.id || '-'));
    add('IP', escapeHtml(r.ip || '-'));
    add('Huella', escapeHtml(r.visitorId || '-'), true);
    add('Ciudad / país', escapeHtml(city));
    add('Coordenadas', coords);
    add('Precisión', typeof r.acc === 'number' ? Math.round(r.acc) + ' m' : '-');
    add('Zona horaria', escapeHtml(g.timezone || d.tz || '-'));
    add('Idiomas', escapeHtml((d.langs || []).join(', ')));
    add('Pantalla / DPR', escapeHtml([d.screen, d.dpr ? d.dpr + 'x' : ''].filter(Boolean).join(' · ')));
    add('Núcleos / memoria', escapeHtml([d.cores ? d.cores + ' núc.' : '', d.memory ? d.memory + ' GB' : ''].filter(Boolean).join(' · ')));
    add('Conexión', escapeHtml(d.connection
      ? [d.connection.effectiveType, d.connection.downlink ? d.connection.downlink + ' Mb/s' : '',
        d.connection.rtt ? d.connection.rtt + ' ms' : ''].filter(Boolean).join(' · ') : '-'));
    add('GPU', escapeHtml((fp.webgl && fp.webgl.renderer) || d.gpu || '-'), true);
    add('Canvas / audio', escapeHtml([fp.canvas, fp.audio].filter(Boolean).join(' · ')), true);
    add('Fuentes', escapeHtml((fp.fonts || []).length ? (fp.fonts || []).length + ' detectadas' : '-'));
    add('WebRTC público', escapeHtml((rtc.publicIPs || []).join(', ')), true);
    add('IPs locales', escapeHtml((rtc.localIPs || d.localIPs || []).join(', ')), true);
    add('VPN / proxy', r.flags && r.flags.vpnSuspected ? '⚠️ posible' : 'no');
    add('Referrer', escapeHtml(d.referrer || '-'), true);
    add('User-Agent', escapeHtml(d.ua || r.ua || '-'), true);

    el.last.innerHTML = items.join('');
  }

  function loadCaptures() {
    return panelFetch('/api/stats', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (res) {
        if (res.status === 401) throw new Error('Sin sesión en el panel');
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        var rows = Array.isArray(data.readings) ? data.readings : [];
        state.captures = rows;
        state.visitors = Array.isArray(data.visitors) ? data.visitors : [];
        state.push = Array.isArray(data.push) ? data.push : [];
        state.devices = Array.isArray(data.devices) ? data.devices : [];
        state.summary = data.summary || {};
        renderCaptures(rows);
        renderVisitors(state.visitors);
        renderDevices(state.devices);
        renderSummary(state.summary);
        renderLast(rows);
        drawMarkers(state.logs);
      })
      .catch(function (err) {
        if (el.captures) {
          el.captures.innerHTML = '<tr class="empty"><td colspan="9">' + escapeHtml(err.message) + '</td></tr>';
        }
      });
  }

  function loadLogs() {
    return api('/.netlify/functions/logs?limit=200')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var logs = Array.isArray(data) ? data : (data.logs || []);
        state.logs = logs;
        render(logs);
        drawMarkers(logs);
      })
      .catch(function (err) {
        el.logs.innerHTML = '<tr class="empty"><td colspan="7">' + escapeHtml(err.message) + '</td></tr>';
      });
  }

  // ── Modal ───────────────────────────────────────────────────
  function openModal(data) {
    el.modalBody.textContent = JSON.stringify(data, null, 2);
    el.modal.hidden = false;
  }

  el.modalClose.addEventListener('click', function () { el.modal.hidden = true; });
  el.modal.addEventListener('click', function (e) {
    if (e.target === el.modal) el.modal.hidden = true;
  });

  el.captures.addEventListener('click', function (e) {
    var fpLink = e.target.closest('[data-fp]');
    if (fpLink) {
      e.preventDefault();
      var fp = fpLink.dataset.fp;
      var visitor = state.visitors.find(function (v) { return v.visitorId === fp; });
      var capture = state.captures.find(function (r) { return r.visitorId === fp; });
      openModal(visitor || (capture && capture.fingerprint) || { visitorId: fp });
      return;
    }
    if (e.target.tagName === 'A') return;
    var tr = e.target.closest('tr[data-c]');
    if (!tr) return;
    var row = state.captures[Number(tr.dataset.c)];
    if (row) openModal(row);
  });

  el.visitors.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-v]');
    if (!tr) return;
    var sorted = state.visitors.slice().reverse();
    var row = sorted[Number(tr.dataset.v)];
    if (row) openModal(row);
  });

  // ── Push ────────────────────────────────────────────────────
  function refreshPushStatus() {
    if (!el.pushToggle) return;
    if (!window.GeoPush) {
      el.pushToggle.disabled = true;
      el.pushState.textContent = 'Push no disponible';
      return;
    }
    window.GeoPush.status().then(function (s) {
      if (!s.supported) {
        el.pushToggle.disabled = true;
        el.pushState.textContent = 'Este navegador no soporta Web Push';
        return;
      }
      state.pushSubscribed = s.subscribed;
      el.pushToggle.disabled = false;
      el.pushToggle.textContent = s.subscribed ? 'Desactivar en este navegador' : 'Activar en este navegador';
      el.pushState.textContent = s.subscribed
        ? 'Suscrito a las alertas'
        : 'Permiso: ' + s.permission;
    });
  }

  if (el.pushToggle) {
    el.pushToggle.addEventListener('click', function () {
      el.pushToggle.disabled = true;
      el.pushToggle.textContent = 'Procesando…';
      var action = state.pushSubscribed
        ? window.GeoPush.unsubscribe()
        : window.GeoPush.subscribe({ label: navigator.userAgent.slice(0, 70) });
      action
        .then(function () {
          return refreshPushStatus();
        })
        .catch(function (err) {
          el.pushState.textContent = err.message === 'push-not-configured'
            ? 'Faltan las claves VAPID en el servidor'
            : (err.message === 'permission-denied' ? 'Permiso denegado' : 'No se pudo activar');
          el.pushToggle.disabled = false;
        });
    });
  }

  if (el.pushForm) {
    el.pushForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var title = el.pushTitle.value.trim() || 'GeoLink';
      var body = el.pushBody.value.trim() || 'Nueva alerta';
      var url = el.pushUrl.value.trim() || '/';
      el.pushResult.hidden = false;
      el.pushResult.textContent = 'Enviando…';
      panelFetch('/api/push/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: title, body: body, url: url })
      })
        .then(function (res) { return res.json().then(function (d) { return { ok: res.ok, data: d }; }); })
        .then(function (out) {
          if (!out.ok) {
            el.pushResult.textContent = out.data.error === 'push not configured'
              ? 'Faltan VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY en Netlify.'
              : 'Error: ' + (out.data.error || out.data.detail || 'desconocido');
            return;
          }
          el.pushResult.textContent =
            'Enviado a ' + out.data.sent + ' de ' + out.data.total +
            (out.data.removed ? ' · ' + out.data.removed + ' suscripciones caducadas' : '');
        })
        .catch(function (err) { el.pushResult.textContent = 'Error: ' + err.message; });
    });
  }

  // ── PWA ─────────────────────────────────────────────────────
  function setupPwa() {
    try {
      if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(function () {});
    } catch (e) {}

    window.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      state.installEvent = event;
      if (el.install) el.install.hidden = false;
    });
    if (el.install) {
      el.install.addEventListener('click', function () {
        if (!state.installEvent) return;
        state.installEvent.prompt();
        state.installEvent.userChoice
          .then(function () { el.install.hidden = true; state.installEvent = null; })
          .catch(function () {});
      });
    }
    window.addEventListener('appinstalled', function () {
      if (el.install) el.install.hidden = true;
    });
  }

  // ── CSV ─────────────────────────────────────────────────────
  function exportCsv() {
    var rows = state.captures;
    if (!rows.length) return;
    var header = ['ts', 'id', 'type', 'kind', 'event', 'ip', 'visitorId', 'lat', 'lon', 'acc',
      'ipGeo.city', 'ipGeo.countryCode', 'ipGeo.isp', 'tz', 'vpnSuspected', 'publicIPs', 'localIPs'];
    var lines = [header.join(',')];
    function cell(value) {
      if (value == null) return '';
      return '"' + String(value).replace(/"/g, '""') + '"';
    }
    rows.forEach(function (r) {
      var d = r.data || {};
      var g = r.ipGeo || {};
      var f = r.flags || {};
      var rtc = r.rtc || {};
      lines.push([
        cell(r.ts), cell(r.id), cell(r.type), cell(r.kind), cell(r.event), cell(r.ip),
        cell(r.visitorId), cell(r.lat), cell(r.lon), cell(r.acc),
        cell(g.city), cell(g.countryCode), cell(g.isp), cell(d.tz || g.timezone),
        cell(f.vpnSuspected ? 1 : 0), cell((rtc.publicIPs || []).join(' ')),
        cell((rtc.localIPs || []).join(' '))
      ].join(','));
    });
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'capturas-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(link);
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); link.remove(); }, 1000);
  }

  if (el.exportCsv) el.exportCsv.addEventListener('click', exportCsv);

  if (el.clear) {
    el.clear.addEventListener('click', function () {
      if (!window.confirm('¿Borrar todos los registros capturados? Esta acción no se puede deshacer.')) return;
      el.clear.disabled = true;
      el.clear.textContent = 'Borrando…';
      panelFetch('/api/clear', { method: 'POST', credentials: 'same-origin' })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          state.logs = [];
          state.captures = [];
          state.visitors = [];
          state.devices = [];
          state.summary = {};
          render([]);
          renderCaptures([]);
          renderVisitors([]);
          renderDevices([]);
          renderSummary({});
          renderLast([]);
          drawMarkers([]);
          return loadLogs().then(loadCaptures);
        })
        .catch(function (err) { window.alert('No se pudo borrar: ' + err.message); })
        .then(function () {
          el.clear.disabled = false;
          el.clear.textContent = 'Limpiar registros';
        });
    });
  }

  el.refresh.addEventListener('click', function () { loadLogs(); loadCaptures(); refreshPushStatus(); });

  function boot() {
    initMap();
    setupPwa();
    refreshPushStatus();
    loadLogs();
    loadCaptures();
    setInterval(function () { loadLogs(); loadCaptures(); }, 5000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();

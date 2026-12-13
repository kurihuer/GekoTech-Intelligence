// Crea un enlace de prueba con destino público (no pide credenciales).
const BASE = 'https://monumental-mermaid-5d76cb.netlify.app'
;(async () => {
  const res = await fetch(BASE + '/api/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-panel-token': '683520' },
    body: JSON.stringify({ url: BASE + '/listo.html' })
  })
  console.log(res.status, await res.text())
})().catch((e) => { console.error(e.message); process.exit(1) })

// Emulación mínima de @netlify/blobs para pruebas locales (archivo JSON).
// NO se despliega: vive en tools/ y el dev-server lo inyecta en memoria.
const fs = require('node:fs');
const path = require('node:path');

const DATA = path.join(__dirname, '..', '.devdata');
fs.mkdirSync(DATA, { recursive: true });

function fileFor(name) {
  return path.join(DATA, String(name).replace(/[^\w.-]/g, '_') + '.json');
}

function read(name) {
  try { return JSON.parse(fs.readFileSync(fileFor(name), 'utf8')); } catch { return {}; }
}

function write(name, obj) {
  fs.writeFileSync(fileFor(name), JSON.stringify(obj, null, 2));
}

function makeStore(name) {
  return {
    async get(key, opts) {
      const db = read(name);
      const v = db[key];
      if (v === undefined) return null;
      const type = opts && opts.type;
      if (type === 'json') {
        if (typeof v === 'string') { try { return JSON.parse(v); } catch { return null; } }
        return v;
      }
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    async set(key, value) {
      const db = read(name); db[key] = String(value); write(name, db);
    },
    async setJSON(key, value) {
      const db = read(name); db[key] = value; write(name, db);
    },
    async delete(key) {
      const db = read(name); delete db[key]; write(name, db);
    },
    async list() {
      return { blobs: Object.keys(read(name)).map((key) => ({ key })) };
    }
  };
}

module.exports = {
  // Acepta tanto getStore('nombre') como getStore({ name, consistency })
  getStore: (arg) => makeStore(typeof arg === 'string' ? arg : arg.name),
  // En Netlify fija el contexto que llega en el evento; en local no hace falta.
  setEnvironmentContext: () => {},
  connectLambda: () => {},
  __reset() {
    for (const f of fs.readdirSync(DATA)) fs.unlinkSync(path.join(DATA, f));
  }
};

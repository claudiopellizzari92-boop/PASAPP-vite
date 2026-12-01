// src/sinSenal.js — Porta al Sole · 2026-12-01
// Funcionar sin señal: si no hay internet, los cambios de tareas se guardan en el
// teléfono y se suben solos cuando vuelve la conexión.
//
// Qué se puede hacer sin señal: crear tareas (con fotos), marcarlas como hechas o
// reabrirlas, cambiar su estado/prioridad, agregar notas, agregar o quitar fotos y
// borrar tareas. Las listas que ya se vieron con señal se pueden consultar sin señal
// (las guarda public/sw.js).
//
// Cómo funciona: nucleo.jsx (authFetch) llama a `intentarSinSenal()` cuando un envío
// falla por falta de red. El cambio se guarda en la cola (IndexedDB del teléfono) y
// se devuelve a la pantalla una respuesta «como si» el servidor hubiera contestado,
// para que todo se vea al instante. `sincronizar()` sube la cola en orden.

const DB = 'ps-sin-senal', STORE = 'cola';
const hoy = () => new Date().toISOString().slice(0, 10);

// Envíos que se pueden guardar para después
const RUTAS = [
  { metodo: 'POST',   re: /^\/tasks$/ },
  { metodo: 'PATCH',  re: /^\/tasks\/[^/?]+$/ },
  { metodo: 'DELETE', re: /^\/tasks\/[^/?]+$/ },
  { metodo: 'POST',   re: /^\/tasks\/[^/?]+\/photo(\?.*)?$/ },
  { metodo: 'POST',   re: /^\/tasks\/[^/?]+\/notes$/ },
];
export const sePuedeGuardar = (metodo, url) => RUTAS.some(r => r.metodo === metodo && r.re.test(url));

// ── IndexedDB mínimo ─────────────────────────────────────────────
function abrir() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'n', autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function conStore(modo, fn) {
  const db = await abrir();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, modo);
    const out = fn(tx.objectStore(STORE));
    tx.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
    tx.onerror = () => rej(tx.error);
  });
}
export const leerCola = async () => { try { return (await conStore('readonly', s => s.getAll())) || []; } catch { return []; } };
const agregar = item => conStore('readwrite', s => s.add(item));
const quitar = n => conStore('readwrite', s => s.delete(n));
const guardarItem = item => conStore('readwrite', s => s.put(item));

// Aviso a la pantalla (banner) de que cambió la cola
const avisarCambio = () => window.dispatchEvent(new Event('ps:sin-senal'));

// ── Aplicar un cambio sobre la lista de tareas (para verlo sin señal) ──
const idDe = url => decodeURIComponent((url.match(/^\/tasks\/([^/?]+)/) || [])[1] || '');
export function aplicar(lista, op, quien) {
  const tareas = Array.isArray(lista) ? [...lista] : [];
  const nota = texto => ({ date: hoy(), action: texto, user: quien || 'Sin señal' });
  if (op.metodo === 'POST' && op.url === '/tasks') {
    if (!tareas.some(t => String(t.id) === String(op.tmpId))) {
      tareas.unshift({ photosStart: [], photosComplete: [], photoStart: null, photoComplete: null, description: '', assignee: '', ...op.body,
        id: op.tmpId, createdAt: hoy(), history: [nota('Tarea creada sin señal (se sube al volver la conexión)')], _pendiente: true });
    }
    return tareas;
  }
  const id = idDe(op.url);
  const i = tareas.findIndex(t => String(t.id) === id);
  if (op.metodo === 'DELETE') return i >= 0 ? tareas.filter((_, k) => k !== i) : tareas;
  if (i < 0) return tareas;
  const t = { ...tareas[i], history: [...(tareas[i].history || [])], _pendiente: true };
  if (op.metodo === 'PATCH') {
    Object.assign(t, op.body);
    if (op.body.status) t.history.push(nota(`Estado → ${op.body.status === 'completado' ? 'Completado' : op.body.status === 'en_proceso' ? 'En proceso' : 'Pendiente'} (sin señal)`));
  } else if (/\/notes$/.test(op.url)) {
    t.history.push({ ...nota(op.body.note || ''), photo: op.body.photo || undefined });
  } else if (/\/photo/.test(op.url)) {
    const tipo = (op.url.match(/type=([^&]+)/) || [])[1] || 'start';
    if (tipo === 'start' || tipo === 'complete') {
      const campo = tipo === 'start' ? 'photosStart' : 'photosComplete';
      t[campo] = [...(t[campo] || []), op.body.data];
      if (tipo === 'start' && !t.photoStart) t.photoStart = op.body.data;
      if (tipo === 'complete' && !t.photoComplete) t.photoComplete = op.body.data;
    }
  }
  tareas[i] = t;
  return tareas;
}

// Repite toda la cola sobre una lista (al abrir la app sin señal)
export async function aplicarCola(lista, quien) {
  const cola = await leerCola();
  return cola.reduce((l, op) => aplicar(l, op, quien), lista);
}

// Guarda el cambio y devuelve la respuesta «como si» viniera del servidor
export async function intentarSinSenal(metodo, url, body, tareasActuales, quien) {
  // Borrar una tarea que se creó sin señal: basta con sacarla de la cola
  const idUrl = idDe(url);
  if (metodo === 'DELETE' && idUrl.startsWith('tmp-')) {
    for (const o of await leerCola()) if (o.tmpId === idUrl || o.url.includes(idUrl)) await quitar(o.n);
    avisarCambio();
    return { lista: (tareasActuales || []).filter(t => String(t.id) !== idUrl), respuesta: new Response(null, { status: 204 }) };
  }
  const op = { metodo, url, body: body || {}, ts: Date.now() };
  if (metodo === 'POST' && url === '/tasks') op.tmpId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  await agregar(op);
  avisarCambio();
  const lista = aplicar(tareasActuales, op, quien);
  if (metodo === 'DELETE') return { lista, respuesta: new Response(null, { status: 204 }) };
  const id = op.tmpId || idDe(url);
  const tarea = lista.find(t => String(t.id) === String(id)) || { ...op.body, id };
  return { lista, respuesta: new Response(JSON.stringify(tarea), { status: metodo === 'POST' && url === '/tasks' ? 201 : 200, headers: { 'Content-Type': 'application/json' } }) };
}

// ── Subir la cola ────────────────────────────────────────────────
let subiendo = false;
export async function sincronizar(API, token) {
  if (subiendo || !token || !navigator.onLine) return { subidos: 0, errores: 0 };
  subiendo = true;
  let subidos = 0, errores = 0;
  window.dispatchEvent(new CustomEvent('ps:sin-senal', { detail: { subiendo: true } }));
  try {
    const mapa = {};           // id temporal → id real
    for (const op of await leerCola()) {
      // Si la tarea se creó sin señal, usar su id real
      let url = op.url;
      for (const [tmp, real] of Object.entries(mapa)) url = url.replace(tmp, real);
      if (/\/tasks\/tmp-/.test(url)) { // su creación todavía no se subió: se deja para la próxima
        op.url = url; await guardarItem(op); continue;
      }
      let r;
      try {
        r = await fetch(`${API}${url}`, { method: op.metodo, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: op.metodo === 'DELETE' ? undefined : JSON.stringify(op.body) });
      } catch { break; } // se cortó la señal otra vez: seguir después
      if (r.ok || r.status === 204) {
        if (op.tmpId) { const t = await r.json().catch(() => null); if (t?.id) mapa[op.tmpId] = String(t.id); }
        await quitar(op.n); subidos++;
      } else if (r.status === 401) { break; }        // sesión vencida: se sube al volver a entrar
      else { await quitar(op.n); errores++; }        // el servidor lo rechazó (p. ej. tarea ya borrada)
      // Las siguientes operaciones de una tarea creada sin señal pasan a usar su id real
      if (Object.keys(mapa).length) {
        for (const o of await leerCola()) {
          let u = o.url; for (const [tmp, real] of Object.entries(mapa)) u = u.replace(tmp, real);
          if (u !== o.url) { o.url = u; await guardarItem(o); }
        }
      }
    }
  } finally {
    subiendo = false;
    window.dispatchEvent(new CustomEvent('ps:sin-senal', { detail: { terminado: true, subidos, errores } }));
  }
  return { subidos, errores };
}

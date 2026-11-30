// api/respaldo.js — Copias de seguridad semanales de la base de datos — v1.0 (2026-12-01)
//
// La base de datos de la app está en Supabase (plan gratis: no guarda copias que se
// puedan recuperar). Este proceso lee TODAS las tablas y guarda una copia comprimida
// en Upstash (KV), fuera de Supabase. Se conservan las últimas 8 copias.
//
//   Cron de Vercel (domingo 4 a. m. Aruba)  → hace la copia
//   GET  ?accion=lista        (Claudio)     → lista de copias
//   GET  ?descargar=FECHA     (Claudio)     → baja la copia como archivo .json
//   POST {accion:'ahora'}     (Claudio)     → hace una copia en el momento
//
// Variables de entorno (Vercel → Settings → Environment Variables):
//   DATABASE_URL   la MISMA que tiene el servidor en Render (dirección de Supabase)
//   CRON_SECRET    (ya existe) para que solo el cron de Vercel pueda ejecutarlo
import zlib from 'node:zlib';
import pg from 'pg';
import { kv, hayKV, hoyAruba, usuarioDe } from './_kv.js';

const GUARDAR = 8;              // cantidad de copias que se conservan
const TROZO = 700 * 1024;       // Upstash acepta pedidos de hasta 1 MB: la copia se guarda en partes

async function leerTodo() {
  const url = process.env.CUSTOM_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('Falta DATABASE_URL en Vercel');
  // Supabase exige conexión cifrada (SSL); con «sslmode=disable» en la dirección se conecta sin cifrar (solo para pruebas)
  const ssl = /sslmode=disable/.test(url) ? false : { rejectUnauthorized: false };
  const cliente = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ''), ssl, statement_timeout: 20000 });
  await cliente.connect();
  try {
    const { rows: tablas } = await cliente.query(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`);
    const datos = {}, conteo = {};
    for (const { table_name } of tablas) {
      const { rows } = await cliente.query(`SELECT * FROM public."${table_name.replace(/"/g, '""')}"`);
      datos[table_name] = rows; conteo[table_name] = rows.length;
    }
    return { datos, conteo };
  } finally { await cliente.end().catch(() => {}); }
}

async function hacerCopia(origen) {
  const { datos, conteo } = await leerTodo();
  const fecha = new Date().toISOString();
  const json = JSON.stringify({ app: 'Porta al Sole', fecha, origen, conteo, tablas: datos });
  const comp = zlib.gzipSync(Buffer.from(json, 'utf8')).toString('base64');
  const id = `${hoyAruba()}_${fecha.slice(11, 23).replace(/[:.]/g, '')}${Math.random().toString(36).slice(2, 5)}`;
  const partes = Math.ceil(comp.length / TROZO);
  for (let i = 0; i < partes; i++) {
    await kv('SET', `respaldo:${id}:${i}`, comp.slice(i * TROZO, (i + 1) * TROZO));
  }
  const info = { id, fecha, origen, partes, bytes: json.length, comprimido: comp.length, conteo };
  await kv('LPUSH', 'respaldos', JSON.stringify(info));
  // Borrar las copias más viejas
  const viejas = await kv('LRANGE', 'respaldos', String(GUARDAR), '-1') || [];
  for (const v of viejas) {
    try { const o = JSON.parse(v); for (let i = 0; i < (o.partes || 1); i++) await kv('DEL', `respaldo:${o.id}:${i}`); } catch {}
  }
  await kv('LTRIM', 'respaldos', '0', String(GUARDAR - 1));
  return info;
}

const lista = async () => (await kv('LRANGE', 'respaldos', '0', '-1') || []).map(v => { try { return JSON.parse(v); } catch { return null; } }).filter(Boolean);

export default async function handler(req, res) {
  if (!hayKV()) return res.status(500).json({ error: 'Falta la base KV (Upstash)' });

  // ── Cron de Vercel ──
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || '';
  if (secret && (auth === `Bearer ${secret}` || req.query?.secret === secret)) {
    try { const info = await hacerCopia('automática'); return res.status(200).json({ ok: true, info }); }
    catch (e) { return res.status(500).json({ error: e.message }); }
  }

  // ── Desde la app: solo Claudio ──
  const u = await usuarioDe(req);
  if (!u) return res.status(401).json({ error: 'No autenticado' });
  if (!u.esAdmin) return res.status(404).json({ error: 'No encontrado' });

  try {
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      if (body.accion !== 'ahora') return res.status(400).json({ error: 'Acción inválida' });
      const info = await hacerCopia(`manual (${u.nombre})`);
      return res.status(200).json({ ok: true, info });
    }

    const id = String(req.query?.descargar || '');
    if (id) {
      const o = (await lista()).find(x => x.id === id);
      if (!o) return res.status(404).json({ error: 'Esa copia ya no existe' });
      let comp = '';
      for (let i = 0; i < (o.partes || 1); i++) comp += (await kv('GET', `respaldo:${o.id}:${i}`)) || '';
      const json = zlib.gunzipSync(Buffer.from(comp, 'base64'));
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="porta-al-sole-copia-${o.id}.json"`);
      return res.status(200).send(json);
    }

    return res.status(200).json({ copias: await lista(), conBase: !!(process.env.CUSTOM_DATABASE_URL || process.env.DATABASE_URL) });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

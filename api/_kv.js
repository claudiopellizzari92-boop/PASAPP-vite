// api/_kv.js — Conexión compartida a la base de datos Upstash Redis (por REST, sin librerías)
// (el "_" hace que Vercel no lo publique como dirección)
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// 2026-12-01: el servidor de la app ahora corre en este mismo Vercel (antes Render)
export const API_SERVIDOR = process.env.API_BASE || `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'portaalsole.vercel.app'}/api`;

export const hayKV = () => !!(KV_URL && KV_TOKEN);

export async function kv(...cmd) {
  if (!hayKV()) throw new Error('Falta la base de datos (KV)');
  const r = await fetch(KV_URL, { method: 'POST', headers: { Authorization: `Bearer ${KV_TOKEN}` }, body: JSON.stringify(cmd) });
  const d = await r.json();
  if (d.error) throw new Error(`Base de datos: ${d.error}`);
  return d.result;
}

// Fecha de hoy en Aruba (YYYY-MM-DD)
export const hoyAruba = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Aruba', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// Usuario de la app a partir del token (valida contra el servidor de Render)
export async function usuarioDe(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  try {
    const r = await fetch(`${API_SERVIDOR}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const me = await r.json();
    return { token, me, esAdmin: me.username === 'admin', nombre: me.displayName || me.username, rol: me.username === 'admin' ? 'supervisor' : 'tecnico' };
  } catch { return null; }
}

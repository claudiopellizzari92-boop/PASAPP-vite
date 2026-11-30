// api/resumen.js — Resumen del día para mostrar en la app (cada uno ve su versión) — v1.0
//   GET              → { fecha, texto, esDeHoy, visto, mensual? }  (el último resumen disponible)
//   POST {visto:1}   → marca que ya lo vio hoy (no vuelve a salir solo hasta mañana)
import { kv, hayKV, hoyAruba, usuarioDe } from './_kv.js';

export default async function handler(req, res) {
  const u = await usuarioDe(req);
  if (!u) return res.status(401).json({ error: 'No autenticado' });
  if (!hayKV()) return res.status(200).json({ texto: null });
  const hoy = hoyAruba();
  try {
    if (req.method === 'POST') {
      await kv('SET', `resumen:visto:${u.me.username}`, hoy);
      return res.status(200).json({ ok: true });
    }
    const v = await kv('GET', `resumen:ultimo:${u.rol}`);
    const r = v ? JSON.parse(v) : null;
    const visto = (await kv('GET', `resumen:visto:${u.me.username}`)) === hoy;
    let mensual = null;
    if (u.esAdmin) {
      const m = await kv('GET', 'resumen:mensual:ultimo');
      if (m) { const mm = JSON.parse(m); if (mm.fecha === r?.fecha) mensual = mm.texto; } // solo el día que salió
    }
    return res.status(200).json({ fecha: r?.fecha || null, texto: r?.texto || null, error: r?.error || null, esDeHoy: r?.fecha === hoy, visto, mensual });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

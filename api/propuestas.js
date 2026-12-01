// api/propuestas.js — Propuestas del agente que esperan aprobación (Claudio o Ricardo) — v1.0
//   GET                                   → propuestas pendientes
//   POST {id, accion:'aceptar'}           → crea la tarea y quita la propuesta
//   POST {id, accion:'posponer', hasta}   → no se vuelve a proponer hasta esa fecha (YYYY-MM-DD)
import { kv, hayKV, hoyAruba, usuarioDe } from './_kv.js';

// 2026-12-01: el servidor de la app ahora corre en este mismo Vercel (antes Render)
const API = process.env.API_BASE || `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'portaalsole.vercel.app'}/api`;

export default async function handler(req, res) {
  const u = await usuarioDe(req);
  if (!u) return res.status(401).json({ error: 'No autenticado' });
  if (!hayKV()) return res.status(200).json({ propuestas: [] });

  try {
    if (req.method === 'GET') {
      const h = await kv('HGETALL', 'propuestas') || [];
      const propuestas = [];
      for (let i = 0; i < h.length; i += 2) { try { propuestas.push(JSON.parse(h[i + 1])); } catch {} }
      propuestas.sort((a, b) => String(a.proximo).localeCompare(String(b.proximo)));
      return res.status(200).json({ propuestas });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    const v = await kv('HGET', 'propuestas', String(body.id || ''));
    if (!v) return res.status(404).json({ error: 'Esa propuesta ya fue atendida' });
    const p = JSON.parse(v);
    const hoy = hoyAruba();

    if (body.accion === 'aceptar') {
      const payload = {
        unitId: p.uid, level: 'N1', category: 'hvac', type: 'preventivo', priority: 'programado', status: 'pendiente',
        title: p.titulo || 'Mantenimiento A/C (preventivo)',
        description: `Propuesta por el agente y aprobada por ${u.nombre}. Revisar y limpiar los A/C de todos los niveles. Último mantenimiento: ${p.ultimo || 'sin registro'}${p.ultimaTarea ? ` (${p.ultimaTarea})` : ''}.`,
        assignee: 'Ricardo',
        dueDate: !p.proximo || p.proximo < hoy ? hoy : p.proximo,
      };
      const r = await fetch(`${API}/tasks`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u.token}` }, body: JSON.stringify(payload) });
      const t = await r.json().catch(() => ({}));
      if (!r.ok) return res.status(500).json({ error: t.error || `No se pudo crear la tarea (${r.status})` });
      await kv('HDEL', 'propuestas', p.id);
      await kv('LPUSH', 'propuestas:registro', JSON.stringify({ fecha: new Date().toISOString(), id: p.id, unidad: p.unidad, accion: 'aceptada', por: u.nombre, tarea: t.id }));
      return res.status(200).json({ ok: true, mensaje: `✅ Tarea #${t.id ?? '?'} creada: ${p.unidad} · ${payload.title}` });
    }

    if (body.accion === 'posponer') {
      const hasta = String(body.hasta || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(hasta) || hasta <= hoy) return res.status(400).json({ error: 'Elige una fecha futura' });
      await kv('SET', `prev:pospuesto:${p.uid}`, hasta);
      await kv('HDEL', 'propuestas', p.id);
      await kv('LPUSH', 'propuestas:registro', JSON.stringify({ fecha: new Date().toISOString(), id: p.id, unidad: p.unidad, accion: `pospuesta hasta ${hasta}`, por: u.nombre }));
      return res.status(200).json({ ok: true, mensaje: `⏸ ${p.unidad}: pospuesto hasta el ${hasta}` });
    }

    return res.status(400).json({ error: 'Acción inválida' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

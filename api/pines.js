// api/pines.js — Cambio mensual del PIN de la puerta de cada casa — v1.2 (2026-12-01)
//
// Cada mes se genera un PIN nuevo al azar (0000–9999) para cada casa que se alquila.
// Ricardo lo cambia en la cerradura el primer día que la casa queda libre (la app se
// lo indica según las reservas) y toca «Ya lo cambié»: se guarda el PIN nuevo en los
// accesos de la unidad (servidor de Render). Después le avisa a Bocobay por WhatsApp
// desde su teléfono (la app arma el mensaje) y queda anotado que avisó.
// v1.1: sin correo automático; el aviso a Bocobay es por WhatsApp.
// v1.2: un solo WhatsApp con todas las casas cambiadas que falta avisar.
//
//   GET                               → PINes del mes (se generan solos la primera vez)
//   POST {accion:'confirmar', unitId} → guarda el PIN en la unidad
//   POST {accion:'avisado', unitIds:[…]} → anota que ya se le avisó a Bocobay por WhatsApp (varias casas en un solo mensaje)
//   POST {accion:'nuevo',     unitId} → genera otro PIN para esa casa (solo Claudio, si aún no se cambió)
import crypto from 'node:crypto';
import { kv, hayKV, hoyAruba, usuarioDe } from './_kv.js';

// 2026-12-01: el servidor de la app ahora corre en este mismo Vercel (antes Render)
const API = process.env.API_BASE || `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'portaalsole.vercel.app'}/api`;

// Solo estas personas ven y cambian los accesos (igual que en el servidor de Render)
const CON_ACCESO = new Set(['admin', 'ricardo']);

// Casas que se alquilan (mismo listado que src/nucleo.jsx: sin Recepción ni Áreas Comunes).
// Las vendidas quedan fuera desde la fecha de venta.
const CASAS = [1, 2, 3, 4, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const VENDIDAS = { 17: '2026-08-12' };
const casasActivas = hoy => CASAS.filter(u => !(VENDIDAS[u] && VENDIDAS[u] <= hoy));

// El primer mes con cambio de PIN (antes no se genera nada)
const PRIMER_MES = '2026-12';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = mes => { const [y, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${y}`; };

// PIN al azar, evitando los fáciles de adivinar (1111, 1234, 4321, 0000…),
// los repetidos entre casas y el PIN actual de esa casa.
function pinAlAzar(evitar) {
  for (let i = 0; i < 500; i++) {
    const p = String(crypto.randomInt(0, 10000)).padStart(4, '0');
    const d = p.split('').map(Number);
    const iguales = d.every(x => x === d[0]);
    const escalera = d.every((x, k) => k === 0 || x === d[k - 1] + 1) || d.every((x, k) => k === 0 || x === d[k - 1] - 1);
    const pares = p.slice(0, 2) === p.slice(2); // 1212, 4545
    if (iguales || escalera || pares || evitar.has(p)) continue;
    return p;
  }
  return String(crypto.randomInt(0, 10000)).padStart(4, '0');
}

const leerMes = async mes => {
  const h = await kv('HGETALL', `pines:${mes}`) || [];
  const out = {};
  for (let i = 0; i < h.length; i += 2) { try { out[h[i]] = JSON.parse(h[i + 1]); } catch {} }
  return out;
};

async function accesosActuales(token) {
  try {
    const r = await fetch(`${API}/unit-access`, { headers: { Authorization: `Bearer ${token}` } });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}

// Genera los PINes del mes si todavía no existen (con candado para no generar dos veces)
async function asegurarMes(mes, hoy, token) {
  let datos = await leerMes(mes);
  const faltan = casasActivas(hoy).filter(u => !datos[u]);
  if (!faltan.length) return datos;
  const candado = await kv('SET', `pines:candado:${mes}`, '1', 'NX', 'EX', '30');
  if (candado !== 'OK') { await new Promise(r => setTimeout(r, 1500)); return leerMes(mes); }
  const actuales = await accesosActuales(token);
  const evitar = new Set([...Object.values(datos).map(x => x.pin), ...actuales.map(a => String(a.doorPin || '').trim()).filter(Boolean)]);
  for (const u of faltan) {
    const pin = pinAlAzar(evitar);
    evitar.add(pin);
    const reg = { unitId: u, pin, creado: new Date().toISOString(), confirmado: null };
    await kv('HSETNX', `pines:${mes}`, String(u), JSON.stringify(reg));
  }
  await kv('EXPIRE', `pines:${mes}`, String(60 * 60 * 24 * 400)); // se guarda ~13 meses
  return leerMes(mes);
}

export default async function handler(req, res) {
  const u = await usuarioDe(req);
  if (!u) return res.status(401).json({ error: 'No autenticado' });
  if (!CON_ACCESO.has(u.me.username)) return res.status(404).json({ error: 'No encontrado' });
  if (!hayKV()) return res.status(200).json({ pines: [], sinKV: true });

  const hoy = hoyAruba();
  const mes = hoy.slice(0, 7);

  try {
    if (req.method === 'GET') {
      if (mes < PRIMER_MES) return res.status(200).json({ mes, pines: [] });
      const datos = await asegurarMes(mes, hoy, u.token);
      const activas = new Set(casasActivas(hoy).map(String));
      const pines = Object.values(datos).filter(p => activas.has(String(p.unitId))).sort((a, b) => a.unitId - b.unitId);
      return res.status(200).json({ mes, nombreMes: nombreMes(mes), pines });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

    // Aviso a Bocobay: puede incluir varias casas en un mismo WhatsApp
    if (body.accion === 'avisado') {
      const ids = (Array.isArray(body.unitIds) ? body.unitIds : [body.unitId]).map(Number).filter(Boolean);
      const fecha = new Date().toISOString(), anotadas = [];
      for (const id of ids) {
        const v = await kv('HGET', `pines:${mes}`, String(id));
        if (!v) continue;
        const reg = JSON.parse(v);
        if (!reg.confirmado || reg.confirmado.avisado) continue;
        reg.confirmado.avisado = { fecha, por: u.nombre };
        await kv('HSET', `pines:${mes}`, String(id), JSON.stringify(reg));
        anotadas.push(id);
      }
      if (anotadas.length) await kv('LPUSH', 'pines:registro', JSON.stringify({ fecha, mes, unitIds: anotadas, accion: 'avisado por WhatsApp', por: u.nombre }));
      return res.status(200).json({ ok: true, anotadas });
    }

    const unitId = Number(body.unitId);
    const v = await kv('HGET', `pines:${mes}`, String(unitId));
    if (!v) return res.status(404).json({ error: 'Esa casa no tiene PIN nuevo este mes' });
    const p = JSON.parse(v);
    const guardar = reg => kv('HSET', `pines:${mes}`, String(unitId), JSON.stringify(reg));

    if (body.accion === 'confirmar') {
      if (p.confirmado) return res.status(200).json({ ok: true, ya: true, registro: p, mensaje: `PAS ${unitId} ya estaba confirmada` });
      // 1) Guardar el PIN nuevo en los accesos de la unidad (solo cambia el PIN; el WiFi queda igual)
      const r = await fetch(`${API}/unit-access/${unitId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${u.token}` },
        body: JSON.stringify({ doorPin: p.pin }),
      });
      if (!r.ok) return res.status(500).json({ error: `No se pudo guardar el PIN en la unidad (${r.status}). Prueba de nuevo.` });
      const cuando = new Date().toISOString();
      p.confirmado = { fecha: cuando, por: u.nombre, avisado: null };
      await guardar(p);
      await kv('LPUSH', 'pines:registro', JSON.stringify({ fecha: cuando, mes, unitId, accion: 'confirmado', por: u.nombre }));
      return res.status(200).json({ ok: true, registro: p, mensaje: `PAS ${unitId}: PIN guardado. Cuando termines los cambios de hoy, avisa a Bocobay con un solo WhatsApp.` });
    }

    if (body.accion === 'nuevo') {
      if (!u.esAdmin) return res.status(403).json({ error: 'Solo Claudio puede generar otro PIN' });
      if (p.confirmado) return res.status(400).json({ error: 'Ese PIN ya está puesto en la cerradura' });
      const datos = await leerMes(mes);
      const actuales = await accesosActuales(u.token);
      const evitar = new Set([...Object.values(datos).map(x => x.pin), ...actuales.map(a => String(a.doorPin || '').trim()).filter(Boolean)]);
      p.pin = pinAlAzar(evitar); p.creado = new Date().toISOString();
      await guardar(p);
      return res.status(200).json({ ok: true, registro: p, mensaje: `PAS ${unitId}: PIN nuevo ${p.pin}` });
    }

    return res.status(400).json({ error: 'Acción inválida' });
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}

// api/pines.js — Cambio mensual del PIN de la puerta de cada casa — v1.0 (2026-12-01)
//
// Cada mes se genera un PIN nuevo al azar (0000–9999) para cada casa que se alquila.
// Ricardo lo cambia en la cerradura el primer día que la casa queda libre (la app se
// lo indica según las reservas) y toca «Ya lo cambié». En ese momento:
//   1. se guarda el PIN nuevo en los accesos de la unidad (servidor de Render), y
//   2. se envía por correo a Bocobay, desde la cuenta de Gmail configurada.
//
//   GET                               → PINes del mes (se generan solos la primera vez)
//   POST {accion:'confirmar', unitId} → guarda el PIN en la unidad y avisa a Bocobay
//   POST {accion:'reenviar',  unitId} → vuelve a mandar el correo (solo Claudio)
//   POST {accion:'nuevo',     unitId} → genera otro PIN para esa casa (solo Claudio, si aún no se cambió)
//
// Variables de entorno (Vercel → Settings → Environment Variables):
//   GMAIL_USER          cuenta de Gmail que envía (la de Claudio)
//   GMAIL_APP_PASSWORD  contraseña de aplicación de 16 letras de esa cuenta
//   BOCOBAY_EMAIL       correo(s) de Bocobay; si son varios, separados por coma
//   PIN_EMAIL_CC        (opcional) copia a otros correos, separados por coma
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { kv, hayKV, hoyAruba, usuarioDe } from './_kv.js';

const API = 'https://porta-al-sole-api.onrender.com/api';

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

const correoConfigurado = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD && process.env.BOCOBAY_EMAIL);

async function enviarCorreo({ unitId, pin, por, cuando }) {
  if (!correoConfigurado()) return 'sin-config';
  const casa = `PAS ${unitId}`;
  const fecha = new Intl.DateTimeFormat('es', { timeZone: 'America/Aruba', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(cuando));
  const transporte = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') },
  });
  await transporte.sendMail({
    from: `Porta al Sole <${process.env.GMAIL_USER}>`,
    to: process.env.BOCOBAY_EMAIL,
    cc: process.env.PIN_EMAIL_CC || undefined,
    subject: `Porta al Sole · ${casa} · nuevo PIN de la puerta`,
    text:
      `Hola equipo de Bocobay:\n\n` +
      `El PIN de la puerta de ${casa} cambió.\n\n` +
      `PIN nuevo: ${pin}\n\n` +
      `Vale desde el ${fecha} (cambiado en la cerradura por ${por}). El PIN anterior ya no funciona.\n` +
      `Por favor úsenlo para los próximos huéspedes de ${casa}.\n\n` +
      `Gracias,\nPorta al Sole`,
    html:
      `<div style="font-family:Arial,sans-serif;color:#1a1208;max-width:480px">` +
      `<p>Hola equipo de Bocobay:</p>` +
      `<p>El PIN de la puerta de <b>${casa}</b> cambió.</p>` +
      `<p style="font-size:30px;font-weight:bold;letter-spacing:6px;background:#f7f2eb;border:1px solid #e4d9c8;border-radius:10px;padding:14px 18px;display:inline-block;margin:6px 0">${pin}</p>` +
      `<p>Vale desde el <b>${fecha}</b> (cambiado en la cerradura por ${por}). El PIN anterior ya no funciona.<br>` +
      `Por favor úsenlo para los próximos huéspedes de ${casa}.</p>` +
      `<p>Gracias,<br>Porta al Sole</p></div>`,
  });
  return 'enviado';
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
      if (mes < PRIMER_MES) return res.status(200).json({ mes, pines: [], correo: correoConfigurado() });
      const datos = await asegurarMes(mes, hoy, u.token);
      const activas = new Set(casasActivas(hoy).map(String));
      const pines = Object.values(datos).filter(p => activas.has(String(p.unitId))).sort((a, b) => a.unitId - b.unitId);
      return res.status(200).json({ mes, nombreMes: nombreMes(mes), pines, correo: correoConfigurado() });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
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
      p.confirmado = { fecha: cuando, por: u.nombre, correo: 'pendiente' };
      await guardar(p);
      // 2) Avisar a Bocobay
      let correo, errorCorreo = '';
      try { correo = await enviarCorreo({ unitId, pin: p.pin, por: u.nombre, cuando }); }
      catch (e) { correo = 'error'; errorCorreo = e.message; }
      p.confirmado.correo = correo;
      if (correo === 'enviado') p.confirmado.correoFecha = new Date().toISOString();
      await guardar(p);
      await kv('LPUSH', 'pines:registro', JSON.stringify({ fecha: cuando, mes, unitId, accion: 'confirmado', por: u.nombre, correo }));
      const mensaje = correo === 'enviado' ? `PAS ${unitId}: PIN guardado y enviado a Bocobay`
        : correo === 'sin-config' ? `PAS ${unitId}: PIN guardado. Falta configurar el correo de Bocobay, avísale a Claudio.`
        : `PAS ${unitId}: PIN guardado, pero el correo a Bocobay falló (${errorCorreo}). Claudio puede reenviarlo.`;
      return res.status(200).json({ ok: true, registro: p, correo, mensaje });
    }

    if (body.accion === 'reenviar') {
      if (!u.esAdmin) return res.status(403).json({ error: 'Solo Claudio puede reenviar' });
      if (!p.confirmado) return res.status(400).json({ error: 'Primero hay que confirmar el cambio en la cerradura' });
      let correo, errorCorreo = '';
      try { correo = await enviarCorreo({ unitId, pin: p.pin, por: p.confirmado.por, cuando: p.confirmado.fecha }); }
      catch (e) { correo = 'error'; errorCorreo = e.message; }
      p.confirmado.correo = correo;
      if (correo === 'enviado') p.confirmado.correoFecha = new Date().toISOString();
      await guardar(p);
      return res.status(200).json({ ok: correo === 'enviado', registro: p, correo,
        mensaje: correo === 'enviado' ? `PAS ${unitId}: correo reenviado a Bocobay` : correo === 'sin-config' ? 'Falta configurar el correo (variables GMAIL_USER, GMAIL_APP_PASSWORD y BOCOBAY_EMAIL en Vercel)' : `El correo falló: ${errorCorreo}` });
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

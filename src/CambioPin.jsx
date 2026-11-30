// src/CambioPin.jsx — Porta al Sole · 2026-12-01
// Cambio mensual del PIN de la puerta de cada casa (lo ven Claudio y Ricardo).
//   <TarjetaPines/>       tarjeta del Inicio: qué casas faltan, qué día conviene cambiar cada una y el PIN nuevo
//   <AvisoPinUnidad uid/> aviso dentro de la ficha de la unidad
// Al tocar «Ya lo cambié», el servidor (api/pines.js) guarda el PIN en la unidad y lo
// envía por correo a Bocobay. El día sugerido es el primero en que la casa no tiene
// un huésped durmiendo (un día de salida o de llegada sirve: se cambia entre huéspedes).
import React, { useState, useEffect, useCallback } from 'react';
import { uname, useAuth } from './nucleo.jsx';

const CON_ACCESO = ['admin', 'ricardo'];
const EVENTO = 'ps:pines-cambio';

const isoLocal = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
const sumarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoLocal(d); };
const fCorta = iso => new Date(iso + 'T12:00:00').toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');

// Primer día (desde hoy) en que nadie duerme en la casa
export function diaSugerido(uid, reservations) {
  const hoy = isoLocal(new Date());
  const rs = (reservations || []).filter(r => r.unitId === uid && r.checkIn && r.checkOut)
    .map(r => ({ ci: isoLocal(r.checkIn), co: isoLocal(r.checkOut) }));
  for (let i = 0; i < 60; i++) {
    const d = sumarDias(hoy, i);
    if (rs.some(r => r.ci < d && r.co > d)) continue;      // hay un huésped todo el día
    const sale = rs.some(r => r.co === d), llega = rs.some(r => r.ci === d);
    const nota = sale && llega ? 'entre la salida y la llegada' : sale ? 'después de la salida' : llega ? 'antes de que llegue el huésped' : 'casa libre';
    return { fecha: d, hoy: i === 0, dias: i, nota };
  }
  return { fecha: null, hoy: false, dias: 99, nota: 'sin un día libre en 60 días' };
}

export function usePines() {
  const { user, token } = useAuth();
  const puede = CON_ACCESO.includes(user?.username);
  const [datos, setDatos] = useState(null);
  const cargar = useCallback(async () => {
    if (!puede || !token) return;
    try {
      const r = await fetch('/api/pines', { headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) setDatos(await r.json());
    } catch (e) {}
  }, [puede, token]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { const f = () => cargar(); window.addEventListener(EVENTO, f); return () => window.removeEventListener(EVENTO, f); }, [cargar]);
  const accion = useCallback(async (accion, unitId) => {
    const r = await fetch('/api/pines', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ accion, unitId }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
    window.dispatchEvent(new Event(EVENTO));
    if (accion === 'confirmar') window.dispatchEvent(new Event('ps:accesos-cambio'));
    return d;
  }, [token]);
  return { puede, datos, accion, esAdmin: user?.username === 'admin' };
}

// Confirmación con el PIN a la vista, para que no se toque por error
async function confirmarCambio(accion, p, setMsg, setBusy) {
  if (!window.confirm(`¿Ya pusiste el PIN ${p.pin} en la cerradura de ${uname(p.unitId)}?\n\nSe guardará en la app y se enviará a Bocobay.`)) return;
  setBusy(p.unitId);
  try { const d = await accion('confirmar', p.unitId); setMsg({ ok: d.correo === 'enviado', txt: d.mensaje }); }
  catch (e) { setMsg({ ok: false, txt: e.message }); }
  setBusy(null);
}

const btnOk = { height: 40, padding: '0 14px', border: 'none', borderRadius: 11, background: 'var(--gold)', color: '#1a1208', fontWeight: 700, fontSize: 13, cursor: 'pointer', flexShrink: 0, fontFamily: 'var(--sans)' };

function Aviso({ msg, onClose }) {
  if (!msg) return null;
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, lineHeight: 1.4, borderRadius: 10, padding: '8px 10px',
      background: msg.ok ? 'rgba(45,110,78,.1)' : 'rgba(184,50,50,.08)', color: msg.ok ? 'var(--done)' : 'var(--urgent)', fontWeight: 600 }}>
      <span style={{ flex: 1 }}>{msg.ok ? '✓ ' : '⚠ '}{msg.txt}</span>
      <button onClick={onClose} aria-label="Cerrar aviso" style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 15, padding: 0, lineHeight: 1 }}>×</button>
    </div>
  );
}

export function TarjetaPines() {
  const { reservations } = useAuth();
  const { puede, datos, accion, esAdmin } = usePines();
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [verTodo, setVerTodo] = useState(false);
  if (!puede || !datos || !Array.isArray(datos.pines) || !datos.pines.length) return null;

  const pend = datos.pines.filter(p => !p.confirmado).map(p => ({ ...p, dia: diaSugerido(p.unitId, reservations) }))
    .sort((a, b) => a.dia.dias - b.dia.dias || a.unitId - b.unitId);
  const listos = datos.pines.filter(p => p.confirmado);
  const fallidos = listos.filter(p => p.confirmado.correo !== 'enviado');
  if (!pend.length && !fallidos.length) return null;   // todo listo este mes

  const deHoy = pend.filter(p => p.dia.hoy), luego = pend.filter(p => !p.dia.hoy);
  const fila = p => (
    <div key={p.unitId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: '1px solid var(--border)' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>{uname(p.unitId)}
          <span style={{ fontFamily: 'monospace', fontSize: 16, letterSpacing: 2, marginLeft: 10, color: 'var(--gold)' }}>{p.pin}</span></div>
        <div style={{ fontSize: 12, color: p.dia.hoy ? 'var(--done)' : 'var(--muted)', fontWeight: p.dia.hoy ? 700 : 500 }}>
          {p.dia.fecha ? `${p.dia.hoy ? 'Hoy' : p.dia.dias === 1 ? 'Mañana' : fCorta(p.dia.fecha)} · ${p.dia.nota}` : p.dia.nota}
        </div>
      </div>
      <button disabled={busy === p.unitId} onClick={() => confirmarCambio(accion, p, setMsg, setBusy)}
        style={{ ...btnOk, opacity: busy === p.unitId ? .6 : 1, background: p.dia.hoy ? 'var(--gold)' : 'var(--surface)', border: p.dia.hoy ? 'none' : '1.5px solid var(--border)', color: p.dia.hoy ? '#1a1208' : 'var(--text)' }}>
        {busy === p.unitId ? 'Enviando…' : 'Ya lo cambié'}
      </button>
    </div>
  );

  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '12px 15px', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', color: 'var(--gold)' }}>🔑 PIN de {datos.nombreMes}</div>
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>{listos.length} de {datos.pines.length} cambiados</div>
      </div>
      <div style={{ height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${listos.length / datos.pines.length * 100}%`, background: 'var(--done)', borderRadius: 3 }} />
      </div>
      {!datos.correo && esAdmin && (
        <div style={{ fontSize: 12, color: 'var(--urgent)', fontWeight: 600 }}>⚠ Falta configurar el correo de Bocobay en Vercel: los PIN se guardan, pero no se envían.</div>
      )}
      <Aviso msg={msg} onClose={() => setMsg(null)} />
      {deHoy.length > 0
        ? <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 600, marginTop: 2 }}>Para cambiar hoy ({deHoy.length})</div>
        : pend.length > 0 && <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>Hoy ninguna casa queda libre. Próximo cambio: {uname(pend[0].unitId)}, {pend[0].dia.fecha ? fCorta(pend[0].dia.fecha) : '—'}.</div>}
      {(verTodo ? deHoy : deHoy.slice(0, 3)).map(fila)}
      {(deHoy.length > 3 || luego.length > 0) && (
        <>
          <button onClick={() => setVerTodo(v => !v)} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--gold)', fontSize: 13, fontWeight: 700, cursor: 'pointer', padding: '6px 0', fontFamily: 'var(--sans)' }}>
            {verTodo ? 'Ver menos' : [deHoy.length > 3 && `${deHoy.length - 3} más para hoy`, luego.length > 0 && `${luego.length} más adelante`].filter(Boolean).join(' · ') + ' ›'}
          </button>
          {verTodo && luego.length > 0 && <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 600, marginTop: 2 }}>Más adelante ({luego.length})</div>}
          {verTodo && luego.map(fila)}
        </>
      )}
      {esAdmin && fallidos.map(p => (
        <div key={'f' + p.unitId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderTop: '1px solid var(--border)' }}>
          <div style={{ flex: 1, fontSize: 13, color: 'var(--urgent)', fontWeight: 600 }}>{uname(p.unitId)}: cambiado, pero el correo no salió</div>
          <button disabled={busy === p.unitId} onClick={async () => { setBusy(p.unitId); try { const d = await accion('reenviar', p.unitId); setMsg({ ok: d.ok, txt: d.mensaje }); } catch (e) { setMsg({ ok: false, txt: e.message }); } setBusy(null); }}
            style={{ ...btnOk, background: 'var(--surface)', border: '1.5px solid var(--border)', color: 'var(--text)' }}>{busy === p.unitId ? 'Enviando…' : 'Reenviar'}</button>
        </div>
      ))}
    </div>
  );
}

export function AvisoPinUnidad({ uid }) {
  const { reservations } = useAuth();
  const { puede, datos, accion, esAdmin } = usePines();
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  if (!puede || !datos || !Array.isArray(datos.pines)) return null;
  const p = datos.pines.find(x => Number(x.unitId) === Number(uid));
  if (!p) return null;
  if (p.confirmado) {
    return msg ? <div style={{ marginTop: 10 }}><Aviso msg={msg} onClose={() => setMsg(null)} /></div> : null;
  }
  const dia = diaSugerido(p.unitId, reservations);
  return (
    <div style={{ background: 'var(--surface)', border: `1.5px solid ${dia.hoy ? 'var(--gold)' : 'var(--border)'}`, borderRadius: 16, padding: '12px 14px', marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>🔑 PIN nuevo de {datos.nombreMes}</div>
          <div style={{ fontFamily: 'monospace', fontSize: 24, fontWeight: 700, letterSpacing: 4, color: 'var(--text)' }}>{p.pin}</div>
          <div style={{ fontSize: 12, color: dia.hoy ? 'var(--done)' : 'var(--muted)', fontWeight: dia.hoy ? 700 : 500 }}>
            {dia.fecha ? `Cambiar ${dia.hoy ? 'hoy' : dia.dias === 1 ? 'mañana' : 'el ' + fCorta(dia.fecha)} · ${dia.nota}` : dia.nota}
          </div>
        </div>
        <button disabled={busy === p.unitId} onClick={() => confirmarCambio(accion, p, setMsg, setBusy)} style={{ ...btnOk, height: 44, opacity: busy ? .6 : 1 }}>
          {busy ? 'Enviando…' : 'Ya lo cambié'}
        </button>
      </div>
      {esAdmin && (
        <button onClick={async () => { if (!window.confirm(`¿Generar otro PIN para ${uname(p.unitId)}?`)) return; try { const d = await accion('nuevo', p.unitId); setMsg({ ok: true, txt: d.mensaje }); } catch (e) { setMsg({ ok: false, txt: e.message }); } }}
          style={{ alignSelf: 'flex-start', background: 'none', border: 'none', color: 'var(--muted)', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline', fontFamily: 'var(--sans)' }}>Generar otro PIN</button>
      )}
      <Aviso msg={msg} onClose={() => setMsg(null)} />
    </div>
  );
}

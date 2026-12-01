// src/CambioPin.jsx — Porta al Sole · 2026-12-01 (v1.3)
// Cambio mensual del PIN de la puerta de cada casa (lo ven Claudio y Ricardo).
//   <TarjetaPines/>       tarjeta del Inicio: qué casas faltan, qué día conviene cambiar cada una y el PIN nuevo
//   <AvisoPinUnidad uid/> aviso dentro de la ficha de la unidad
// Pasos para Ricardo:
//   1. Pone el PIN nuevo en la cerradura y toca «Ya lo cambié» → se guarda en la unidad (api/pines.js).
//   2. Cuando termina los cambios del día, toca «Avisar por WhatsApp» → se abre WhatsApp con
//      UN mensaje con todos los PIN nuevos; elige el chat de Bocobay y lo envía. Queda anotado.
// El día sugerido es el primero en que la casa no tiene un huésped durmiendo (un día de
// salida o de llegada sirve: se cambia entre huéspedes).
// v1.1: sin correo automático; el aviso a Bocobay es por WhatsApp.
// v1.3: en el Inicio de Claudio la tarjeta sale corta (sin códigos ni WhatsApp: eso lo hace Ricardo); «Ver detalle» la abre.
// v1.2: un solo WhatsApp con todas las casas cambiadas que falta avisar (no uno por casa).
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

// Enlace de WhatsApp con un solo mensaje para todas las casas que falta avisar
// (sin número: WhatsApp deja elegir el chat de Bocobay)
const fDia = iso => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long' });
export function enlaceWhatsApp(lista, nombre) {
  const hoyTxt = new Date().toDateString();
  const linea = p => {
    const cuando = p.confirmado?.fecha && new Date(p.confirmado.fecha).toDateString() !== hoyTxt ? ` (cambiado el ${fDia(p.confirmado.fecha)})` : '';
    return `• ${uname(p.unitId)}: ${p.pin}${cuando}`;
  };
  const una = lista.length === 1;
  const texto = `Hola, les escribe ${nombre || 'Ricardo'} de Porta al Sole.\n` +
    (una ? `Cambié el PIN de la puerta de esta casa:\n\n` : `Cambié el PIN de la puerta de estas ${lista.length} casas:\n\n`) +
    lista.map(linea).join('\n') + '\n\n' +
    (una ? `El anterior ya no funciona. Por favor úsenlo para los próximos huéspedes.\n¿Me confirman que lo recibieron? Gracias.`
         : `Los anteriores ya no funcionan. Por favor úsenlos para los próximos huéspedes.\n¿Me confirman que los recibieron? Gracias.`);
  return `https://wa.me/?text=${encodeURIComponent(texto)}`;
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
    const r = await fetch('/api/pines', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(Array.isArray(unitId) ? { accion, unitIds: unitId } : { accion, unitId }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
    window.dispatchEvent(new Event(EVENTO));
    if (accion === 'confirmar') window.dispatchEvent(new Event('ps:accesos-cambio'));
    return d;
  }, [token]);
  return { puede, datos, accion, esAdmin: user?.username === 'admin', nombre: user?.displayName || user?.username };
}

// Confirmación con el PIN a la vista, para que no se toque por error
async function confirmarCambio(accion, p, setMsg, setBusy) {
  if (!window.confirm(`¿Ya pusiste el PIN ${p.pin} en la cerradura de ${uname(p.unitId)}?\n\nSe guardará en la app. Después le avisas a Bocobay por WhatsApp.`)) return;
  setBusy(p.unitId);
  try { const d = await accion('confirmar', p.unitId); setMsg({ ok: true, txt: d.mensaje }); }
  catch (e) { setMsg({ ok: false, txt: e.message }); }
  setBusy(null);
}

const btnOk = { height: 40, padding: '0 14px', border: 'none', borderRadius: 11, background: 'var(--gold)', color: '#1a1208', fontWeight: 700, fontSize: 13, cursor: 'pointer', flexShrink: 0, fontFamily: 'var(--sans)' };
const btnWa = { ...btnOk, background: '#25a244', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', boxSizing: 'border-box' };

// Botón verde: abre WhatsApp con todas las casas que falta avisar (toque directo, así el
// iPhone no lo bloquea) y las anota como avisadas
function BotonWhatsApp({ lista, nombre, accion, setMsg, alto = 44, ancho }) {
  if (!lista.length) return null;
  return (
    <a href={enlaceWhatsApp(lista, nombre)} target="_blank" rel="noopener noreferrer" style={{ ...btnWa, height: alto, justifyContent: 'center', ...(ancho ? { width: '100%' } : {}) }}
      onClick={() => { setTimeout(() => { accion('avisado', lista.map(p => p.unitId)).catch(e => setMsg({ ok: false, txt: e.message })); }, 400); }}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm0 18.2a8.2 8.2 0 01-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1112 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 01-3.3-2.9c-.2-.4.2-.4.7-1.3a.4.4 0 000-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 3 3 0 00-.9 2.2 5.2 5.2 0 001.1 2.8 11.9 11.9 0 004.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 001.8-1.3 2.3 2.3 0 00.2-1.3c-.1-.1-.3-.2-.5-.3z"/></svg>
      {lista.length > 1 ? `Avisar a Bocobay (${lista.length} casas)` : 'Avisar a Bocobay por WhatsApp'}
    </a>
  );
}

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

export function TarjetaPines({ compacto = false }) {
  const { reservations } = useAuth();
  const { puede, datos, accion, nombre } = usePines();
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  const [verTodo, setVerTodo] = useState(false);
  const [detalle, setDetalle] = useState(false);
  if (!puede || !datos || !Array.isArray(datos.pines) || !datos.pines.length) return null;

  const pend = datos.pines.filter(p => !p.confirmado).map(p => ({ ...p, dia: diaSugerido(p.unitId, reservations) }))
    .sort((a, b) => a.dia.dias - b.dia.dias || a.unitId - b.unitId);
  const listos = datos.pines.filter(p => p.confirmado);
  const porAvisar = listos.filter(p => !p.confirmado.avisado);
  if (!pend.length && !porAvisar.length) return null;   // todo listo este mes

  const deHoy = pend.filter(p => p.dia.hoy), luego = pend.filter(p => !p.dia.hoy);

  // Versión corta (Inicio de Claudio): cuánto va y qué falta, en una línea
  if (compacto && !detalle) {
    const partes = [];
    if (porAvisar.length) partes.push(`${porAvisar.length} por avisar a Bocobay (lo envía Ricardo)`);
    if (deHoy.length) partes.push(`${deHoy.length} para cambiar hoy`);
    else if (pend.length) partes.push(`Próximo cambio: ${uname(pend[0].unitId)}, ${pend[0].dia.fecha ? fCorta(pend[0].dia.fecha) : '—'}`);
    return (
      <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '12px 15px', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1, textTransform: 'uppercase', color: 'var(--gold)' }}>🔑 PIN de {datos.nombreMes}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{listos.length} de {datos.pines.length} cambiados</div>
        </div>
        <div style={{ height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${listos.length / datos.pines.length * 100}%`, background: 'var(--done)', borderRadius: 3 }} />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, fontSize: 13, color: 'var(--text)', lineHeight: 1.4 }}>{partes.join(' · ')}</div>
          <button onClick={() => setDetalle(true)} style={{ background: 'none', border: 'none', color: 'var(--gold)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', padding: '6px 0', flexShrink: 0, fontFamily: 'var(--sans)' }}>Ver detalle ›</button>
        </div>
      </div>
    );
  }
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
        {busy === p.unitId ? 'Guardando…' : 'Ya lo cambié'}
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
      <Aviso msg={msg} onClose={() => setMsg(null)} />

      {/* Cambiados que todavía no se avisaron a Bocobay: un solo WhatsApp para todos */}
      {porAvisar.length > 0 && (
        <div style={{ background: 'rgba(37,162,68,.08)', border: '1px solid rgba(37,162,68,.3)', borderRadius: 12, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
          <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 700 }}>Falta avisar a Bocobay ({porAvisar.length})</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {porAvisar.map(p => (
              <span key={p.unitId} style={{ fontSize: 12.5, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '3px 8px', color: 'var(--text)' }}>
                {uname(p.unitId)} <b style={{ fontFamily: 'monospace', letterSpacing: 1, color: 'var(--gold)' }}>{p.pin}</b>
              </span>
            ))}
          </div>
          {pend.some(p => p.dia.hoy) && <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Si te faltan casas de hoy, cámbialas primero: así va todo en un solo mensaje.</div>}
          <BotonWhatsApp lista={porAvisar} nombre={nombre} accion={accion} setMsg={setMsg} ancho />
        </div>
      )}

      {pend.length > 0 && (deHoy.length > 0
        ? <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 600, marginTop: 2 }}>Para cambiar hoy ({deHoy.length})</div>
        : <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>Hoy ninguna casa queda libre. Próximo cambio: {uname(pend[0].unitId)}, {pend[0].dia.fecha ? fCorta(pend[0].dia.fecha) : '—'}.</div>)}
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
    </div>
  );
}

export function AvisoPinUnidad({ uid }) {
  const { reservations } = useAuth();
  const { puede, datos, accion, esAdmin, nombre } = usePines();
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);
  if (!puede || !datos || !Array.isArray(datos.pines)) return null;
  const p = datos.pines.find(x => Number(x.unitId) === Number(uid));
  if (!p) return null;
  const caja = { background: 'var(--surface)', borderRadius: 16, padding: '12px 14px', marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 };

  // Ya cambiado: falta (o no) el aviso por WhatsApp
  if (p.confirmado) {
    if (p.confirmado.avisado) return msg ? <div style={{ marginTop: 10 }}><Aviso msg={msg} onClose={() => setMsg(null)} /></div> : null;
    return (
      <div style={{ ...caja, border: '1.5px solid #25a244' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>🔑 PIN de {datos.nombreMes} · ya está en la cerradura</div>
            <div style={{ fontFamily: 'monospace', fontSize: 24, fontWeight: 700, letterSpacing: 4, color: 'var(--text)' }}>{p.pin}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Falta avisarle a Bocobay{(() => { const n = datos.pines.filter(x => x.confirmado && !x.confirmado.avisado).length; return n > 1 ? ` (va junto con ${n - 1} casa${n > 2 ? 's' : ''} más)` : ''; })()}</div>
          </div>
          <BotonWhatsApp lista={datos.pines.filter(x => x.confirmado && !x.confirmado.avisado)} nombre={nombre} accion={accion} setMsg={setMsg} />
        </div>
        <Aviso msg={msg} onClose={() => setMsg(null)} />
      </div>
    );
  }

  const dia = diaSugerido(p.unitId, reservations);
  return (
    <div style={{ ...caja, border: `1.5px solid ${dia.hoy ? 'var(--gold)' : 'var(--border)'}` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>🔑 PIN nuevo de {datos.nombreMes}</div>
          <div style={{ fontFamily: 'monospace', fontSize: 24, fontWeight: 700, letterSpacing: 4, color: 'var(--text)' }}>{p.pin}</div>
          <div style={{ fontSize: 12, color: dia.hoy ? 'var(--done)' : 'var(--muted)', fontWeight: dia.hoy ? 700 : 500 }}>
            {dia.fecha ? `Cambiar ${dia.hoy ? 'hoy' : dia.dias === 1 ? 'mañana' : 'el ' + fCorta(dia.fecha)} · ${dia.nota}` : dia.nota}
          </div>
        </div>
        <button disabled={busy === p.unitId} onClick={() => confirmarCambio(accion, p, setMsg, setBusy)} style={{ ...btnOk, height: 44, opacity: busy ? .6 : 1 }}>
          {busy ? 'Guardando…' : 'Ya lo cambié'}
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

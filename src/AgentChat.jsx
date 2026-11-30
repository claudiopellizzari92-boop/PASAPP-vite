// src/AgentChat.jsx — Chat del Agente IA de Porta al Sole — v2.4
// v2.4: ventana ❄️ "Por aprobar" (aceptar o posponer lo que propone el agente) y ☀️ "Resumen del día"
//       (sale la 1ª vez que se abre la app cada día; en Inicio hay botones para volver a verlos)
// v2.3: ventana 🎁 Novedades al entrar (si hay algo sin ver) + botón 🎁 en el asistente para verlas de nuevo
// v2.2: historial de conversaciones 🕘 (cada uno ve lo suyo; el admin ve todo, lee las de Ricardo y puede borrar)
// v2.1: muestra en verde lo que el servidor confirma que se guardó (✅ Tarea #… creada)
// v2.0: sugerencias según el rol (supervisor / técnico) y dictado por voz 🎤
import React, { useState, useRef, useEffect } from 'react';

const SUGERENCIAS = {
  supervisor: [
    '¿Qué tareas están atrasadas?',
    '¿Qué hizo Ricardo esta semana?',
    '¿Qué check-ins hay en los próximos 3 días y tienen algo pendiente?',
    '¿Hay algún consumo anormal de agua o luz?',
  ],
  tecnico: [
    '¿Qué tengo pendiente hoy?',
    'Anota una fuga en el baño del N2 de PAS 8',
    'El A/C de PAS 15 gotea, ¿qué reviso?',
    '¿Qué unidades tienen check-in mañana?',
  ],
};

// Reconocimiento de voz del navegador (gratis). Si no existe, el botón no aparece.
const SpeechRec = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

// Identificador de conversación (se guarda en el historial)
const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

const fechaCorta = iso => {
  try {
    const d = new Date(iso), hoy = new Date();
    const mismoDia = d.toDateString() === hoy.toDateString();
    return mismoDia
      ? d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('es', { day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  } catch { return ''; }
};

export default function AgentChat({ token, onChanged, tab }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState([]);
  const [convId, setConvId] = useState(nuevoId);
  const [soloLectura, setSoloLectura] = useState(null); // nombre del dueño si es una conversación ajena (admin)
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [rol, setRol] = useState(null);
  const [conHistorial, setConHistorial] = useState(false);
  const [vista, setVista] = useState('chat'); // 'chat' | 'historial'
  const [convs, setConvs] = useState(null);
  const [cargandoHist, setCargandoHist] = useState(false);
  const [listening, setListening] = useState(false);
  const [novedades, setNovedades] = useState(null);   // { lista, ultima, soloNuevas }
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const recRef = useRef(null);
  const baseRef = useRef('');

  const auth = { Authorization: `Bearer ${token}` };
  const esAdmin = rol === 'supervisor';

  useEffect(() => { if (vista === 'chat') endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, busy, open, vista]);
  useEffect(() => { if (open && vista === 'chat' && !soloLectura) setTimeout(() => inputRef.current?.focus(), 150); }, [open, vista, soloLectura]);

  // Preguntar el rol (y si hay historial) al abrir el chat por primera vez
  useEffect(() => {
    if (!open || rol || !token) return;
    fetch('/api/agent', { headers: auth })
      .then(r => r.ok ? r.json() : null)
      .then(d => { setRol(d?.rol || 'tecnico'); setConHistorial(!!d?.historial); })
      .catch(() => setRol('tecnico'));
  }, [open, rol, token]);

  // Novedades: al entrar a la app, mostrar las que el usuario aún no vio
  const cargarNovedades = async (todas = false) => {
    try {
      const r = await fetch('/api/novedades', { headers: auth });
      if (!r.ok) return;
      const d = await r.json();
      const lista = todas ? d.novedades : (d.novedades || []).filter(n => (d.noVistas || []).includes(n.id));
      if (lista.length) setNovedades({ lista, ultima: d.ultima, soloNuevas: !todas });
    } catch {}
  };
  useEffect(() => { if (token) cargarNovedades(false); }, [token]);

  // ── Propuestas del agente que esperan aprobación ──
  const [propuestas, setPropuestas] = useState([]);
  const [propOpen, setPropOpen] = useState(false);
  const [posponiendo, setPosponiendo] = useState(null);   // id de la propuesta con el selector abierto
  const [fechaPosp, setFechaPosp] = useState('');
  const [propMsg, setPropMsg] = useState('');
  const [propBusy, setPropBusy] = useState(false);
  const cargarPropuestas = async (abrir) => {
    try {
      const r = await fetch('/api/propuestas', { headers: auth });
      if (!r.ok) return;
      const d = await r.json();
      setPropuestas(d.propuestas || []);
      if (abrir && (d.propuestas || []).length) setPropOpen(true);
    } catch {}
  };
  useEffect(() => { if (token) cargarPropuestas(true); }, [token]);
  const hoyISO = () => new Date().toLocaleDateString('en-CA');
  const sumarDias = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
  const responderPropuesta = async (p, accion, hasta) => {
    setPropBusy(true); setPropMsg('');
    try {
      const r = await fetch('/api/propuestas', { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ id: p.id, accion, hasta }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
      setPropMsg(d.mensaje || 'Listo');
      setPosponiendo(null); setFechaPosp('');
      const resto = propuestas.filter(x => x.id !== p.id);
      setPropuestas(resto);
      if (accion === 'aceptar' && onChanged) onChanged();
      if (!resto.length) setTimeout(() => { setPropOpen(false); setPropMsg(''); }, 1600);
    } catch (e) { setPropMsg(`⚠️ ${e.message}`); }
    setPropBusy(false);
  };

  // ── Resumen del día ──
  const [resumen, setResumen] = useState(null);   // { fecha, texto, error, mensual, esDeHoy }
  const [resumenOpen, setResumenOpen] = useState(false);
  const cargarResumen = async (abrir) => {
    try {
      const r = await fetch('/api/resumen', { headers: auth });
      if (!r.ok) return;
      const d = await r.json();
      setResumen(d);
      if (abrir === 'siempre' || (abrir && d.esDeHoy && !d.visto && (d.texto || d.error))) setResumenOpen(true);
    } catch {}
  };
  useEffect(() => { if (token) cargarResumen(true); }, [token]);
  const cerrarResumen = async () => {
    setResumenOpen(false);
    if (resumen?.esDeHoy) { try { await fetch('/api/resumen', { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ visto: 1 }) }); } catch {} }
  };
  const fechaLargaES = iso => { try { return new Date(`${iso}T12:00:00`).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }); } catch { return iso; } };
  const cerrarNovedades = async () => {
    const n = novedades; setNovedades(null);
    if (n?.soloNuevas) {
      try { await fetch('/api/novedades', { method: 'POST', headers: { 'Content-Type': 'application/json', ...auth }, body: JSON.stringify({ visto: n.ultima }) }); } catch {}
    }
  };

  const ventanaNovedades = novedades && (
    <div style={{ position: 'absolute', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 18 }}>
      <div style={{ width: '100%', maxWidth: 400, maxHeight: '85%', display: 'flex', flexDirection: 'column', background: 'var(--surface)', color: 'var(--text)', borderRadius: 16, boxShadow: '0 12px 40px rgba(0,0,0,.4)', overflow: 'hidden' }}>
        <div style={{ padding: '16px 18px 10px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontFamily: 'var(--serif)', fontWeight: 700, fontSize: 19, color: 'var(--gold)' }}>🎁 Novedades</div>
          <div style={{ fontSize: 12, opacity: .65 }}>{novedades.soloNuevas ? 'Lo nuevo en la app desde tu última visita' : 'Todas las novedades de la app'}</div>
        </div>
        <div style={{ overflowY: 'auto', padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {novedades.lista.map(n => (
            <div key={n.id}>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>{n.titulo}</div>
              <div style={{ fontSize: 11, opacity: .55, marginBottom: 5 }}>{n.fecha}</div>
              <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {n.puntos.map((p, i) => <li key={i} style={{ fontSize: 13.5, lineHeight: 1.45 }}>{p}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <div style={{ padding: 14, borderTop: '1px solid var(--border)' }}>
          <button onClick={cerrarNovedades} style={{ width: '100%', padding: 12, border: 'none', borderRadius: 10, background: 'var(--gold)', color: '#1a1208', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'var(--sans)' }}>Entendido</button>
        </div>
      </div>
    </div>
  );

  const tarjeta = { width: '100%', maxWidth: 420, maxHeight: '86%', display: 'flex', flexDirection: 'column', background: 'var(--surface)', color: 'var(--text)', borderRadius: 16, boxShadow: '0 12px 40px rgba(0,0,0,.4)', overflow: 'hidden' };
  const fondo = { position: 'absolute', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 };
  const chip = activo => ({ padding: '6px 10px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'var(--sans)',
    border: `1.5px solid ${activo ? 'var(--gold)' : 'var(--border)'}`, background: activo ? 'var(--gold-dim)' : 'transparent', color: 'var(--text)' });

  const ventanaPropuestas = propOpen && (
    <div style={fondo}>
      <div style={tarjeta}>
        <div style={{ padding: '16px 18px 10px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontFamily: 'var(--serif)', fontWeight: 700, fontSize: 19, color: 'var(--gold)' }}>❄️ Por aprobar</div>
          <div style={{ fontSize: 12, opacity: .65 }}>El agente propone crear estas tareas. Acepta o pospón.</div>
        </div>
        <div style={{ overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {propMsg && <div style={{ fontSize: 13, fontWeight: 600, padding: '8px 10px', borderRadius: 8, background: propMsg.startsWith('⚠️') ? 'rgba(184,50,50,.12)' : 'rgba(45,110,78,.13)', color: propMsg.startsWith('⚠️') ? '#b83232' : 'var(--done, #2d6e4e)' }}>{propMsg}</div>}
          {!propuestas.length && !propMsg && <div style={{ fontSize: 13, opacity: .6 }}>No hay nada pendiente de aprobar.</div>}
          {propuestas.map(p => (
            <div key={p.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>{p.unidad} · {p.titulo}</div>
              <div style={{ fontSize: 12, opacity: .7, marginTop: 3, lineHeight: 1.45 }}>
                Último mantenimiento: <b>{p.ultimo || 'sin registro'}</b>{p.ultimaTarea ? ` (${p.ultimaTarea})` : ''}<br/>
                Tocaba: <b>{p.proximo || '—'}</b>
              </div>
              {posponiendo !== p.id ? (
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button disabled={propBusy} onClick={() => responderPropuesta(p, 'aceptar')}
                    style={{ flex: 1, padding: 10, border: 'none', borderRadius: 9, background: 'var(--gold)', color: '#1a1208', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>✅ Aceptar</button>
                  <button disabled={propBusy} onClick={() => { setPosponiendo(p.id); setFechaPosp(sumarDias(30)); }}
                    style={{ flex: 1, padding: 10, borderRadius: 9, background: 'transparent', border: '1.5px solid var(--border)', color: 'var(--text)', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>⏸ Posponer</button>
                </div>
              ) : (
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>¿Hasta cuándo?</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {[['1 semana', 7], ['2 semanas', 14], ['1 mes', 30], ['3 meses', 90], ['4 meses', 120]].map(([t, n]) => (
                      <button key={n} onClick={() => setFechaPosp(sumarDias(n))} style={chip(fechaPosp === sumarDias(n))}>{t}</button>
                    ))}
                  </div>
                  <input type="date" value={fechaPosp} min={sumarDias(1)} onChange={e => setFechaPosp(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1.5px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 14, marginBottom: 8 }} />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button disabled={propBusy || !fechaPosp || fechaPosp <= hoyISO()} onClick={() => responderPropuesta(p, 'posponer', fechaPosp)}
                      style={{ flex: 1, padding: 10, border: 'none', borderRadius: 9, background: 'var(--gold)', color: '#1a1208', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>Posponer hasta {fechaPosp || '…'}</button>
                    <button onClick={() => setPosponiendo(null)} style={{ padding: '10px 12px', borderRadius: 9, background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', fontSize: 13, cursor: 'pointer' }}>Volver</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
        <div style={{ padding: 12, borderTop: '1px solid var(--border)' }}>
          <button onClick={() => { setPropOpen(false); setPropMsg(''); setPosponiendo(null); }}
            style={{ width: '100%', padding: 10, borderRadius: 10, background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', fontSize: 13, cursor: 'pointer' }}>
            {propuestas.length ? 'Más tarde' : 'Cerrar'}
          </button>
        </div>
      </div>
    </div>
  );

  const ventanaResumen = resumenOpen && resumen && (
    <div style={fondo}>
      <div style={tarjeta}>
        <div style={{ padding: '16px 18px 10px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontFamily: 'var(--serif)', fontWeight: 700, fontSize: 19, color: 'var(--gold)' }}>☀️ Resumen del día</div>
          <div style={{ fontSize: 12, opacity: .65, textTransform: 'capitalize' }}>
            {resumen.fecha ? fechaLargaES(resumen.fecha) : 'Todavía no hay resumen'}{resumen.fecha && !resumen.esDeHoy ? ' (el de hoy aún no está listo)' : ''}
          </div>
        </div>
        <div style={{ overflowY: 'auto', padding: '14px 18px', fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {resumen.error && <div style={{ color: '#b83232', fontWeight: 600, marginBottom: 8 }}>⚠️ El resumen no se pudo generar: {resumen.error}</div>}
          {resumen.texto || (!resumen.error && 'El agente prepara el resumen cada madrugada. Vuelve a mirar más tarde.')}
          {resumen.mensual && (
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>{resumen.mensual}</div>
          )}
        </div>
        <div style={{ padding: 12, borderTop: '1px solid var(--border)' }}>
          <button onClick={cerrarResumen} style={{ width: '100%', padding: 12, border: 'none', borderRadius: 10, background: 'var(--gold)', color: '#1a1208', fontWeight: 700, fontSize: 14, cursor: 'pointer', fontFamily: 'var(--sans)' }}>Entendido</button>
        </div>
      </div>
    </div>
  );

  // Una ventana a la vez: novedades → por aprobar → resumen
  const ventanaActiva = ventanaNovedades || ventanaPropuestas || ventanaResumen || null;

  // Botones en Inicio para volver a ver el resumen o lo pendiente de aprobar
  const pastilla = { padding: '8px 12px', borderRadius: 20, border: '1px solid var(--gold)', background: 'var(--surface)', color: 'var(--text)', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', boxShadow: '0 3px 12px rgba(0,0,0,.18)', fontFamily: 'var(--sans)', whiteSpace: 'nowrap' };
  const botonesInicio = tab === 'dashboard' && (
    <div style={{ position: 'absolute', left: 16, bottom: 'calc(var(--nav-h, 64px) + 20px)', zIndex: 890, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'flex-start' }}>
      {propuestas.length > 0 && (
        <button onClick={() => { setPropMsg(''); setPropOpen(true); }} style={{ ...pastilla, background: 'var(--gold)', color: '#1a1208' }}>❄️ {propuestas.length} por aprobar</button>
      )}
      <button onClick={() => cargarResumen('siempre')} style={pastilla}>☀️ Resumen del día</button>
    </div>
  );

  // Detener el micrófono al cerrar el chat
  useEffect(() => { if (!open) stopMic(); }, [open]);

  const startMic = () => {
    if (!SpeechRec || listening) return;
    const rec = new SpeechRec();
    rec.lang = 'es-ES';
    rec.interimResults = true;
    rec.continuous = false;
    baseRef.current = input ? input.trim() + ' ' : '';
    rec.onresult = e => {
      let txt = '';
      for (let i = 0; i < e.results.length; i++) txt += e.results[i][0].transcript;
      setInput(baseRef.current + txt);
    };
    rec.onend = () => { setListening(false); recRef.current = null; };
    rec.onerror = () => { setListening(false); recRef.current = null; };
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };
  const stopMic = () => { try { recRef.current?.stop(); } catch {} setListening(false); };

  const nuevaConversacion = () => {
    setMsgs([]); setConvId(nuevoId()); setSoloLectura(null); setVista('chat');
  };

  const abrirHistorial = async () => {
    setVista('historial'); setCargandoHist(true);
    try {
      const r = await fetch('/api/agent?historial=1', { headers: auth });
      const d = await r.json();
      setConvs(d.conversaciones || []);
    } catch { setConvs([]); }
    setCargandoHist(false);
  };

  const abrirConversacion = async (c) => {
    setCargandoHist(true);
    try {
      const r = await fetch(`/api/agent?conv=${encodeURIComponent(c.id)}`, { headers: auth });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'No se pudo abrir');
      setMsgs(d.mensajes || []);
      setConvId(d.id);
      setSoloLectura(d.soloLectura ? d.nombre : null);
      setVista('chat');
    } catch (e) { alert(e.message); }
    setCargandoHist(false);
  };

  const borrarConversacion = async (c) => {
    if (!window.confirm(`¿Borrar la conversación "${c.titulo}"? No se puede deshacer.`)) return;
    const r = await fetch(`/api/agent?conv=${encodeURIComponent(c.id)}`, { method: 'DELETE', headers: auth });
    if (r.ok) {
      setConvs(list => (list || []).filter(x => x.id !== c.id));
      if (c.id === convId) nuevaConversacion();
    }
  };

  const send = async (texto) => {
    stopMic();
    const content = (texto ?? input).trim();
    if (!content || busy || soloLectura) return;
    const next = [...msgs, { role: 'user', content }];
    setMsgs(next);
    setInput('');
    setBusy(true);
    try {
      const r = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...auth },
        body: JSON.stringify({
          convId,
          messages: next.filter(m => !m.error).map(m => ({ role: m.role, content: m.content, ...(m.acciones?.length ? { acciones: m.acciones } : {}) })),
        }),
      });
      const d = await r.json().catch(() => ({ error: `Error ${r.status}` }));
      if (!r.ok) throw new Error(d.error || `Error ${r.status}`);
      setMsgs(m => [...m, { role: 'assistant', content: d.reply, acciones: d.acciones || [] }]);
      if (d.changed && onChanged) onChanged();
    } catch (e) {
      setMsgs(m => [...m, { role: 'assistant', content: `⚠️ ${e.message}`, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const fab = {
    position: 'absolute', right: 16, bottom: 'calc(var(--nav-h, 64px) + 16px)', zIndex: 900,
    width: 54, height: 54, borderRadius: '50%', border: 'none', cursor: 'pointer',
    background: 'linear-gradient(135deg, var(--gold2), var(--gold))', color: '#1a1208',
    boxShadow: '0 6px 20px rgba(201,150,58,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center',
  };

  if (!open) return (<>
    {ventanaActiva}
    {botonesInicio}
    <button style={fab} onClick={() => setOpen(true)} aria-label="Asistente IA">
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z"/>
      </svg>
    </button>
  </>);

  const sugerencias = SUGERENCIAS[rol] || [];
  const intro = rol === 'supervisor'
    ? 'Puedo revisar tareas, atrasos, reservas y consumos, y detectar problemas. Si me pides crear o cambiar algo, te pido confirmación.'
    : 'Puedo anotar tareas, actualizarlas, ayudarte a diagnosticar fallas y decirte qué tienes pendiente. Toca 🎤 para hablar en vez de escribir. Cuando guardo algo, aparece un recuadro verde ✅.';

  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 1000, background: 'var(--bg)', display: 'flex', flexDirection: 'column' }}>
      {/* HEADER */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 14px 12px', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
        {vista === 'historial' ? (
          <button onClick={() => setVista('chat')} style={{ ...btnGhost, fontSize: 16, padding: '2px 10px' }} aria-label="Volver">←</button>
        ) : (
          <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--gold-dim)', color: 'var(--gold)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 17 }}>✦</div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontFamily: 'var(--serif)', fontWeight: 700, fontSize: 17, color: 'var(--gold)' }}>{vista === 'historial' ? 'Historial' : 'Asistente'}</div>
          <div style={{ fontSize: 11, opacity: .6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {vista === 'historial' ? (esAdmin ? 'Todas las conversaciones' : 'Tus conversaciones') : 'Mantenimiento Porta al Sole'}
          </div>
        </div>
        {vista === 'chat' && (
          <button onClick={() => cargarNovedades(true)} disabled={busy} style={btnGhost} aria-label="Novedades">🎁</button>
        )}
        {vista === 'chat' && conHistorial && (
          <button onClick={abrirHistorial} disabled={busy} style={btnGhost} aria-label="Historial">🕘</button>
        )}
        {vista === 'chat' && (msgs.length > 0 || soloLectura) && (
          <button onClick={nuevaConversacion} disabled={busy} style={btnGhost}>Nuevo</button>
        )}
        <button onClick={() => setOpen(false)} style={{ ...btnGhost, fontSize: 18, padding: '2px 10px' }} aria-label="Cerrar">✕</button>
      </div>

      {/* HISTORIAL */}
      {vista === 'historial' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {cargandoHist && <div style={{ fontSize: 13, opacity: .6 }}>Cargando…</div>}
          {!cargandoHist && convs && convs.length === 0 && <div style={{ fontSize: 13, opacity: .6 }}>Todavía no hay conversaciones guardadas.</div>}
          {!cargandoHist && (convs || []).map(c => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'stretch', gap: 6 }}>
              <button onClick={() => abrirConversacion(c)} style={{
                flex: 1, textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer', fontFamily: 'var(--sans)',
                border: `1.5px solid ${c.id === convId ? 'var(--gold)' : 'var(--border)'}`, background: 'var(--surface)', color: 'var(--text)',
              }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{c.titulo}</div>
                <div style={{ fontSize: 11, opacity: .6, marginTop: 3 }}>
                  {esAdmin && <span style={{ color: c.propia ? 'var(--gold)' : 'inherit', fontWeight: 600 }}>{c.propia ? 'Tú' : c.nombre} · </span>}
                  {fechaCorta(c.actualizada)} · {c.mensajes} mensajes
                </div>
              </button>
              {esAdmin && (
                <button onClick={() => borrarConversacion(c)} style={{ ...btnGhost, padding: '0 10px' }} aria-label="Borrar">🗑</button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* MENSAJES */}
      {vista === 'chat' && (
        <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {soloLectura && (
            <div style={{ fontSize: 12, padding: '8px 10px', borderRadius: 8, background: 'var(--gold-dim)', color: 'var(--text)' }}>
              👁 Conversación de <b>{soloLectura}</b> (solo lectura)
            </div>
          )}
          {msgs.length === 0 && !soloLectura && (
            <div style={{ marginTop: 20 }}>
              <div style={{ fontSize: 14, opacity: .75, marginBottom: 14, lineHeight: 1.5 }}>{rol ? intro : 'Cargando…'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {sugerencias.map(s => (
                  <button key={s} onClick={() => send(s)} style={{ textAlign: 'left', padding: '11px 13px', borderRadius: 10, border: '1.5px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 13, cursor: 'pointer', fontFamily: 'var(--sans)' }}>{s}</button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} style={{
              alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '86%',
              padding: '10px 13px', borderRadius: 14, fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              ...(m.role === 'user'
                ? { background: 'var(--gold)', color: '#1a1208', borderBottomRightRadius: 4 }
                : { background: 'var(--surface)', color: m.error ? '#b83232' : 'var(--text)', border: '1px solid var(--border)', borderBottomLeftRadius: 4 }),
            }}>
              {formatear(m.content)}
              {m.acciones?.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {m.acciones.map((a, j) => (
                    <div key={j} style={{
                      fontSize: 12.5, fontWeight: 600, padding: '6px 9px', borderRadius: 8,
                      background: a.startsWith('❌') ? 'rgba(184,50,50,.12)' : 'rgba(45,110,78,.13)',
                      color: a.startsWith('❌') ? '#b83232' : 'var(--done, #2d6e4e)',
                    }}>{a}</div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {busy && (
            <div style={{ alignSelf: 'flex-start', padding: '10px 14px', borderRadius: 14, background: 'var(--surface)', border: '1px solid var(--border)', fontSize: 13, opacity: .7 }}>Pensando…</div>
          )}
          <div ref={endRef} />
        </div>
      )}

      {/* INPUT */}
      {vista === 'chat' && !soloLectura && (
        <div style={{ display: 'flex', gap: 8, padding: '10px 12px calc(10px + env(safe-area-inset-bottom))', background: 'var(--surface)', borderTop: '1px solid var(--border)' }}>
          {SpeechRec && (
            <button onClick={listening ? stopMic : startMic} disabled={busy} aria-label={listening ? 'Detener dictado' : 'Dictar por voz'} style={{
              width: 44, borderRadius: 12, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: listening ? 'none' : '1.5px solid var(--border)',
              background: listening ? '#b83232' : 'var(--bg)', color: listening ? '#fff' : 'var(--gold)',
              animation: listening ? 'agentPulse 1.2s ease-in-out infinite' : 'none',
            }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0014 0v-1M12 18v4M8 22h8"/>
              </svg>
            </button>
          )}
          <textarea
            ref={inputRef} rows={1} value={input} placeholder={listening ? 'Escuchando…' : 'Escribe tu consulta…'}
            onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
            style={{ flex: 1, resize: 'none', maxHeight: 110, padding: '10px 12px', borderRadius: 12, border: '1.5px solid var(--border)', background: 'var(--bg)', color: 'var(--text)', fontSize: 15, fontFamily: 'var(--sans)', outline: 'none' }}
          />
          <button onClick={() => send()} disabled={busy || !input.trim()} style={{
            width: 44, borderRadius: 12, border: 'none', cursor: 'pointer', background: 'var(--gold)', color: '#1a1208',
            opacity: busy || !input.trim() ? .45 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }} aria-label="Enviar">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/></svg>
          </button>
        </div>
      )}
      {ventanaActiva}
      <style>{`@keyframes agentPulse{0%,100%{opacity:1}50%{opacity:.55}}`}</style>
    </div>
  );
}

const btnGhost = { background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: 8, padding: '5px 10px', fontSize: 12, cursor: 'pointer', fontFamily: 'var(--sans)' };

// Negritas **texto** simples
function formatear(txt) {
  return String(txt).split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : p
  );
}

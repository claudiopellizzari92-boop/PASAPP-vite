// src/ActivarAvisos.jsx — Porta al Sole · 2026-12-01
// Tarjeta del Inicio para activar los avisos (notificaciones) en este celular.
// Se muestra solo si el celular todavía no los tiene activados. Al activarlos se
// manda un aviso de prueba. Los avisos los envía el servidor (servidor/routes/avisos.ts)
// y los muestra public/sw.js.
import React, { useState, useEffect } from 'react';
import { useAuth } from './nucleo.jsx';

const soportado = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const esIOS = () => /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalada = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const leer = k => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

function claveABytes(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}

export function ActivarAvisos() {
  const { authFetch, user } = useAuth();
  const [estado, setEstado] = useState('revisando');   // revisando | ofrecer | ios | bloqueado | listo | oculto
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    (async () => {
      const pospuesto = Number(leer('ps_avisos_despues') || 0);
      if (Date.now() < pospuesto) { setEstado('oculto'); return; }
      if (!soportado()) { setEstado(esIOS() && !instalada() ? 'ios' : 'oculto'); return; }
      if (Notification.permission === 'denied') { setEstado('bloqueado'); return; }
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === 'granted') {
          // Ya activado: se vuelve a registrar por si cambió el usuario en este celular
          authFetch('/avisos/suscribir', { method:'POST', body: JSON.stringify({ suscripcion: sub.toJSON() }) }).catch(() => {});
          setEstado('oculto'); return;
        }
      } catch {}
      setEstado('ofrecer');
    })();
  }, [authFetch, user?.username]);

  const activar = async () => {
    setBusy(true); setMsg('');
    try {
      const permiso = await Notification.requestPermission();
      if (permiso !== 'granted') { setEstado(permiso === 'denied' ? 'bloqueado' : 'ofrecer'); setBusy(false); return; }
      const rc = await authFetch('/avisos/clave');
      if (!rc.ok) throw new Error('El servidor no respondió');
      const { clave } = await rc.json();
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveABytes(clave) });
      const rs = await authFetch('/avisos/suscribir', { method:'POST', body: JSON.stringify({ suscripcion: sub.toJSON() }) });
      if (!rs.ok) throw new Error('No se pudo registrar este celular');
      await authFetch('/avisos/prueba', { method:'POST' });
      setEstado('listo');
      setTimeout(() => setEstado('oculto'), 6000);
    } catch (e) { setMsg(e.message || 'No se pudieron activar los avisos'); }
    setBusy(false);
  };
  const despues = () => { guardar('ps_avisos_despues', String(Date.now() + 7 * 86400000)); setEstado('oculto'); };

  if (estado === 'revisando' || estado === 'oculto') return null;
  const caja = { background:'var(--surface)', border:'1.5px solid var(--gold)', borderRadius: 16, padding:'12px 15px', marginBottom: 12, display:'flex', flexDirection:'column', gap: 8 };
  const titulo = <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1, textTransform:'uppercase', color:'var(--gold)' }}>🔔 Avisos en este celular</div>;
  const ahoraNo = <button onClick={despues} style={{ background:'none', border:'none', color:'var(--muted)', fontSize: 13, cursor:'pointer', padding:'6px 4px', fontFamily:'var(--sans)' }}>Ahora no</button>;

  if (estado === 'listo') return (
    <div style={caja}>{titulo}<div style={{ fontSize: 14, color:'var(--done)', fontWeight: 600 }}>✓ Listo. Te mandamos un aviso de prueba.</div></div>
  );
  if (estado === 'ios') return (
    <div style={caja}>{titulo}
      <div style={{ fontSize: 13.5, color:'var(--text)', lineHeight: 1.45 }}>En el iPhone los avisos funcionan solo con la app instalada: en Safari toca <b>Compartir</b> → <b>Agregar a inicio</b>, ábrela desde ese ícono y aquí aparecerá el botón para activarlos.</div>
      <div>{ahoraNo}</div>
    </div>
  );
  if (estado === 'bloqueado') return (
    <div style={caja}>{titulo}
      <div style={{ fontSize: 13.5, color:'var(--text)', lineHeight: 1.45 }}>Los avisos están bloqueados para esta app. Para recibirlos, permite las notificaciones de <b>portaalsole.vercel.app</b> en los ajustes del navegador o del teléfono.</div>
      <div>{ahoraNo}</div>
    </div>
  );
  return (
    <div style={caja}>{titulo}
      <div style={{ fontSize: 13.5, color:'var(--text)', lineHeight: 1.45 }}>
        {user?.username === 'admin'
          ? 'Recibe un aviso cuando Ricardo cierre una tarea urgente o cuando llegue un huésped a una casa con algo urgente pendiente.'
          : 'Recibe cada mañana el resumen del día (revisiones, PIN para cambiar, tareas vencidas) y un aviso si llega un huésped a una casa con algo urgente.'}
      </div>
      {msg && <div style={{ fontSize: 13, color:'var(--urgent)', fontWeight: 600 }}>⚠ {msg}</div>}
      <div style={{ display:'flex', alignItems:'center', gap: 8 }}>
        <button onClick={activar} disabled={busy} style={{ height: 42, padding:'0 16px', border:'none', borderRadius: 11, background:'var(--gold)', color:'#1a1208', fontWeight: 700, fontSize: 14, cursor:'pointer', fontFamily:'var(--sans)' }}>{busy ? 'Activando…' : 'Activar avisos'}</button>
        {ahoraNo}
      </div>
    </div>
  );
}

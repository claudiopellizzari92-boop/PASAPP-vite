// src/FichaEquipos.jsx — Porta al Sole · 2026-12-01
// Ficha de equipos por casa: A/C, calentador, nevera, lavadora… con marca, modelo,
// número de serie, fecha de compra, garantía y foto de la placa.
//   <EquiposUnidad uid/>   pestaña «Equipos» dentro de la ficha de la unidad
//   <GarantiasProximas/>   aviso en «Resumen general» con las garantías que vencen pronto
// Los datos viven en la tabla «equipos» del servidor (servidor/routes/equipos.ts).
import React, { useState, useEffect, useCallback } from 'react';
import { uname, useAuth, compressImage } from './nucleo.jsx';

export const TIPOS = [
  { id:'A/C',            ico:'❄️' },
  { id:'Calentador',     ico:'🔥' },
  { id:'Nevera',         ico:'🧊' },
  { id:'Cocina / horno', ico:'🍳' },
  { id:'Microondas',     ico:'📡' },
  { id:'Lavadora',       ico:'🌀' },
  { id:'Secadora',       ico:'👕' },
  { id:'Lavavajillas',   ico:'🍽️' },
  { id:'TV',             ico:'📺' },
  { id:'Otro',           ico:'🔧' },
];
const icoDe = t => (TIPOS.find(x => x.id === t) || TIPOS[TIPOS.length - 1]).ico;
const hoyISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const fLarga = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('es', { day:'numeric', month:'short', year:'numeric' }).replace(/\./g, '') : '';
const diasHasta = iso => Math.round((new Date(iso + 'T12:00:00') - new Date(hoyISO() + 'T12:00:00')) / 86400000);
const sumarAnios = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setFullYear(d.getFullYear() + n); return d.toISOString().slice(0, 10); };

// Estado de la garantía para mostrar
export function estadoGarantia(e) {
  if (!e.garantiaHasta) return null;
  const d = diasHasta(e.garantiaHasta);
  if (d < 0)   return { txt: `Garantía vencida (${fLarga(e.garantiaHasta)})`, col: 'var(--muted)', bg: 'rgba(139,115,85,.12)', dias: d };
  if (d <= 60) return { txt: d === 0 ? 'La garantía vence hoy' : `Garantía vence en ${d} día${d > 1 ? 's' : ''}`, col: 'var(--urgent)', bg: 'rgba(184,50,50,.1)', dias: d };
  return { txt: `En garantía hasta ${fLarga(e.garantiaHasta)}`, col: 'var(--done)', bg: 'rgba(45,110,78,.1)', dias: d };
}

// Carga compartida de equipos (una sola vez por pantalla abierta)
function useEquipos() {
  const { authFetch } = useAuth();
  const [lista, setLista] = useState(null);   // null cargando · false error
  const cargar = useCallback(async () => {
    try { const r = await authFetch('/equipos'); setLista(r.ok ? await r.json() : false); }
    catch { setLista(false); }
  }, [authFetch]);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { const f = () => cargar(); window.addEventListener('ps:equipos-cambio', f); return () => window.removeEventListener('ps:equipos-cambio', f); }, [cargar]);
  return { lista, cargar };
}

function FormEquipo({ uid, equipo, onClose, onGuardado }) {
  const { authFetch } = useAuth();
  const [f, setF] = useState(() => ({
    tipo: equipo?.tipo || 'A/C', ubicacion: equipo?.ubicacion || '', marca: equipo?.marca || '', modelo: equipo?.modelo || '',
    serie: equipo?.serie || '', fechaCompra: equipo?.fechaCompra || '', garantiaHasta: equipo?.garantiaHasta || '',
    proveedor: equipo?.proveedor || '', notas: equipo?.notas || '', fotoUrl: equipo?.fotoUrl || null,
  }));
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));

  const subirFoto = async file => {
    if (!file) return;
    setBusy('foto'); setErr('');
    try {
      const data = await compressImage(file, 1600, 0.82);
      const rf = await authFetch('/equipos/firma', { method:'POST', body:'{}' });
      if (!rf.ok) throw new Error();
      const s = await rf.json();
      const fd = new FormData();
      fd.append('file', data); fd.append('api_key', s.apiKey); fd.append('timestamp', String(s.timestamp));
      fd.append('signature', s.signature); fd.append('folder', s.folder); fd.append('public_id', s.public_id);
      const ru = await fetch(`https://api.cloudinary.com/v1_1/${s.cloudName}/image/upload`, { method:'POST', body: fd });
      const up = await ru.json();
      if (!up.secure_url) throw new Error();
      set('fotoUrl', up.secure_url);
    } catch { setErr('No se pudo subir la foto. Prueba de nuevo.'); }
    setBusy('');
  };

  const guardar = async () => {
    setBusy('guardar'); setErr('');
    const body = { ...f, unitId: Number(uid), fechaCompra: f.fechaCompra || null, garantiaHasta: f.garantiaHasta || null };
    try {
      const r = await authFetch(equipo ? `/equipos/${equipo.id}` : '/equipos', { method: equipo ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      onGuardado();
    } catch (e) { setErr(e.message); }
    setBusy('');
  };
  const borrar = async () => {
    if (!window.confirm(`¿Borrar ${f.tipo}${f.ubicacion ? ' · ' + f.ubicacion : ''} de ${uname(uid)}?`)) return;
    setBusy('borrar');
    const r = await authFetch(`/equipos/${equipo.id}`, { method:'DELETE' });
    if (r.ok || r.status === 204) onGuardado(); else { setErr('No se pudo borrar.'); setBusy(''); }
  };

  const campo = (k, lbl, ph, extra = {}) => (
    <div className="msec" style={{ marginBottom: 10 }}>
      <label className="mlbl">{lbl}</label>
      <input className="minp" value={f[k]} onChange={e => set(k, e.target.value)} placeholder={ph} {...extra} />
    </div>
  );
  const chip = (activo) => ({ padding:'8px 12px', borderRadius: 18, fontSize: 13, fontWeight: activo ? 700 : 600, cursor:'pointer', fontFamily:'var(--sans)',
    border: activo ? '1.5px solid #1f170c' : '1.5px solid var(--border)', background: activo ? '#1f170c' : 'var(--surface)', color: activo ? '#f6f1e9' : 'var(--text)' });

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" role="dialog" aria-label="Equipo">
        <div className="mhandle" />
        <div className="mtitle">{equipo ? 'Editar equipo' : 'Nuevo equipo'} · {uname(uid)}</div>
        <div className="msec">
          <label className="mlbl">Tipo</label>
          <div style={{ display:'flex', flexWrap:'wrap', gap: 6 }}>
            {TIPOS.map(t => <button key={t.id} type="button" onClick={() => set('tipo', t.id)} style={chip(f.tipo === t.id)}>{t.ico} {t.id}</button>)}
          </div>
        </div>
        {campo('ubicacion', 'Dónde está', 'Ej: Cuarto 2, sala, cocina, azotea')}
        <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr)', gap: 8 }}>
          {campo('marca', 'Marca', 'Ej: Carrier')}
          {campo('modelo', 'Modelo', 'Ej: 42QHC012')}
        </div>
        {campo('serie', 'Número de serie', 'Está en la placa del equipo')}
        <div className="msec" style={{ marginBottom: 10 }}>
          <label className="mlbl">Foto de la placa</label>
          <div style={{ display:'flex', alignItems:'center', gap: 10 }}>
            {f.fotoUrl && <img src={f.fotoUrl} alt="Placa" onClick={() => window.open(f.fotoUrl, '_blank')} style={{ width: 72, height: 72, objectFit:'cover', borderRadius: 12, border:'1px solid var(--border)', cursor:'zoom-in' }} />}
            <label style={{ flex: 1, minHeight: 44, display:'flex', alignItems:'center', justifyContent:'center', gap: 6, borderRadius: 12, border:'1.5px dashed var(--gold)', background:'rgba(201,150,58,.06)', color:'var(--gold)', fontWeight: 700, fontSize: 14, cursor:'pointer' }}>
              {busy === 'foto' ? 'Subiendo…' : f.fotoUrl ? '📷 Cambiar foto' : '📷 Sacar foto de la placa'}
              <input type="file" accept="image/*" capture="environment" style={{ display:'none' }} onChange={e => { subirFoto(e.target.files[0]); e.target.value = ''; }} />
            </label>
          </div>
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) minmax(0,1fr)', gap: 8 }}>
          {campo('fechaCompra', 'Fecha de compra', '', { type:'date', style:{ minWidth:0, width:'100%' } })}
          {campo('garantiaHasta', 'Garantía hasta', '', { type:'date', style:{ minWidth:0, width:'100%' } })}
        </div>
        {f.fechaCompra && (
          <div style={{ display:'flex', gap: 6, flexWrap:'wrap', margin:'-4px 0 10px' }}>
            <span style={{ fontSize: 12, color:'var(--muted)', alignSelf:'center' }}>Garantía desde la compra:</span>
            {[1, 2, 3, 5].map(n => <button key={n} type="button" onClick={() => set('garantiaHasta', sumarAnios(f.fechaCompra, n))} style={{ ...chip(false), padding:'5px 10px', fontSize: 12 }}>{n} año{n > 1 ? 's' : ''}</button>)}
          </div>
        )}
        {campo('proveedor', 'Dónde se compró / quién lo instaló', 'Ej: Kooyman, técnico Toro')}
        <div className="msec">
          <label className="mlbl">Notas</label>
          <textarea className="minp" rows={2} value={f.notas} onChange={e => set('notas', e.target.value)} placeholder="Ej: usa filtro tamaño X, gas R410A" style={{ resize:'vertical' }} />
        </div>
        {err && <div style={{ fontSize: 13, color:'var(--urgent)', fontWeight: 600, marginTop: 4 }}>⚠ {err}</div>}
        <div className="macts">
          <button className="mcancel" onClick={onClose} disabled={!!busy}>Cancelar</button>
          <button className="msave" onClick={guardar} disabled={!!busy || !f.tipo}>{busy === 'guardar' ? 'Guardando…' : 'Guardar'}</button>
        </div>
        {equipo && <button onClick={borrar} disabled={!!busy} style={{ display:'block', margin:'14px auto 0', background:'none', border:'none', color:'var(--urgent)', fontSize: 13, fontWeight: 600, cursor:'pointer', fontFamily:'var(--sans)' }}>Borrar este equipo</button>}
      </div>
    </div>
  );
}

export function EquiposUnidad({ uid }) {
  const { lista, cargar } = useEquipos();
  const [form, setForm] = useState(null);    // { equipo|null }
  const equipos = Array.isArray(lista) ? lista.filter(e => Number(e.unitId) === Number(uid)) : [];
  const copiar = t => { try { navigator.clipboard.writeText(t); } catch {} };
  return (
    <div style={{ display:'flex', flexDirection:'column', gap: 8 }}>
      {lista === null && <div className="spinner" />}
      {lista === false && <div style={{ fontSize: 13, color:'var(--urgent)' }}>⚠ No se pudieron cargar los equipos.</div>}
      {Array.isArray(lista) && equipos.length === 0 && (
        <div className="empty" style={{ padding:'24px 0' }}>
          <div style={{ fontSize: 30, marginBottom: 8 }}>🧾</div>
          <div className="empty-t" style={{ fontSize: 18 }}>Sin equipos cargados</div>
          <div className="empty-s">Agrega los A/C, el calentador y los electrodomésticos de esta casa, con foto de la placa.</div>
        </div>
      )}
      {equipos.map(e => {
        const g = estadoGarantia(e);
        return (
          <div key={e.id} onClick={() => setForm({ equipo: e })} style={{ display:'flex', gap: 12, padding: 12, borderRadius: 16, background:'var(--surface)', border:'1px solid var(--border)', cursor:'pointer', alignItems:'flex-start' }}>
            {e.fotoUrl
              ? <img src={e.fotoUrl.replace('/upload/', '/upload/c_fill,w_160,h_160,q_auto/')} alt="" style={{ width: 56, height: 56, borderRadius: 12, objectFit:'cover', flexShrink: 0, border:'1px solid var(--border)' }} />
              : <div style={{ width: 56, height: 56, borderRadius: 12, background:'var(--bg)', display:'flex', alignItems:'center', justifyContent:'center', fontSize: 26, flexShrink: 0 }}>{icoDe(e.tipo)}</div>}
            <div style={{ flex: 1, minWidth: 0, display:'flex', flexDirection:'column', gap: 3 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color:'var(--text)' }}>{e.tipo}{e.ubicacion ? ` · ${e.ubicacion}` : ''}</div>
              {(e.marca || e.modelo) && <div style={{ fontSize: 13, color:'var(--text)' }}>{[e.marca, e.modelo].filter(Boolean).join(' · ')}</div>}
              {e.serie && <div onClick={ev => { ev.stopPropagation(); copiar(e.serie); }} title="Tocar para copiar" style={{ fontSize: 12, color:'var(--muted)', fontFamily:'monospace' }}>S/N {e.serie}</div>}
              <div style={{ display:'flex', gap: 6, flexWrap:'wrap', marginTop: 2 }}>
                {e.fechaCompra && <span style={{ fontSize: 11.5, color:'var(--muted)' }}>Comprado {fLarga(e.fechaCompra)}</span>}
                {g && <span style={{ fontSize: 11.5, fontWeight: 700, color: g.col, background: g.bg, borderRadius: 6, padding:'1px 7px' }}>{g.txt}</span>}
              </div>
            </div>
          </div>
        );
      })}
      {Array.isArray(lista) && (
        <button onClick={() => setForm({ equipo: null })} style={{ minHeight: 44, border:'1.5px dashed var(--gold)', borderRadius: 12, background:'transparent', color:'var(--gold)', fontWeight: 700, fontSize: 14, cursor:'pointer', fontFamily:'var(--sans)', marginTop: 4 }}>
          + Agregar equipo
        </button>
      )}
      {form && <FormEquipo uid={uid} equipo={form.equipo} onClose={() => setForm(null)} onGuardado={() => { setForm(null); cargar(); window.dispatchEvent(new Event('ps:equipos-cambio')); }} />}
    </div>
  );
}

// Para «Resumen general»: garantías que vencen en los próximos 60 días
export function GarantiasProximas({ onAbrir }) {
  const { lista } = useEquipos();
  if (!Array.isArray(lista)) return null;
  const prox = lista.map(e => ({ e, g: estadoGarantia(e) })).filter(x => x.g && x.g.dias >= 0 && x.g.dias <= 60).sort((a, b) => a.g.dias - b.g.dias);
  if (!prox.length) return null;
  return (
    <div>
      <div className="dash-section-title" style={{ marginBottom: 8, color:'var(--urgent)' }}>🛡 Garantías por vencer</div>
      <div style={{ display:'flex', flexDirection:'column', gap: 5 }}>
        {prox.map(({ e, g }) => (
          <div key={e.id} onClick={() => onAbrir && onAbrir(e.unitId)} style={{ display:'flex', alignItems:'center', gap: 9, cursor:'pointer', fontSize: 12.5 }}>
            <span style={{ width: 74, flexShrink: 0, fontWeight: 700, color:'var(--gold)' }}>{uname(e.unitId)}</span>
            <span style={{ flex: 1, minWidth: 0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', color:'var(--text)' }}>{icoDe(e.tipo)} {e.tipo}{e.ubicacion ? ` · ${e.ubicacion}` : ''}</span>
            <span style={{ flexShrink: 0, fontWeight: 700, color: g.col }}>{g.dias === 0 ? 'hoy' : `${g.dias} d`}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// src/RevisionCasa.jsx — Porta al Sole · 2026-12-01
// Revisión entre huéspedes: el día de una salida, entrada o cambio de huésped, Ricardo
// abre una lista corta y marca cada punto con ✓ (bien) o ✗ (falla).
//   · Cada falla crea sola una tarea de reparación para esa casa.
//   · La verificación del día queda completada, con el resultado escrito adentro.
// 2026-12-01: HojaRevision y revisionesDeHoy también las usa la tarjeta «Hoy» del Inicio (InicioHoy.jsx).
// No necesita tablas nuevas: usa las mismas tareas de siempre («Verificación … · PAS X»).
import React, { useState } from 'react';
import { uname, useAuth } from './nucleo.jsx';

const isoLocal = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
export const ES_VERIF = /^Verificación (entrada|salida|cambio) · /;

// Puntos a revisar. «corto» es el nombre que lleva la tarea si falla.
const SALIDA = [
  { id:'danos',   txt:'Sin daños ni faltantes (muebles, paredes, inventario)', corto:'Daños o faltantes', cat:'carpinteria' },
  { id:'ac',      txt:'El A/C de todos los cuartos enfría',                  corto:'A/C',                cat:'hvac' },
  { id:'agua',    txt:'Agua caliente y buena presión',                       corto:'Agua',               cat:'plomeria' },
  { id:'fugas',   txt:'Inodoros y lavamanos sin fugas',                      corto:'Fuga',               cat:'plomeria' },
  { id:'luces',   txt:'Luces y enchufes funcionan',                          corto:'Luces / enchufes',   cat:'electricidad' },
  { id:'electro', txt:'Electrodomésticos, TV y WiFi funcionan',              corto:'Electrodomésticos',  cat:'electrodomesticos' },
  { id:'puerta',  txt:'Puerta y cerradura (PIN) funcionan bien',             corto:'Puerta / cerradura', cat:'otro' },
  { id:'olvidos', txt:'No quedaron objetos olvidados del huésped',           corto:'Objetos olvidados',  cat:'otro' },
];
const ENTRADA = [
  { id:'limpieza', txt:'Limpieza general lista',                    corto:'Limpieza',          cat:'limpieza' },
  { id:'banos',    txt:'Baños impecables',                          corto:'Baños',             cat:'limpieza' },
  { id:'camas',    txt:'Camas hechas, sábanas y toallas completas', corto:'Camas / toallas',   cat:'limpieza' },
  { id:'fresca',   txt:'A/C encendido y la casa fresca',            corto:'A/C',               cat:'hvac' },
  { id:'amen',     txt:'Papel, jabón y café repuestos',             corto:'Amenities',         cat:'limpieza' },
  { id:'wifi',     txt:'WiFi y TV funcionan',                       corto:'WiFi / TV',         cat:'electrodomesticos' },
  { id:'puertaE',  txt:'Puerta y PIN funcionan',                    corto:'Puerta / cerradura',cat:'otro' },
];
const PUNTOS = {
  salida: SALIDA,
  entrada: ENTRADA,
  cambio: [...SALIDA, ...ENTRADA.filter(p => !['wifi', 'puertaE'].includes(p.id))],
};
export const NOMBRE = { salida:'Salida', entrada:'Entrada', cambio:'Cambio de huésped' };

// Revisiones que tocan hoy: verificaciones abiertas con fecha hasta hoy, más las
// salidas/entradas de hoy que todavía no tienen su verificación creada.
export function revisionesDeHoy(tasks, reservations) {
  const hoy = isoLocal(new Date());
  const lista = [];
  (tasks || []).forEach(t => {
    if (t.status === 'completado' || !ES_VERIF.test(t.title || '')) return;
    const due = String(t.dueDate || '').slice(0, 10);
    if (due && due > hoy) return;
    const tipo = (String(t.title).match(/^Verificación (\w+)/) || [])[1];
    lista.push({ clave: `t${t.id}`, unitId: t.unitId, tipo, task: t, atrasada: due && due < hoy });
  });
  const ev = {};
  (reservations || []).forEach(r => {
    if (!r.checkIn || !r.checkOut) return;
    if (isoLocal(r.checkOut) === hoy) ev[r.unitId] = { ...(ev[r.unitId] || {}), salida: true, sale: r.guest };
    if (isoLocal(r.checkIn) === hoy)  ev[r.unitId] = { ...(ev[r.unitId] || {}), entrada: true, entra: r.guest };
  });
  Object.entries(ev).forEach(([uid, e]) => {
    const unitId = Number(uid);
    const tipo = e.salida && e.entrada ? 'cambio' : e.salida ? 'salida' : 'entrada';
    // Si ya hay una verificación de hoy para esta casa (abierta o hecha), no se repite
    const yaHay = (tasks || []).some(t => t.unitId === unitId && ES_VERIF.test(t.title || '') && String(t.dueDate || '').slice(0, 10) === hoy);
    if (!yaHay && !lista.some(x => x.unitId === unitId)) lista.push({ clave: `e${unitId}`, unitId, tipo, task: null, sale: e.sale, entra: e.entra });
  });
  return lista.sort((a, b) => (b.atrasada ? 1 : 0) - (a.atrasada ? 1 : 0) || a.unitId - b.unitId);
}

export function HojaRevision({ item, onClose, onListo }) {
  const { user, authFetch } = useAuth();
  const puntos = PUNTOS[item.tipo] || SALIDA;
  const [resp, setResp] = useState({});      // id → { ok:true } | { ok:false, nota, urgente }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const quien = user?.displayName || user?.username || 'Ricardo';
  const completas = puntos.every(p => resp[p.id] && (resp[p.id].ok || (resp[p.id].nota || '').trim()));
  const fallas = puntos.filter(p => resp[p.id] && !resp[p.id].ok);
  const set = (id, v) => setResp(r => ({ ...r, [id]: { ...(r[id] || {}), ...v } }));

  const terminar = async () => {
    setBusy(true); setErr('');
    const hoy = isoLocal(new Date());
    const fechaTxt = new Date().toLocaleDateString('es', { day:'numeric', month:'long' });
    try {
      // 1) Una tarea de reparación por cada falla
      const creadas = [];
      for (const p of fallas) {
        const nota = resp[p.id].nota.trim();
        const r = await authFetch('/tasks', { method:'POST', body: JSON.stringify({
          unitId: item.unitId, level:'N1', category: p.cat, type:'reparacion', status:'pendiente',
          priority: resp[p.id].urgente ? 'urgente' : 'normal', assignee:'Ricardo', dueDate: hoy,
          title: `${p.corto}: ${nota}`.slice(0, 90),
          description: `Detectado en la revisión de ${NOMBRE[item.tipo].toLowerCase()} del ${fechaTxt} (${quien}).\n${nota}`,
        }) });
        if (!r.ok) throw new Error('No se pudo crear la tarea de «' + p.corto + '»');
        const t = await r.json();
        creadas.push(`#${t.id}`);
      }
      // 2) Resultado escrito en la verificación, que queda completada
      const lineas = puntos.map(p => resp[p.id].ok ? `✓ ${p.txt}` : `✗ ${p.txt} — ${resp[p.id].nota.trim()}`);
      const resumen = `\n\nRESULTADO DE LA REVISIÓN (${fechaTxt}, ${quien}):\n${lineas.join('\n')}` +
        (creadas.length ? `\nTareas creadas: ${creadas.join(', ')}` : '\nTodo en orden.');
      if (item.task) {
        const r = await authFetch(`/tasks/${item.task.id}`, { method:'PATCH', body: JSON.stringify({ status:'completado', description: (item.task.description || '') + resumen }) });
        if (!r.ok) throw new Error('No se pudo cerrar la verificación');
      } else {
        const huespedes = [item.sale && `Sale: ${item.sale}`, item.entra && `Entra: ${item.entra}`].filter(Boolean).join(' · ');
        const r = await authFetch('/tasks', { method:'POST', body: JSON.stringify({
          unitId: item.unitId, level:'N1', category:'mantenimiento', type:'preventivo', status:'completado',
          priority:'normal', assignee:'Ricardo', dueDate: hoy,
          title: `Verificación ${item.tipo} · ${uname(item.unitId)}`,
          description: `Revisión entre huéspedes.${huespedes ? ' ' + huespedes : ''}` + resumen,
        }) });
        if (!r.ok) throw new Error('No se pudo guardar la revisión');
      }
      onListo(creadas.length ? `${uname(item.unitId)}: revisión lista, ${creadas.length} tarea${creadas.length > 1 ? 's' : ''} creada${creadas.length > 1 ? 's' : ''}.` : `${uname(item.unitId)}: revisión lista, todo en orden.`);
    } catch (e) { setErr(e.message || 'Algo falló. Prueba de nuevo.'); }
    setBusy(false);
  };

  const btn = (activo, color) => ({ width:46, height:40, borderRadius:11, cursor:'pointer', fontSize:18, fontWeight:800, flexShrink:0, fontFamily:'var(--sans)',
    border: `1.5px solid ${activo ? color : 'var(--border)'}`, background: activo ? color : 'var(--surface)', color: activo ? '#fff' : 'var(--muted)' });

  return (
    <div className="overlay" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal" role="dialog" aria-label={`Revisión de ${uname(item.unitId)}`}>
        <div className="mhandle" />
        <div className="mtitle" style={{ marginBottom: 4 }}>Revisión · {uname(item.unitId)}</div>
        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
          {NOMBRE[item.tipo]}{item.sale ? ` · sale ${item.sale}` : ''}{item.entra ? ` · entra ${item.entra}` : ''}. Marca cada punto: ✓ bien o ✗ falla.
        </div>
        <div style={{ display:'flex', flexDirection:'column', gap: 8 }}>
          {puntos.map(p => {
            const r = resp[p.id];
            return (
              <div key={p.id} style={{ border:'1px solid var(--border)', borderRadius: 14, padding:'10px 12px', background: r && !r.ok ? 'rgba(184,50,50,.05)' : 'var(--surface)' }}>
                <div style={{ display:'flex', alignItems:'center', gap: 10 }}>
                  <div style={{ flex: 1, fontSize: 14.5, fontWeight: 600, color:'var(--text)', lineHeight: 1.3 }}>{p.txt}</div>
                  <button aria-label={`${p.txt}: bien`} aria-pressed={r?.ok === true} onClick={() => set(p.id, { ok: true })} style={btn(r?.ok === true, 'var(--done)')}>✓</button>
                  <button aria-label={`${p.txt}: falla`} aria-pressed={r?.ok === false} onClick={() => set(p.id, { ok: false })} style={btn(r?.ok === false, 'var(--urgent)')}>✗</button>
                </div>
                {r && !r.ok && (
                  <div style={{ display:'flex', flexDirection:'column', gap: 6, marginTop: 8 }}>
                    <input className="minp" autoFocus value={r.nota || ''} onChange={e => set(p.id, { nota: e.target.value })} placeholder="¿Qué pasa? Ej: el A/C del cuarto 2 no enfría" />
                    <label style={{ display:'flex', alignItems:'center', gap: 8, fontSize: 13, color:'var(--text)', cursor:'pointer' }}>
                      <input type="checkbox" checked={!!r.urgente} onChange={e => set(p.id, { urgente: e.target.checked })} style={{ width: 18, height: 18 }} />
                      Es urgente (hay que arreglarlo antes de que llegue el huésped)
                    </label>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {err && <div style={{ fontSize: 13, color:'var(--urgent)', fontWeight: 600, marginTop: 10 }}>⚠ {err}</div>}
        <div className="macts">
          <button className="mcancel" onClick={onClose} disabled={busy}>Cancelar</button>
          <button className="msave" onClick={terminar} disabled={!completas || busy}>
            {busy ? 'Guardando…' : fallas.length ? `Terminar · crear ${fallas.length} tarea${fallas.length > 1 ? 's' : ''}` : 'Terminar · todo bien'}
          </button>
        </div>
        {!completas && <div style={{ fontSize: 12, color:'var(--muted)', textAlign:'center', marginTop: 8 }}>Falta marcar {puntos.filter(p => !resp[p.id]).length || 'la descripción de alguna falla'}{puntos.filter(p => !resp[p.id]).length ? ' punto(s)' : ''}.</div>}
      </div>
    </div>
  );
}

// Tarjeta del Inicio
export function TarjetaRevisiones() {
  const { tasks, reservations, fetchTasks } = useAuth();
  const [abierta, setAbierta] = useState(null);
  const [msg, setMsg] = useState('');
  const lista = revisionesDeHoy(tasks, reservations);
  if (!lista.length && !msg) return null;
  return (
    <div style={{ background:'var(--surface)', border:'1px solid var(--border)', borderRadius: 16, padding:'12px 15px', marginBottom: 12, display:'flex', flexDirection:'column', gap: 6 }}>
      <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1, textTransform:'uppercase', color:'var(--gold)' }}>🧾 Revisión entre huéspedes · hoy</div>
      {msg && <div style={{ fontSize: 12.5, fontWeight: 600, color:'var(--done)', background:'rgba(45,110,78,.1)', borderRadius: 10, padding:'8px 10px' }}>✓ {msg}</div>}
      {lista.map(it => (
        <div key={it.clave} style={{ display:'flex', alignItems:'center', gap: 10, padding:'9px 0', borderTop:'1px solid var(--border)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color:'var(--text)' }}>{uname(it.unitId)} · {NOMBRE[it.tipo] || it.tipo}</div>
            <div style={{ fontSize: 12, color: it.atrasada ? 'var(--urgent)' : 'var(--muted)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
              {it.atrasada ? 'Quedó pendiente de un día anterior' : [it.sale && `Sale ${it.sale}`, it.entra && `Entra ${it.entra}`].filter(Boolean).join(' · ') || 'Verificación de hoy'}
            </div>
          </div>
          <button onClick={() => { setMsg(''); setAbierta(it); }} style={{ height: 40, padding:'0 16px', border:'none', borderRadius: 11, background:'var(--gold)', color:'#1a1208', fontWeight: 700, fontSize: 13.5, cursor:'pointer', flexShrink: 0, fontFamily:'var(--sans)' }}>Revisar</button>
        </div>
      ))}
      {abierta && <HojaRevision item={abierta} onClose={() => setAbierta(null)} onListo={async m => { setAbierta(null); setMsg(m); await fetchTasks?.(true); }} />}
    </div>
  );
}

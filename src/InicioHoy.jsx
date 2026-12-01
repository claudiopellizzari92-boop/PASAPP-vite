// src/InicioHoy.jsx — Porta al Sole · 2026-12-01
// Tarjeta «Hoy» del Inicio: UNA fila por casa con todo lo de hoy, sin repetir.
//   · Revisión entre huéspedes (salida, entrada o cambio), también las que quedaron atrasadas
//   · Tareas urgentes o vencidas de esa casa
//   · Revisiones ya hechas hoy (✓ Revisada)
// Ricardo ve el botón «Revisar»; Claudio ve el estado (y también puede tocarlo para revisar).
// Reemplaza las secciones «Revisión entre huéspedes», «Tareas vencidas», «Urgentes» y
// «Verificaciones próximas» del Inicio anterior.
import React, { useState } from 'react';
import { uname, useAuth } from './nucleo.jsx';
import { revisionesDeHoy, HojaRevision, ES_VERIF, NOMBRE } from './RevisionCasa.jsx';

const isoLocal = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
const fDia = iso => { const [, m, d] = String(iso).slice(0, 10).split('-'); return `${Number(d)}/${Number(m)}`; };

export function filasDeHoy(tasks, reservations) {
  const hoy = isoLocal(new Date());
  const mapa = {};
  const casa = uid => (mapa[uid] = mapa[uid] || { unitId: uid, revision: null, hecha: null, tareas: [] });
  // 1) Revisiones que tocan hoy (o quedaron atrasadas)
  revisionesDeHoy(tasks, reservations).forEach(r => { casa(r.unitId).revision = r; });
  (tasks || []).forEach(t => {
    const due = String(t.dueDate || '').slice(0, 10);
    // 2) Revisiones ya hechas hoy
    if (ES_VERIF.test(t.title || '')) {
      if (t.status === 'completado' && due === hoy && !mapa[t.unitId]?.revision) casa(t.unitId).hecha = t;
      return;
    }
    // 3) Tareas urgentes o vencidas
    if (t.status === 'completado') return;
    const vencida = due && due < hoy;
    if (t.priority === 'urgente' || vencida) casa(t.unitId).tareas.push({ ...t, vencida });
  });
  const filas = Object.values(mapa).map(f => {
    const urgente = f.tareas.some(t => t.priority === 'urgente') || f.revision?.task?.priority === 'urgente';
    const atrasada = !!f.revision?.atrasada || f.tareas.some(t => t.vencida);
    const pendiente = !!f.revision || f.tareas.length > 0;
    return { ...f, urgente, atrasada, pendiente };
  });
  // Primero lo urgente, después lo atrasado, después el resto; lo ya revisado al final
  return filas.sort((a, b) => (b.pendiente - a.pendiente) || (b.urgente - a.urgente) || (b.atrasada - a.atrasada) || a.unitId - b.unitId);
}

const chip = (bg, col) => ({ fontSize: 12, fontWeight: 700, color: col, background: bg, borderRadius: 20, padding: '6px 11px', border: 'none', flexShrink: 0, fontFamily: 'var(--sans)', cursor: 'pointer', whiteSpace: 'nowrap' });
const etiqueta = (bg, col) => ({ fontSize: 11, fontWeight: 700, color: col, background: bg, borderRadius: 20, padding: '2px 8px', marginLeft: 6, whiteSpace: 'nowrap', display: 'inline-block' });

export function TarjetaHoy({ onNavigate, pie }) {
  const { user, tasks, reservations, fetchTasks } = useAuth();
  const [abierta, setAbierta] = useState(null);
  const [msg, setMsg] = useState('');
  const esAdmin = user?.username === 'admin';
  const filas = filasDeHoy(tasks, reservations);
  const nPend = filas.filter(f => f.pendiente).length;

  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 16, padding: '13px 16px', marginBottom: 12, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
        <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.2, textTransform: 'uppercase', color: 'var(--gold)' }}>{esAdmin ? 'Hoy' : 'Hoy te toca'}</div>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)' }}>{nPend ? `${nPend} casa${nPend > 1 ? 's' : ''}` : ''}</div>
      </div>
      {msg && <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--done)', background: 'rgba(45,110,78,.1)', borderRadius: 10, padding: '8px 10px', margin: '4px 0' }}>✓ {msg}</div>}
      {!filas.length && <div style={{ fontSize: 14, color: 'var(--done)', fontWeight: 600, padding: '8px 0' }}>✓ Hoy no hay nada pendiente.</div>}

      {filas.map((f, i) => {
        const rev = f.revision;
        // Título y detalle de la fila
        let titulo, detalle = [];
        if (rev) {
          titulo = rev.atrasada ? `Revisión de ${(NOMBRE[rev.tipo] || rev.tipo).toLowerCase()}`
            : rev.sale && !rev.entra ? `Sale ${rev.sale}` : rev.entra && !rev.sale ? `Entra ${rev.entra}` : `${NOMBRE[rev.tipo] || 'Revisión'}`;
          if (rev.atrasada) detalle.push(`Pendiente desde el ${fDia(rev.task?.dueDate)}`);
          else if (rev.sale && rev.entra) detalle.push(`Sale ${rev.sale} · entra ${rev.entra}`);
          else detalle.push('Revisión entre huéspedes');
        } else if (f.hecha) {
          titulo = `Revisión de ${(String(f.hecha.title).match(/^Verificación (\w+)/) || [])[1] || 'hoy'}`;
          detalle.push('Hecha hoy');
        } else {
          titulo = f.tareas[0].title;
          if (f.tareas[0].assignee) detalle.push(`Asignada a ${f.tareas[0].assignee}`);
        }
        // Tareas urgentes/vencidas de la casa (si el título ya es una de ellas, no se repite)
        const extra = rev || f.hecha ? f.tareas : f.tareas.slice(1);
        extra.slice(0, 2).forEach(t => detalle.push(`⚠ ${t.title}`));
        if (extra.length > 2) detalle.push(`+${extra.length - 2} tarea${extra.length - 2 > 1 ? 's' : ''} más`);
        const vencidaDesde = !rev?.atrasada && f.tareas.find(t => t.vencida)?.dueDate;

        // Acción de la derecha
        let accion;
        if (rev) {
          accion = esAdmin
            ? <button onClick={() => { setMsg(''); setAbierta(rev); }} style={chip(f.atrasada ? 'rgba(184,50,50,.1)' : 'rgba(0,0,0,.05)', f.atrasada ? 'var(--urgent)' : 'var(--muted)')}>{f.atrasada ? 'Pendiente' : 'Por revisar'}</button>
            : <button onClick={() => { setMsg(''); setAbierta(rev); }} style={{ height: 42, padding: '0 16px', border: 'none', borderRadius: 11, background: 'var(--gold)', color: '#1a1208', fontWeight: 700, fontSize: 14, cursor: 'pointer', flexShrink: 0, fontFamily: 'var(--sans)' }}>Revisar</button>;
        } else if (f.hecha && !f.tareas.length) {
          accion = <span style={{ ...chip('rgba(45,110,78,.12)', 'var(--done)'), cursor: 'default' }}>✓ Revisada</span>;
        } else {
          accion = <button onClick={() => onNavigate?.('tasks')} style={chip('rgba(0,0,0,.05)', 'var(--muted)')}>Ver ›</button>;
        }

        const colorCasa = f.urgente ? ['rgba(184,50,50,.12)', 'var(--urgent)'] : !f.pendiente ? ['rgba(45,110,78,.12)', 'var(--done)'] : ['rgba(201,150,58,.12)', 'var(--text)'];
        return (
          <div key={f.unitId} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderTop: i ? '1px solid var(--border)' : 'none' }}>
            <div style={{ minWidth: 58, height: 40, padding: '0 6px', borderRadius: 10, background: colorCasa[0], color: colorCasa[1], display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13.5, flexShrink: 0, textAlign: 'center', lineHeight: 1.1 }}>
              {f.unitId === 100 ? 'Recep.' : f.unitId === 101 ? 'Áreas' : uname(f.unitId)}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text)', lineHeight: 1.3 }}>
                {titulo}
                {f.urgente && <span style={etiqueta('rgba(184,50,50,.12)', 'var(--urgent)')}>Urgente</span>}
                {vencidaDesde && <span style={etiqueta('rgba(184,50,50,.12)', 'var(--urgent)')}>Vencida {fDia(vencidaDesde)}</span>}
              </div>
              {detalle.map((d, k) => (
                <div key={k} style={{ fontSize: 12.5, color: rev?.atrasada && k === 0 ? 'var(--urgent)' : 'var(--muted)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d}</div>
              ))}
            </div>
            {accion}
          </div>
        );
      })}

      {pie}
      {abierta && <HojaRevision item={abierta} onClose={() => setAbierta(null)} onListo={async m => { setAbierta(null); setMsg(m); await fetchTasks?.(true); }} />}
    </div>
  );
}

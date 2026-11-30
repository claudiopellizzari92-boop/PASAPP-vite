// src/pantallas/TasksScreen.jsx — Porta al Sole
// 2026-12-01: el archivo mensual sale como PDF de verdad (antes bajaba una página .html)
// 2026-12-01: diseño nuevo — buscador en el encabezado, filtros en pastillas, tareas agrupadas (Vencidas / Hoy / Próximos días),
//             tarjetas con botón ✓ grande; borrar pasa a estar dentro de la tarea
// 2026-11-30: separado de App.jsx
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, NewTaskModal, PRIOS, STATS, TaskDetailModal, UNIT_IDS, compressImage, pColor, uname, useAuth, vendidaHoy } from '../nucleo.jsx';
import { htmlAPdf, entregarPdf, bajarHtml, PdfListo } from '../pdfDesdeHtml.jsx';

/* TASKS SCREEN */
function TasksScreen({ isDark, onThemeToggle }) {
  const [pdfListo, setPdfListo] = useState(null);   // PDF listo para compartir (celular)
  const { user, authFetch, logout, tasks:allTasks, tasksFetching, fetchTasks, reloadTasks, setTasks, reservations } = useAuth();
  const tasks = allTasks || [];
  const loading = allTasks === null;
  const now = new Date();
  const isAdmin = user?.username === 'admin';
  const [statusF,  setStatusF]  = useState('all');
  const [prioF,    setPrioF]    = useState('all');
  const [search,   setSearch]   = useState('');
  const [showNew,  setShowNew]  = useState(false);
  const [fotoInicial, setFotoInicial] = useState(null);
  const [sel,      setSel]      = useState(null);
  const [assigneeF,setAssigneeF]= useState('all');
  const [showStats, setShowStats] = useState(false);
  const [limpBusy, setLimpBusy] = useState('');
  const [vista, setVista] = useState('abiertas');   // abiertas | urgentes | vencidas | en_proceso | completadas
  const [unidadF, setUnidadF] = useState('all');
  const [menuDescarga, setMenuDescarga] = useState(false);
  const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  const hoyISO = isoLocal(now);
  const fechaDe = t => String(t.dueDate||'').slice(0,10);
  const vencida = t => t.status!=='completado' && fechaDe(t) && fechaDe(t) < hoyISO;
  const llegaHoy = uid => (reservations||[]).some(r => r.unitId===uid && r.checkIn && isoLocal(r.checkIn)===hoyISO);
  const fechaCorta = iso => { try { return new Date(iso+'T12:00:00').toLocaleDateString('es',{weekday:'short',day:'numeric',month:'short'}); } catch { return iso; } };

  useEffect(() => { fetchTasks(); }, []);

  const load = useCallback(() => { reloadTasks(); }, [reloadTasks]);

  const filtered = tasks.filter(t => {
    if (vista === 'completadas') { if (t.status !== 'completado') return false; }
    else if (t.status === 'completado') return false;
    if (vista === 'urgentes' && t.priority !== 'urgente') return false;
    if (vista === 'vencidas' && !vencida(t)) return false;
    if (vista === 'en_proceso' && t.status !== 'en_proceso') return false;
    if (unidadF !== 'all' && t.unitId !== Number(unidadF)) return false;
    if (assigneeF !== 'all' && (t.assignee||'') !== assigneeF) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (t.title||'').toLowerCase().includes(q)||
             (t.description||'').toLowerCase().includes(q)||
             uname(t.unitId).toLowerCase().includes(q)||
             (t.assignee||'').toLowerCase().includes(q)||
             (t.category||'').toLowerCase().includes(q);
    }
    return true;
  });

  const assignees = tasks.length>0?[...new Set(tasks.filter(t=>t.assignee&&t.status!=='completado').map(t=>t.assignee))].sort():[];

  const abiertasTodas = tasks.filter(t=>t.status!=='completado');
  const conteo = {
    abiertas: abiertasTodas.length,
    urgentes: abiertasTodas.filter(t=>t.priority==='urgente').length,
    vencidas: abiertasTodas.filter(vencida).length,
    en_proceso: abiertasTodas.filter(t=>t.status==='en_proceso').length,
  };
  const unidadesConTareas = [...new Set(tasks.map(t=>t.unitId))].sort((a,b)=>a-b);
  // Grupos de la lista
  const grupos = vista === 'completadas'
    ? [{ id:'hechas', titulo:'Completadas', items: [...filtered].sort((a,b)=>String(b.dueDate||b.createdAt).localeCompare(String(a.dueDate||a.createdAt))).slice(0,60) }]
    : [
        { id:'vencidas', titulo:'Vencidas', items: filtered.filter(vencida) },
        { id:'hoy', titulo:'Hoy', items: filtered.filter(t=>!vencida(t) && (!fechaDe(t) || fechaDe(t)===hoyISO)) },
        { id:'prox', titulo:'Próximos días', items: filtered.filter(t=>fechaDe(t) && fechaDe(t) > hoyISO).sort((a,b)=>fechaDe(a).localeCompare(fechaDe(b))) },
      ].filter(g=>g.items.length);

  const counts = {
    urgente:    tasks.filter(t=>t.priority==='urgente'&&t.status!=='completado').length,
    pendiente:  tasks.filter(t=>t.status==='pendiente').length,
    en_proceso: tasks.filter(t=>t.status==='en_proceso').length,
    completado: tasks.filter(t=>t.status==='completado').length,
  };

  const toggleDone = task => {
    const ns = task.status==='completado'?'pendiente':'completado';
    setTasks(prev=>(prev||[]).map(t=>t.id===task.id?{...t,status:ns}:t));
    authFetch(`/tasks/${task.id}`,{method:'PATCH',body:JSON.stringify({status:ns})});
  };

  const delTask = task => {
    if (!confirm('Eliminar tarea?')) return;
    setTasks(prev=>(prev||[]).filter(t=>t.id!==task.id));
    authFetch(`/tasks/${task.id}`,{method:'DELETE'});
  };

  // Las verificaciones de entrada/salida caducan: pasada la fecha, el huésped
  // ya se fue y la tarea solo hace ruido en la lista.
  // Si una unidad acumula varias verificaciones del mismo tipo sin hacer, solo
  // la última tiene sentido: es el estado real en el que está la unidad ahora.
  // Las anteriores nunca se van a completar y solo hacen ruido en la lista.
  const esVerif = t => /^Verificación (entrada|salida|cambio) · /.test(t.title||'');
  const verifSobrantes = (()=>{
    const grupos = {};
    tasks.filter(t=>t.status!=='completado' && esVerif(t)).forEach(t=>{
      const tipo = (t.title.match(/^Verificación (\w+)/)||[])[1] || '';
      const k = `${t.unitId}_${tipo}`;
      (grupos[k] = grupos[k] || []).push(t);
    });
    const fecha = t => {
      const d = new Date(String(t.dueDate||t.createdAt||'').slice(0,10)+'T12:00:00').getTime();
      return isFinite(d) ? d : 0;
    };
    // De cada grupo se conserva la más reciente; el resto sobra.
    return Object.values(grupos).flatMap(g=>{
      if (g.length<2) return [];
      const orden = [...g].sort((a,b)=> fecha(b)-fecha(a) || b.id-a.id);
      return orden.slice(1);
    });
  })();

  const limpiarVerificaciones = async () => {
    const n = verifSobrantes.length;
    if (n===0) return;
    if (!confirm(`Se van a borrar ${n} verificación(es) repetida(s).\n\nCuando una unidad tiene varias verificaciones del mismo tipo sin hacer, se conserva solo la más reciente. ¿Continuar?`)) return;
    let hechas = 0;
    for (const t of verifSobrantes) {
      setLimpBusy(`Borrando ${++hechas} de ${n}...`);
      await authFetch(`/tasks/${t.id}`,{method:'DELETE'});
    }
    setLimpBusy('');
    reloadTasks();
  };

  const exportCSV = () => {
    const rows=[['ID','Unidad','Nivel','Categoría','Título','Prioridad','Estado','Asignado','Fecha creación','Fecha límite']];
    tasks.forEach(t=>rows.push([t.id,uname(t.unitId),t.level||'',t.category||'',t.title||'',t.priority||'',t.status||'',t.assignee||'',t.createdAt||'',t.dueDate||'']));
    const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n');
    const a=document.createElement('a');a.href='data:text/csv;charset=utf-8,'+encodeURIComponent(csv);a.download='tareas-'+new Date().toISOString().split('T')[0]+'.csv';a.click();
  };

  const [showArchivePicker, setShowArchivePicker] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);

  const exportMonthlyArchive = async (year, month) => {
    setArchiveBusy(true);
    const mStart = new Date(year, month, 1);
    const mEnd   = new Date(year, month+1, 0, 23, 59, 59);
    const MONTHS_FULL = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    const monthLabel = `${MONTHS_FULL[month]} ${year}`;

    const mTasks = tasks.filter(t => {
      const d = new Date(t.createdAt);
      return d >= mStart && d <= mEnd;
    }).sort((a,b) => new Date(a.createdAt) - new Date(b.createdAt));

    // Fetch image as base64
    const toBase64 = async url => {
      if (!url) return null;
      try {
        const r = await fetch(url);
        const blob = await r.blob();
        return await new Promise(res => {
          const rd = new FileReader();
          rd.onload = () => res(rd.result);
          rd.readAsDataURL(blob);
        });
      } catch { return null; }
    };

    // Embed all photos
    const enriched = await Promise.all(mTasks.map(async t => {
      const startUrls    = t.photosStart?.length    ? t.photosStart    : (t.photoStart    ? [t.photoStart]    : []);
      const completeUrls = t.photosComplete?.length ? t.photosComplete : (t.photoComplete ? [t.photoComplete] : []);      const [b64Starts, b64Completes] = await Promise.all([
        Promise.all(startUrls.map(toBase64)),
        Promise.all(completeUrls.map(toBase64)),
      ]);
      const history = await Promise.all((t.history||[]).map(async h => {
        const b64 = h.photo ? await toBase64(h.photo) : null;
        return {...h, photoB64: b64};
      }));
      return {...t, b64Starts: b64Starts.filter(Boolean), b64Completes: b64Completes.filter(Boolean), history};
    }));

    const pBadge = p => p==='urgente'?'#b83232':p==='normal'?'#c9963a':'#2d6e4e';
    const sBadge = s => s==='completado'?'#2d6e4e':s==='en_proceso'?'#2471a3':'#8b7355';
    const sLabel = s => s==='completado'?'Completado':s==='en_proceso'?'En Proceso':'Pendiente';

    const taskBlocks = enriched.map(t => `
      <div class="card">
        <div class="card-header">
          <div>
            <span class="badge" style="background:${pBadge(t.priority)}22;color:${pBadge(t.priority)};border:1px solid ${pBadge(t.priority)}44">${t.priority||''}</span>
            <span class="badge" style="background:${sBadge(t.status)}22;color:${sBadge(t.status)};border:1px solid ${sBadge(t.status)}44">${sLabel(t.status)}</span>
            ${t.type?`<span class="badge" style="background:#8b735522;color:#8b7355;border:1px solid #8b735544">${t.type}</span>`:''}
          </div>
          <div class="meta">${uname(t.unitId)} ${t.level?'· '+t.level:''} ${t.category?'· '+t.category:''}</div>
        </div>
        <div class="title">${t.title||''}</div>
        ${t.description?`<div class="desc">${t.description}</div>`:''}
        <div class="info-row">
          ${t.assignee?`<span>👤 ${t.assignee}</span>`:''}
          ${t.createdAt?`<span>📅 Creada: ${t.createdAt}</span>`:''}
          ${t.dueDate?`<span>⏰ Límite: ${t.dueDate}</span>`:''}
        </div>
        ${(t.b64Starts?.length||t.b64Completes?.length)?`
        <div class="photos-section">
          ${t.b64Starts?.length?`<div class="photo-group-lbl">📷 Inicio (${t.b64Starts.length})</div><div class="photos">${t.b64Starts.map(s=>`<div class="photo-wrap"><img src="${s}"/></div>`).join('')}</div>`:''}
          ${t.b64Completes?.length?`<div class="photo-group-lbl">✓ Final (${t.b64Completes.length})</div><div class="photos">${t.b64Completes.map(s=>`<div class="photo-wrap"><img src="${s}"/></div>`).join('')}</div>`:''}
        </div>`:''}
        ${t.history&&t.history.length>0?`
        <div class="timeline-title">Historial</div>
        <div class="timeline">
          ${t.history.map(h=>`
            <div class="titem">
              <div class="tdot"></div>
              <div class="ttext">
                <div class="taction">${h.action||''}</div>
                <div class="tmeta">${h.date||''} ${h.user?'· '+h.user:''}</div>
                ${h.note?`<div class="tnote">${h.note}</div>`:''}
                ${h.photoB64?`<img src="${h.photoB64}" class="tnote-img"/>`:''}
              </div>
            </div>`).join('')}
        </div>`:''}
      </div>`).join('');

    const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8">
<title>Archivo Tareas — ${monthLabel}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:Georgia,serif;background:#f7f2eb;color:#1a1208;padding:32px;max-width:860px;margin:0 auto}
  h1{font-size:28px;font-weight:700;color:#1a1208;margin-bottom:4px}
  .sub{font-size:11px;color:#8b7355;letter-spacing:2px;text-transform:uppercase;margin-bottom:8px}
  .summary{display:flex;gap:12px;margin:20px 0 28px;flex-wrap:wrap}
  .stat{background:#fff;border:1px solid #e4d9c8;border-radius:10px;padding:12px 18px;text-align:center;flex:1;min-width:80px}
  .stat-n{font-size:26px;font-weight:800;color:#c9963a;font-family:Georgia,serif}
  .stat-l{font-size:9px;color:#8b7355;text-transform:uppercase;letter-spacing:1px;margin-top:3px}
  .card{background:#fff;border:1px solid #e4d9c8;border-radius:12px;padding:18px 20px;margin-bottom:18px;page-break-inside:avoid}
  .card-header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px;gap:8px;flex-wrap:wrap}
  .badge{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;padding:2px 8px;border-radius:4px;margin-right:4px;display:inline-block}
  .meta{font-size:10px;color:#8b7355;font-weight:700;letter-spacing:.3px}
  .title{font-size:16px;font-weight:700;color:#1a1208;margin-bottom:5px}
  .desc{font-size:12px;color:#555;line-height:1.5;margin-bottom:8px}
  .info-row{display:flex;gap:16px;font-size:10px;color:#8b7355;margin-bottom:10px;flex-wrap:wrap}
  .photos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:10px}
  .photo-wrap img{width:100%;border-radius:8px;object-fit:cover;aspect-ratio:1;display:block}
  .photo-group-lbl{font-size:9px;color:#8b7355;font-weight:800;text-transform:uppercase;letter-spacing:.5px;margin:8px 0 5px}
  .photos-section{margin:10px 0}
  .timeline-title{font-size:9px;color:#c9963a;text-transform:uppercase;letter-spacing:1.5px;font-weight:800;margin:12px 0 6px;border-top:1px solid #e4d9c8;padding-top:10px}
  .timeline{display:flex;flex-direction:column;gap:0}
  .titem{display:flex;gap:10px;padding:7px 0;border-bottom:1px solid #f0e8d8}
  .titem:last-child{border-bottom:none}
  .tdot{width:8px;height:8px;border-radius:50%;background:#c9963a;flex-shrink:0;margin-top:5px}
  .ttext{flex:1}
  .taction{font-size:12px;font-weight:600;color:#1a1208}
  .tmeta{font-size:10px;color:#8b7355;margin-top:1px}
  .tnote{font-size:11px;color:#555;margin-top:4px;line-height:1.4;background:#f7f2eb;padding:6px 8px;border-radius:6px}
  .tnote-img{width:100%;max-height:160px;object-fit:cover;border-radius:8px;margin-top:6px;display:block}
  .footer{margin-top:28px;padding-top:14px;border-top:1px solid #e4d9c8;font-size:10px;color:#bbb;display:flex;justify-content:space-between}
  @media print{body{padding:16px;background:#fff}.card{break-inside:avoid}@page{margin:1.2cm}}
</style></head><body>
<div class="sub">Porta Al Sole · Archivo de Mantenimiento</div>
<h1>${monthLabel}</h1>
<div class="summary">
  <div class="stat"><div class="stat-n">${mTasks.length}</div><div class="stat-l">Total tareas</div></div>
  <div class="stat"><div class="stat-n">${mTasks.filter(t=>t.status==='completado').length}</div><div class="stat-l">Completadas</div></div>
  <div class="stat"><div class="stat-n">${mTasks.filter(t=>t.priority==='urgente').length}</div><div class="stat-l">Urgentes</div></div>
  <div class="stat"><div class="stat-n">${[...new Set(mTasks.map(t=>t.assignee).filter(Boolean))].length}</div><div class="stat-l">Técnicos</div></div>
</div>
${taskBlocks||'<p style="color:#8b7355;font-style:italic">No hay tareas registradas este mes.</p>'}
<div class="footer">
  <span>Porta Al Sole Condos · Sistema de Mantenimiento</span>
  <span>Generado el ${new Date().toLocaleDateString('es-VE',{day:'2-digit',month:'long',year:'numeric'})}</span>
</div>
<script>window.onload=()=>window.print()<\/script>
</body></html>`;

    const nombre = `archivo-tareas-${monthLabel.replace(/\s/g,'-')}`;
    try {
      const pdf = await htmlAPdf(html);
      entregarPdf(pdf, nombre+'.pdf', setPdfListo);
    } catch (e) {
      alert('No se pudo armar el PDF; se descarga la versión web.');
      bajarHtml(html, nombre+'.html');
    }
    setArchiveBusy(false);
    setShowArchivePicker(false);
  };

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      {/* ── ENCABEZADO: título, herramientas y buscador ── */}
      <div style={{background:'#1a1208',padding:'16px 14px 12px',display:'flex',flexDirection:'column',gap:12,flexShrink:0}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
          <div style={{fontFamily:'var(--serif)',fontSize:28,fontWeight:700,color:'#f7f2eb'}}>Tareas</div>
          <div style={{display:'flex',gap:6,position:'relative'}}>
            <button aria-label="Estadísticas de mantenimiento" title="Estadísticas" onClick={()=>setShowStats(true)}
              style={{width:40,height:40,borderRadius:10,border:'1px solid #3a2f20',background:'#2d2316',color:'#e8dcc4',display:'flex',alignItems:'center',justifyContent:'center',cursor:'pointer'}}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>
            </button>
            {isAdmin&&(
              <button aria-label="Exportar y archivo mensual" title="Exportar" onClick={()=>setMenuDescarga(m=>!m)}
                style={{width:40,height:40,borderRadius:10,border:'1px solid #3a2f20',background:'#2d2316',color:'#e8dcc4',display:'flex',alignItems:'center',justifyContent:'center',cursor:'pointer'}}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
              </button>
            )}
            {menuDescarga&&(
              <div style={{position:'absolute',top:46,right:0,zIndex:30,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,boxShadow:'0 8px 24px rgba(0,0,0,.25)',overflow:'hidden',minWidth:210}}>
                <button onClick={()=>{setMenuDescarga(false);exportCSV();}} style={{display:'block',width:'100%',textAlign:'left',padding:'12px 14px',border:'none',background:'transparent',color:'var(--text)',fontSize:13.5,fontWeight:600,cursor:'pointer',borderBottom:'1px solid var(--border)'}}>Exportar lista (CSV)</button>
                <button onClick={()=>{setMenuDescarga(false);setShowArchivePicker(true);}} style={{display:'block',width:'100%',textAlign:'left',padding:'12px 14px',border:'none',background:'transparent',color:'var(--text)',fontSize:13.5,fontWeight:600,cursor:'pointer'}}>Archivo mensual con fotos</button>
              </div>
            )}
          </div>
        </div>
        <div style={{display:'flex',alignItems:'center',gap:8,background:'#2d2316',border:'1px solid #3a2f20',borderRadius:12,padding:'0 12px',height:42}}>
          <Ic d={D.search} sz={16} col="#cdbb9c"/>
          <input aria-label="Buscar" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar tarea, unidad o persona"
            style={{flex:1,minWidth:0,border:'none',outline:'none',background:'transparent',color:'#f7f2eb',fontSize:14,fontFamily:'var(--sans)'}}/>
          {search&&<button aria-label="Borrar búsqueda" onClick={()=>setSearch('')} style={{background:'none',border:'none',color:'#cdbb9c',cursor:'pointer',padding:4,display:'flex'}}><Ic d={D.x} sz={14}/></button>}
        </div>
      </div>

      <div className="page">
        {/* ── FILTROS EN PASTILLAS ── */}
        <div className="hide-scroll" style={{display:'flex',gap:8,overflowX:'auto',padding:'12px 2px 8px',margin:'0 -2px'}}>
          {[['abiertas','Abiertas',conteo.abiertas],['urgentes','Urgentes',conteo.urgentes,'var(--urgent)'],['vencidas','Vencidas',conteo.vencidas],['en_proceso','En proceso',conteo.en_proceso],['completadas','Completadas']].map(([id,lbl,n,c])=>{ const on=vista===id; return (
            <button key={id} onClick={()=>setVista(id)} aria-pressed={on} style={{height:36,padding:'0 14px',borderRadius:18,whiteSpace:'nowrap',flexShrink:0,cursor:'pointer',fontSize:13,fontWeight:on?700:600,fontFamily:'var(--sans)',border:on?'1.5px solid transparent':'1.5px solid var(--border)',background:on?'var(--dark, #1a1208)':'var(--surface)',color:on?'#f7f2eb':(c||'var(--text)')}}>{lbl}{n!=null?` · ${n}`:''}</button>
          );})}
          <select aria-label="Filtrar por unidad" value={unidadF} onChange={e=>setUnidadF(e.target.value)}
            style={{height:36,padding:'0 10px',borderRadius:18,flexShrink:0,cursor:'pointer',fontSize:13,fontWeight:600,fontFamily:'var(--sans)',outline:'none',
              border:`1.5px solid ${unidadF!=='all'?'var(--gold)':'var(--border)'}`,background:'var(--surface)',color:unidadF!=='all'?'var(--gold)':'var(--text)'}}>
            <option value="all">Unidad: todas</option>
            {unidadesConTareas.map(u=><option key={u} value={u}>{uname(u)}</option>)}
          </select>
          {assignees.length>1&&(
            <select aria-label="Filtrar por persona" value={assigneeF} onChange={e=>setAssigneeF(e.target.value)}
              style={{height:36,padding:'0 10px',borderRadius:18,flexShrink:0,cursor:'pointer',fontSize:13,fontWeight:600,fontFamily:'var(--sans)',outline:'none',
                border:`1.5px solid ${assigneeF!=='all'?'var(--gold)':'var(--border)'}`,background:'var(--surface)',color:assigneeF!=='all'?'var(--gold)':'var(--text)'}}>
              <option value="all">Persona: todas</option>
              {assignees.map(a=><option key={a} value={a}>{a}</option>)}
            </select>
          )}
        </div>

        {verifSobrantes.length>0&&(
          <div style={{display:'flex',alignItems:'center',gap:10,background:'rgba(201,150,58,.08)',
            border:'1px solid rgba(201,150,58,.3)',borderRadius:11,padding:'10px 12px',margin:'0 0 10px'}}>
            <span style={{fontSize:19,flexShrink:0}}>🧹</span>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:12,fontWeight:700,color:'var(--gold)'}}>
                {verifSobrantes.length} verificación{verifSobrantes.length!==1?'es':''} repetida{verifSobrantes.length!==1?'s':''}
              </div>
              <div style={{fontSize:10,color:'var(--muted)',marginTop:1,lineHeight:1.4}}>
                Unidades con varias del mismo tipo sin hacer. Se conserva la más reciente de cada una.
              </div>
            </div>
            <button onClick={limpiarVerificaciones} disabled={!!limpBusy}
              style={{background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:8,
                padding:'7px 12px',fontSize:11,fontWeight:800,cursor:limpBusy?'default':'pointer',flexShrink:0}}>
              {limpBusy || 'Limpiar'}
            </button>
          </div>
        )}

        {loading ? <div className="spinner"/> : filtered.length===0 ? (
          (search || vista!=='abiertas' || unidadF!=='all' || assigneeF!=='all') ? (
            <div className="empty">
              <div className="empty-icon"><Ic d={D.check} sz={22} col="var(--done)"/></div>
              <div className="empty-t">Sin resultados</div>
              <div className="empty-s">{search ? `No hay tareas que coincidan con "${search}"` : 'No hay tareas con estos filtros.'}</div>
            </div>
          ) : (()=>{
            const dayMs = 86400000;
            const daysAgo = d => Math.floor((Date.now()-new Date(d).getTime())/dayMs);
            const lastActivity = t => {
              const hs = (t.history||[]).map(h=>h.date).filter(Boolean).sort();
              return hs.length ? hs[hs.length-1] : t.createdAt;
            };
            // Unidades sin actividad reciente (>60 días sin ninguna tarea)
            const UMBRAL = 60;
            const inactivas = UNIT_IDS.filter(u=>!vendidaHoy(u)).map(uid=>{
              const ts = tasks.filter(t=>t.unitId===uid);
              if (ts.length===0) return { uid, dias:null };
              const last = ts.map(lastActivity).sort();
              return { uid, dias: daysAgo(last[last.length-1]) };
            }).filter(x=>x.dias===null||x.dias>UMBRAL)
              .sort((a,b)=>(b.dias??9999)-(a.dias??9999));
            // Últimas completadas
            const doneDate = t => {
              const h = (t.history||[]).filter(x=>/completado/i.test(x.action||'')).map(x=>x.date).sort();
              return h.length ? h[h.length-1] : lastActivity(t);
            };
            const completadas = tasks.filter(t=>t.status==='completado')
              .map(t=>({...t,_done:doneDate(t)}))
              .sort((a,b)=>String(b._done).localeCompare(String(a._done)))
              .slice(0,12);
            const fmtD = d => { try { return new Date(d).toLocaleDateString('es',{day:'numeric',month:'short'}); } catch(e){ return String(d).slice(0,10); } };

            return (
              <div style={{display:'flex',flexDirection:'column',gap:16,paddingBottom:20}}>
                <div className="empty" style={{padding:'18px 0 4px'}}>
                  <div className="empty-icon"><Ic d={D.check} sz={22} col="var(--done)"/></div>
                  <div className="empty-t">Todo al día</div>
                  <div className="empty-s">No hay tareas activas pendientes.</div>
                </div>

                {/* Unidades sin actividad reciente */}
                {inactivas.length>0&&(
                  <div>
                    <div className="dash-section-title" style={{marginBottom:8}}>👁 Sin actividad reciente</div>
                    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))',gap:7}}>
                      {inactivas.map(x=>(
                        <div key={x.uid} style={{display:'flex',alignItems:'center',gap:9,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'8px 11px'}}>
                          <span style={{fontSize:9,fontWeight:800,color:'var(--gold)',background:'rgba(201,150,58,.1)',padding:'3px 8px',borderRadius:6,flexShrink:0,letterSpacing:.3}}>{uname(x.uid)}</span>
                          <span style={{fontSize:10,color:'var(--muted)',lineHeight:1.3}}>
                            {x.dias===null?'sin tareas registradas':`hace ${x.dias} días`}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div style={{fontSize:9,color:'var(--muted)',marginTop:6,fontStyle:'italic'}}>Unidades sin tareas en los últimos {UMBRAL} días — quizás merezcan una inspección.</div>
                  </div>
                )}

                {/* Historial de completadas */}
                {completadas.length>0&&(
                  <div>
                    <div className="dash-section-title" style={{marginBottom:8}}>✔ Últimas completadas</div>
                    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(270px,1fr))',gap:8}}>
                      {completadas.map(t=>{
                        const foto = t.photoComplete || t.photoStart;
                        const catIco = {electricidad:'⚡',plomería:'🚿',aires:'❄️',pintura:'🎨',cerrajería:'🔑',mantenimiento:'🔧',limpieza:'🧹'}[t.category] || '✓';
                        return (
                          <div key={t.id} onClick={()=>setSel(t)} style={{display:'flex',alignItems:'center',gap:11,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'9px 11px',cursor:'pointer'}}>
                            {foto?(
                              <img src={foto} alt="" loading="lazy" style={{width:52,height:52,borderRadius:9,objectFit:'cover',flexShrink:0,border:'1px solid var(--border)'}}/>
                            ):(
                              <div style={{width:52,height:52,borderRadius:9,flexShrink:0,background:'var(--bg)',border:'1px solid var(--border)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:20}}>{catIco}</div>
                            )}
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:12,fontWeight:650,color:'var(--text)',lineHeight:1.3,overflow:'hidden',display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical'}}>{t.title}</div>
                              <div style={{display:'flex',alignItems:'center',gap:6,marginTop:4,flexWrap:'wrap'}}>
                                <span style={{fontSize:9,fontWeight:800,color:'var(--gold)',background:'rgba(201,150,58,.1)',padding:'2px 7px',borderRadius:6,letterSpacing:.3}}>{uname(t.unitId)}</span>
                                <span style={{fontSize:9,color:'var(--muted)'}}>{t.assignee||''}{t.assignee?' · ':''}{fmtD(t._done)}</span>
                              </div>
                            </div>
                            <Ic d={D.check} sz={15} col="var(--done)"/>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        ) : (
          <div style={{display:'flex',flexDirection:'column',gap:10,paddingBottom:96}}>
            {grupos.map(g=>(
              <React.Fragment key={g.id}>
                <div style={{fontSize:11.5,fontWeight:800,letterSpacing:1.2,textTransform:'uppercase',color:g.id==='vencidas'?'var(--urgent)':'var(--muted)',padding:'6px 2px 0'}}>
                  {g.titulo} <span style={{fontWeight:600,opacity:.7}}>· {g.items.length}</span>
                </div>
                {g.items.map(task=>{
                  const pc = pColor(task.priority);
                  const od = vencida(task);
                  const hecha = task.status==='completado';
                  const huesped = !hecha && llegaHoy(task.unitId);
                  const fotos = (task.photosStart?.length||0) + (task.photosComplete?.length||0) || ((task.photoStart?1:0)+(task.photoComplete?1:0));
                  return (
                    <div key={task.id} className="tcard" style={{display:'flex',gap:12,padding:'12px 12px 12px 0',borderRadius:16,background:'var(--surface)',border:'1px solid var(--border)',alignItems:'stretch',opacity:hecha?.75:1}}>
                      <span style={{width:5,borderRadius:'0 4px 4px 0',background:pc,flexShrink:0}}/>
                      <div onClick={()=>setSel(task)} style={{flex:1,minWidth:0,display:'flex',flexDirection:'column',gap:4,cursor:'pointer'}}>
                        <div style={{display:'flex',alignItems:'center',gap:6,fontSize:12,fontWeight:700,minWidth:0}}>
                          <span style={{color:pc,flexShrink:0}}>{uname(task.unitId)}</span>
                          <span style={{color:'var(--muted)',opacity:.6}}>·</span>
                          <span style={{color:'var(--muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',textTransform:'capitalize'}}>{[task.level,task.category].filter(Boolean).join(' · ')}</span>
                          {task.priority==='urgente'&&!hecha&&<span style={{marginLeft:'auto',flexShrink:0,fontSize:10,letterSpacing:.6,textTransform:'uppercase',color:'#fff',background:'var(--urgent)',borderRadius:6,padding:'2px 7px'}}>Urgente</span>}
                          {task.status==='en_proceso'&&<span style={{marginLeft:task.priority==='urgente'?0:'auto',flexShrink:0,fontSize:10,fontWeight:700,color:'var(--gold)',background:'var(--gold-dim)',borderRadius:6,padding:'2px 7px'}}>En proceso</span>}
                        </div>
                        <div style={{fontSize:15,fontWeight:700,lineHeight:1.3,color:'var(--text)',textDecoration:hecha?'line-through':'none'}}>{task.title}</div>
                        <div style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap',fontSize:12,color:'var(--muted)'}}>
                          {task.assignee&&<span>{task.assignee}</span>}
                          {fechaDe(task)&&<><span>·</span><span style={od?{color:'var(--urgent)',fontWeight:700}:{}}>{od?`Venció ${fechaCorta(fechaDe(task))}`:fechaDe(task)===hoyISO?'Vence hoy':fechaCorta(fechaDe(task))}</span></>}
                          {huesped&&<><span>·</span><span style={{color:'var(--urgent)',fontWeight:700}}>Llega huésped hoy</span></>}
                          {fotos>0&&<span style={{display:'flex',alignItems:'center',gap:3}}>📷 {fotos}</span>}
                        </div>
                      </div>
                      <button aria-label={hecha?'Volver a abrir':'Marcar como completada'} title={hecha?'Volver a abrir':'Completar'}
                        onClick={e=>{e.stopPropagation();toggleDone(task);}}
                        style={{width:46,height:46,alignSelf:'center',borderRadius:13,flexShrink:0,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center',
                          border:'1.5px solid rgba(45,110,78,.3)',background:'rgba(45,110,78,.08)'}}>
                        {hecha ? <Ic d={D.undo} sz={17} col="var(--done)"/> : <Ic d={D.check} sz={21} col="var(--done)" sw={2.6}/>}
                      </button>
                    </div>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        )}
      </div>

      <style>{`
        .fab-foto{right:auto !important;left:max(16px, calc(50% - 215px + 16px))}
        .con-lateral .fab-foto{left:calc(50% - 284px)}
        @media (min-width:1400px){ .con-lateral .fab-foto{left:calc(50% - 314px)} }
        .fab-nueva{right:max(82px, calc(50% - 215px + 82px))}
        @media (min-width:900px){ .fab-nueva{right:calc(50% - 328px)} .con-lateral .fab-nueva{right:calc(50% - 438px)} }
        @media (min-width:1400px){ .fab-nueva{right:calc(50% - 358px)} .con-lateral .fab-nueva{right:calc(50% - 468px)} }
      `}</style>
      {/* Atajo de cámara: abre la cámara y de ahí al formulario con la foto
          ya cargada. Evita que la foto quede ocupando la galería del teléfono. */}
      <label className="fab fab-foto" style={{paddingLeft:16,paddingRight:18,cursor:'pointer',background:'#1a1208',color:'#f7f2eb',borderRadius:25}}
        title="Foto rápida">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="3.5"/></svg> Foto
        <input type="file" accept="image/*" capture="environment" style={{display:'none'}}
          onChange={async e=>{
            const file = e.target.files[0]; e.target.value='';
            if (!file) return;
            const data = await compressImage(file, 1200, 0.8);
            if (data) { setFotoInicial(data); setShowNew(true); }
          }}/>
      </label>

      <button className="fab fab-nueva" onClick={()=>{setFotoInicial(null);setShowNew(true);}} style={{background:'var(--gold)',color:'#1a1208',borderRadius:25}}>
        <Ic d={D.plus} sz={16} sw={2.5}/> Nueva tarea
      </button>
      {showNew&&<NewTaskModal fotoInicial={fotoInicial} onClose={()=>{setShowNew(false);setFotoInicial(null);}} onSaved={()=>{setShowNew(false);setFotoInicial(null);reloadTasks();}}/>}
      {sel&&<TaskDetailModal task={sel} onClose={()=>setSel(null)} onUpdated={()=>{setSel(null);reloadTasks();}}/>}
      {showStats&&(()=>{
        const doneDate = t => {
          const h = (t.history||[]).filter(x=>/completado/i.test(x.action||'')).map(x=>x.date).sort();
          return h.length ? h[h.length-1] : t.createdAt;
        };
        const done = tasks.filter(t=>t.status==='completado');
        // Completadas por mes (últimos 6 meses)
        const meses = [];
        for (let i=5;i>=0;i--) {
          const d = new Date(now.getFullYear(), now.getMonth()-i, 1);
          const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
          meses.push({ k, lbl: d.toLocaleDateString('es',{month:'short'}), n: done.filter(t=>String(doneDate(t)).slice(0,7)===k).length });
        }
        const maxMes = Math.max(1,...meses.map(m=>m.n));
        // Por técnico
        const techs = {};
        tasks.forEach(t=>{ const a=t.assignee||'(sin asignar)'; if(!techs[a])techs[a]={done:0,activas:0}; t.status==='completado'?techs[a].done++:techs[a].activas++; });
        const techList = Object.entries(techs).sort((a,b)=>b[1].done-a[1].done);
        // Por unidad (top 8, todas las tareas)
        const porU = {};
        tasks.forEach(t=>{ porU[t.unitId]=(porU[t.unitId]||0)+1; });
        const uniList = Object.entries(porU).sort((a,b)=>b[1]-a[1]).slice(0,8);
        const maxU = Math.max(1,...uniList.map(([,n])=>n));
        // Por categoría
        const cats = {};
        tasks.forEach(t=>{ const c=t.category||'otro'; cats[c]=(cats[c]||0)+1; });
        const catList = Object.entries(cats).sort((a,b)=>b[1]-a[1]);
        // Tiempo promedio de resolución
        const dias = done.map(t=>{
          const a=new Date(t.createdAt).getTime(), b=new Date(doneDate(t)).getTime();
          return (b-a)/86400000;
        }).filter(d=>isFinite(d)&&d>=0);
        const avg = dias.length ? (dias.reduce((s,d)=>s+d,0)/dias.length) : null;

        const barRow = (lbl, n, max, extra) => (
          <div key={lbl} style={{display:'flex',alignItems:'center',gap:8,marginBottom:5}}>
            <span style={{width:78,fontSize:10,fontWeight:700,color:'var(--gold)',flexShrink:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{lbl}</span>
            <div style={{flex:1,height:8,background:'var(--bg)',borderRadius:4,overflow:'hidden'}}>
              <div style={{width:`${(n/max)*100}%`,height:'100%',background:'var(--gold)',borderRadius:4}}/>
            </div>
            <span style={{fontSize:10,fontWeight:800,color:'var(--text)',flexShrink:0,minWidth:24,textAlign:'right'}}>{n}</span>
            {extra&&<span style={{fontSize:9,color:'var(--muted)',flexShrink:0}}>{extra}</span>}
          </div>
        );

        return (
          <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&setShowStats(false)}>
            <div style={{background:'var(--surface)',borderRadius:14,padding:'18px 16px',maxWidth:420,width:'94%',maxHeight:'85vh',overflowY:'auto'}} className="hide-scroll">
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:14}}>
                <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)'}}>📊 Estadísticas de mantenimiento</div>
                <button onClick={()=>setShowStats(false)} style={{background:'none',border:'none',color:'var(--muted)',fontSize:18,cursor:'pointer'}}>×</button>
              </div>

              {/* KPIs superiores */}
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:16}}>
                <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:10,padding:'10px',textAlign:'center'}}>
                  <div style={{fontSize:18,fontWeight:800,fontFamily:'var(--serif)',color:'var(--done)'}}>{done.length}</div>
                  <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.4,fontWeight:700,marginTop:2}}>Completadas total</div>
                </div>
                <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:10,padding:'10px',textAlign:'center'}}>
                  <div style={{fontSize:18,fontWeight:800,fontFamily:'var(--serif)',color:'var(--gold)'}}>{avg!==null?avg.toFixed(1):'—'}</div>
                  <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.4,fontWeight:700,marginTop:2}}>Días promedio de resolución</div>
                </div>
              </div>

              {/* Completadas por mes */}
              <div className="dash-section-title" style={{marginBottom:8}}>Completadas por mes</div>
              <div style={{display:'flex',alignItems:'flex-end',gap:6,height:90,marginBottom:4}}>
                {meses.map(m=>(
                  <div key={m.k} style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:3,height:'100%',justifyContent:'flex-end'}}>
                    <span style={{fontSize:9,fontWeight:700,color:'var(--muted)'}}>{m.n||''}</span>
                    <div style={{width:'100%',maxWidth:34,height:`${(m.n/maxMes)*62}px`,minHeight:m.n?3:0,background:'var(--done)',opacity:.75,borderRadius:'4px 4px 0 0'}}/>
                    <span style={{fontSize:8,color:'var(--muted)',textTransform:'capitalize'}}>{m.lbl}</span>
                  </div>
                ))}
              </div>

              {/* Por técnico */}
              <div className="dash-section-title" style={{margin:'14px 0 8px'}}>Por técnico</div>
              {techList.map(([a,v])=>barRow(a, v.done, Math.max(1,...techList.map(([,x])=>x.done)), v.activas?`+${v.activas} activas`:''))}

              {/* Unidades con más tareas */}
              <div className="dash-section-title" style={{margin:'14px 0 8px'}}>Unidades con más tareas</div>
              {uniList.map(([u,n])=>barRow(uname(parseInt(u)), n, maxU))}

              {/* Por categoría */}
              <div className="dash-section-title" style={{margin:'14px 0 8px'}}>Por categoría</div>
              <div style={{display:'flex',flexWrap:'wrap',gap:6}}>
                {catList.map(([c,n])=>(
                  <span key={c} style={{fontSize:10,fontWeight:700,color:'var(--text)',background:'var(--bg)',border:'1px solid var(--border)',borderRadius:8,padding:'4px 10px'}}>
                    {c} <strong style={{color:'var(--gold)'}}>{n}</strong>
                  </span>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* MONTHLY ARCHIVE PICKER */}
      {showArchivePicker&&(()=>{
        const now2 = new Date();
        const MONTHS_S = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
        const MONTHS_F = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
        // Build available months from tasks
        const available = [...new Set(tasks.map(t=>{
          const d = new Date(t.createdAt);
          return isNaN(d)?null:`${d.getFullYear()}-${d.getMonth()}`;
        }).filter(Boolean))].sort((a,b)=>b.localeCompare(a)).map(s=>{
          const [y,m] = s.split('-').map(Number);
          return {year:y, month:m, label:`${MONTHS_F[m]} ${y}`};
        });
        return (
          <div className="overlay" onClick={()=>!archiveBusy&&setShowArchivePicker(false)}>
            <div className="modal" onClick={e=>e.stopPropagation()}>
              <div className="mhandle"/>
              <div className="mtitle">📦 Archivo mensual</div>
              <div style={{fontSize:12,color:'var(--muted)',marginBottom:16,lineHeight:1.5}}>
                Descarga un archivo HTML con todas las tareas del mes seleccionado, incluyendo las fotos embebidas. Ideal para guardar en disco y limpiar Cloudinary.
              </div>
              {archiveBusy?(
                <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:12,padding:'24px 0'}}>
                  <div className="spinner"/>
                  <div style={{fontSize:12,color:'var(--muted)'}}>Descargando fotos y generando archivo...</div>
                </div>
              ):(
                <div style={{display:'flex',flexDirection:'column',gap:7,maxHeight:'55vh',overflowY:'auto'}} className="hide-scroll">
                  {available.length===0
                    ? <div style={{fontSize:12,color:'var(--muted)',textAlign:'center',padding:'20px 0'}}>No hay tareas registradas aún.</div>
                    : available.map((item,i)=>{
                        const count = tasks.filter(t=>{
                          const d=new Date(t.createdAt);
                          return d.getFullYear()===item.year&&d.getMonth()===item.month;
                        }).length;
                        return (
                          <button key={i} onClick={()=>exportMonthlyArchive(item.year, item.month)}
                            style={{display:'flex',justifyContent:'space-between',alignItems:'center',
                              background:'var(--bg)',border:'1.5px solid var(--border)',borderRadius:10,
                              padding:'12px 14px',cursor:'pointer',transition:'border-color .15s',textAlign:'left'}}
                            onMouseOver={e=>e.currentTarget.style.borderColor='var(--gold)'}
                            onMouseOut={e=>e.currentTarget.style.borderColor='var(--border)'}>
                            <div>
                              <div style={{fontSize:14,fontWeight:700,color:'var(--text)'}}>{item.label}</div>
                              <div style={{fontSize:10,color:'var(--muted)',marginTop:2}}>{count} tarea{count!==1?'s':''}</div>
                            </div>
                            <div style={{fontSize:11,color:'var(--gold)',fontWeight:700,display:'flex',alignItems:'center',gap:4}}>
                              <Ic d={D.dl} sz={13} col="var(--gold)"/> Descargar
                            </div>
                          </button>
                        );
                      })
                  }
                </div>
              )}
              {!archiveBusy&&<button className="mcancel" style={{marginTop:16,width:'100%'}} onClick={()=>setShowArchivePicker(false)}>Cerrar</button>}
            </div>
          </div>
        );
      })()}
      <PdfListo p={pdfListo} onClose={()=>setPdfListo(null)}/>
    </div>
  );
}

export default TasksScreen;

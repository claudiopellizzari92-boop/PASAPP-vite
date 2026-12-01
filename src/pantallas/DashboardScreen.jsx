// src/pantallas/DashboardScreen.jsx — Porta al Sole
// 2026-12-01: tarjeta «Avisos en este celular» para activar las notificaciones
// 2026-12-01: tarjeta «Revisión entre huéspedes · hoy» (lista con ✓/✗; las fallas crean tareas)
// 2026-12-01: tarjeta «PIN del mes» (cambio mensual del PIN de cada casa)
// 2026-12-01: nuevo encabezado + tarjetas «Resumen del día» y «Por aprobar» dentro del Inicio
// 2026-11-30: separado de App.jsx
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, SPECIAL, UNIT_IDS, uname, useAuth, vendidaHoy } from '../nucleo.jsx';
import { TarjetaPines } from '../CambioPin.jsx';
import { TarjetaRevisiones } from '../RevisionCasa.jsx';
import { ActivarAvisos } from '../ActivarAvisos.jsx';

// Notificación compatible con Android y escritorio.
// En Android, `new Notification()` está prohibido (crashea la app);
// hay que usar el service worker: registration.showNotification().
const showNotif = async (title, opts) => {
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.showNotification) { await reg.showNotification(title, opts); return; }
    }
    new Notification(title, opts); // fallback escritorio sin SW
  } catch (e) { console.log('No se pudo mostrar la notificación:', e); }
};

// Semana ISO (YYYY-Www) de una fecha dada — para el recordatorio de medición
const isoWeekOf = (date) => {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const ys = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const wn = Math.ceil((((d - ys) / 86400000) + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(wn).padStart(2,'0')}`;
};

/* DASHBOARD SCREEN */
function DashboardScreen({ onNavigate }) {
  const { user, token, tasks:allTasks, measurements, loadDemoData, reservations, authFetch, reloadTasks } = useAuth();

  // ── Resumen del día y propuestas del agente (las ventanas completas las abre el asistente) ──
  const [resumenHoy, setResumenHoy] = useState(null);
  const [porAprobar, setPorAprobar] = useState([]);
  useEffect(() => {
    if (!token) return;
    const h = { Authorization: `Bearer ${token}` };
    const cargarProp = () => fetch('/api/propuestas', { headers: h }).then(r => r.ok ? r.json() : null).then(d => d && setPorAprobar(d.propuestas || [])).catch(() => {});
    fetch('/api/resumen', { headers: h }).then(r => r.ok ? r.json() : null).then(d => d && setResumenHoy(d)).catch(() => {});
    cargarProp();
    window.addEventListener('ps:propuestas-cambio', cargarProp);
    return () => window.removeEventListener('ps:propuestas-cambio', cargarProp);
  }, [token]);
  const abrirResumen = () => window.dispatchEvent(new Event('ps:resumen'));
  const abrirPropuestas = () => window.dispatchEvent(new Event('ps:propuestas'));
  // Primeras líneas con contenido del resumen (sin la línea de saludo)
  const lineasResumen = String(resumenHoy?.texto || '').split('\n').map(l => l.trim())
    .filter(l => l && !/^☀|^buenos d/i.test(l) && !/:$/.test(l)).slice(0, 3)
    .map(l => l.replace(/^[•\-\d.)\s]+/, ''));
  const fechaHoy = (f => f.charAt(0).toUpperCase() + f.slice(1))(new Date().toLocaleDateString('es', { weekday:'long', day:'numeric', month:'long' }));
  const tasks = allTasks || [];
  const now = new Date();
  const [verifBusy, setVerifBusy] = useState('');
  const [verifOpenDay, setVerifOpenDay] = useState({});

  // ── Occupancy calculations ────────────────────────────────────
  const rentableUnits = UNIT_IDS.filter(id=>id!==100&&id!==101&&!vendidaHoy(id)); // sin Recepcion/Areas Comunes ni unidades vendidas
  const occupiedNow   = rentableUnits.filter(uid=>reservations.some(r=>r.unitId===uid&&r.checkIn<=now&&r.checkOut>=now));
  const checkinsToday = reservations.filter(r=>r.checkIn.toDateString()===now.toDateString());
  const checkoutsToday= reservations.filter(r=>r.checkOut.toDateString()===now.toDateString());

  // Monthly occupancy % for current month
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthEnd   = new Date(now.getFullYear(), now.getMonth()+1, 0);
  const daysInMonth= monthEnd.getDate();
  const monthOccRate = reservations.length>0 ? (() => {
    let totalOccDays = 0;
    rentableUnits.forEach(uid => {
      reservations.filter(r=>r.unitId===uid).forEach(r => {
        const start = r.checkIn < monthStart ? monthStart : r.checkIn;
        const end   = r.checkOut > monthEnd  ? monthEnd  : r.checkOut;
        if (start < end) totalOccDays += (end-start)/(1000*60*60*24);
      });
    });
    return Math.round(totalOccDays / (rentableUnits.length * daysInMonth) * 100);
  })() : null;

  // Checkins next 7 days
  const next7 = new Date(now); next7.setDate(now.getDate()+7);
  const upcomingCheckins = reservations.filter(r=>r.checkIn>now&&r.checkIn<=next7)
    .sort((a,b)=>a.checkIn-b.checkIn);

  // ── Medición semanal de agua pendiente ────────────────────────
  // Solo considera unidades que ya tienen historial de agua (se autoadapta
  // si alguna unidad deja de medirse o se agrega una nueva).
  const semanaActual = isoWeekOf(now);
  const aguaTracked  = [...new Set((measurements||[]).filter(m=>m.type==='agua').map(m=>m.unitId))].filter(uid=>!vendidaHoy(uid));
  const aguaMissing  = aguaTracked.filter(uid =>
    !(measurements||[]).some(m=>m.type==='agua' && m.week===semanaActual && m.unitId===uid)
  ).sort((a,b)=>a-b);
  const aguaPendiente = aguaTracked.length > 0 && aguaMissing.length > 0;

  // ── Notificaciones ───────────────────────────────────────────
  useEffect(() => {
    if (!('Notification' in window) || !allTasks || !allTasks.length) return;
    const overdue = tasks.filter(t=>t.dueDate&&new Date(t.dueDate)<now&&t.status!=='completado');
    const urgent  = tasks.filter(t=>t.priority==='urgente'&&t.status!=='completado');
    const notify = () => {
      if (overdue.length > 0) {
        showNotif('Porta Al Sole', {
          body: overdue.length + ' tarea(s) vencida(s): ' + overdue.slice(0,2).map(t=>t.title).join(', '),
          icon: 'apple-touch-icon.png', tag: 'overdue',
        });
      } else if (urgent.length > 0) {
        showNotif('Porta Al Sole', {
          body: urgent.length + ' tarea(s) urgente(s) pendiente(s)',
          icon: 'apple-touch-icon.png', tag: 'urgent',
        });
      }
    };
    if (Notification.permission === 'granted') notify();
    else if (Notification.permission === 'default') Notification.requestPermission().then(p=>{ if(p==='granted') notify(); });
  }, [allTasks]);

  // ── Notificación diaria de movimientos (check-in/out) ─────────
  useEffect(() => {
    if (!('Notification' in window) || !reservations.length) return;
    if (checkinsToday.length === 0 && checkoutsToday.length === 0) return;

    const hoyStr = now.toDateString();
    // Evitar repetir el aviso el mismo día
    if (localStorage.getItem('pas_movimientos_aviso') === hoyStr) return;

    const avisar = () => {
      const partes = [];
      if (checkinsToday.length>0)  partes.push(`${checkinsToday.length} entrada(s)`);
      if (checkoutsToday.length>0) partes.push(`${checkoutsToday.length} salida(s)`);
      const unidadesIn  = checkinsToday.map(r=>uname(r.unitId)).join(', ');
      const unidadesOut = checkoutsToday.map(r=>uname(r.unitId)).join(', ');
      let body = `Hoy: ${partes.join(' y ')}.`;
      if (unidadesIn)  body += `\n✈ Entran: ${unidadesIn}`;
      if (unidadesOut) body += `\n🚪 Salen: ${unidadesOut}`;
      showNotif('🏠 Movimientos de hoy — Porta Al Sole', {
        body, icon: 'apple-touch-icon.png', tag: 'movimientos-dia',
      });
      localStorage.setItem('pas_movimientos_aviso', hoyStr);
    };

    if (Notification.permission === 'granted') avisar();
    else if (Notification.permission === 'default') Notification.requestPermission().then(p=>{ if(p==='granted') avisar(); });
  }, [reservations]);

  // ── Recordatorio semanal de medición de agua ──────────────────
  // Una vez por día, mientras falten unidades por medir esta semana.
  useEffect(() => {
    if (!('Notification' in window) || !measurements || !measurements.length) return;
    if (!aguaPendiente) return;
    const hoyStr = now.toDateString();
    if (localStorage.getItem('pas_agua_aviso') === hoyStr) return;

    const avisar = () => {
      const lista = aguaMissing.slice(0,6).map(uname).join(', ') + (aguaMissing.length>6?'…':'');
      showNotif('💧 Medición semanal de agua', {
        body: `Falta${aguaMissing.length!==1?'n':''} ${aguaMissing.length} unidad${aguaMissing.length!==1?'es':''} por medir esta semana:\n${lista}`,
        icon: 'apple-touch-icon.png', tag: 'agua-semanal',
      });
      localStorage.setItem('pas_agua_aviso', hoyStr);
    };
    if (Notification.permission === 'granted') avisar();
  }, [measurements]);

  const greeting = () => {
    const h = now.getHours();
    if (h < 12) return 'Buenos días';
    if (h < 18) return 'Buenas tardes';
    return 'Buenas noches';
  };

  // KPIs
  const urgentes   = tasks.filter(t=>t.priority==='urgente'&&t.status!=='completado');
  const pendientes = tasks.filter(t=>t.status==='pendiente');
  const enProceso  = tasks.filter(t=>t.status==='en_proceso');
  const completadas= tasks.filter(t=>t.status==='completado');
  const vencidas   = tasks.filter(t=>t.dueDate&&new Date(t.dueDate)<now&&t.status!=='completado');

  // Recent activity (last 8 history entries across all tasks)
  const recentActivity = tasks
    .flatMap(t=>(t.history||[]).map(h=>({...h,taskTitle:t.title,taskId:t.id,unitId:t.unitId})))
    .sort((a,b)=>new Date(b.date)-new Date(a.date))
    .slice(0,6);

  // Tasks per unit (top 5)
  const unitCounts = UNIT_IDS.filter(uid=>!vendidaHoy(uid)).map(uid=>({
    uid, count: tasks.filter(t=>t.unitId===uid&&t.status!=='completado').length
  })).filter(u=>u.count>0).sort((a,b)=>b.count-a.count).slice(0,5);
  const maxCount = unitCounts[0]?.count || 1;

  return (
    <div className="dash">
      {/* HEADER */}
      <div className="dash-hd" style={{paddingBottom:16}}>
        <div className="dash-greeting" style={{textTransform:'none'}}>{fechaHoy}</div>
        <div className="dash-name" style={{fontSize:28,lineHeight:1.15}}>{greeting()}, {(user?.displayName||user?.username||'').split(' ')[0]}</div>
        <div className="dash-kpis" style={{gridTemplateColumns:'repeat(3,minmax(0,1fr))'}}>
          <div className="dash-kpi" onClick={()=>onNavigate('tasks')} style={{cursor:'pointer'}}>
            <div className="dash-kpi-n" style={{color:'#ff8a7a'}}>{urgentes.length}</div>
            <div className="dash-kpi-l">Urgentes</div>
          </div>
          <div className="dash-kpi" onClick={()=>onNavigate('tasks')} style={{cursor:'pointer'}}>
            <div className="dash-kpi-n" style={{color:'var(--gold2, #e8c46a)'}}>{pendientes.length + enProceso.length}</div>
            <div className="dash-kpi-l">Abiertas</div>
          </div>
          <div className="dash-kpi" onClick={()=>onNavigate('reservations')} style={{cursor:'pointer'}}>
            <div className="dash-kpi-n" style={{color:'#9ed8b4'}}>{occupiedNow.length}<span style={{fontSize:'.6em',opacity:.75}}>/{rentableUnits.length}</span></div>
            <div className="dash-kpi-l">Ocupadas</div>
          </div>
        </div>
      </div>

      <div className="dash-body">
        <div className="dash-cols">
        <div className="dash-col">

        {/* ── RESUMEN DEL DÍA ── */}
        {resumenHoy?.texto && (
          <div style={{background:'var(--surface)',border:'1px solid rgba(201,150,58,.35)',borderRadius:16,padding:'13px 15px',marginBottom:12,display:'flex',flexDirection:'column',gap:7}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
              <div style={{fontSize:14,fontWeight:700,color:'var(--text)'}}>☀️ Resumen del día{resumenHoy.esDeHoy?'':' (de ayer)'}</div>
              <button onClick={abrirResumen} style={{background:'none',border:'none',color:'var(--gold)',fontSize:12.5,fontWeight:700,cursor:'pointer',padding:'6px 0',minHeight:32}}>Ver completo</button>
            </div>
            {lineasResumen.length>0 && (
              <ul style={{margin:0,paddingLeft:17,display:'flex',flexDirection:'column',gap:3,fontSize:13,lineHeight:1.45,color:'var(--text)'}}>
                {lineasResumen.map((l,i)=><li key={i}>{l}</li>)}
              </ul>
            )}
          </div>
        )}

        {/* ── POR APROBAR (propuestas del agente) ── */}
        {porAprobar.length>0 && (
          <div style={{background:'var(--surface)',border:'1.5px solid var(--gold)',borderRadius:16,padding:'12px 15px',marginBottom:12,display:'flex',alignItems:'center',gap:12}}>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:10.5,fontWeight:800,letterSpacing:1,textTransform:'uppercase',color:'var(--gold)'}}>❄️ Por aprobar · {porAprobar.length}</div>
              <div style={{fontSize:14,fontWeight:700,color:'var(--text)',marginTop:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                {porAprobar.map(p=>`${p.unidad} · A/C`).join(', ')}
              </div>
            </div>
            <button onClick={abrirPropuestas} style={{height:42,padding:'0 15px',border:'none',borderRadius:10,background:'var(--gold)',color:'#1a1208',fontWeight:800,fontSize:13,cursor:'pointer',flexShrink:0}}>Revisar</button>
          </div>
        )}

        {/* ── ACTIVAR AVISOS EN ESTE CELULAR (solo si faltan) ── */}
        <ActivarAvisos/>

        {/* ── REVISIÓN ENTRE HUÉSPEDES DE HOY ── */}
        <TarjetaRevisiones/>

        {/* ── CAMBIO MENSUAL DEL PIN (Claudio y Ricardo) ── */}
        <TarjetaPines/>

        {/* ── MEDICIÓN SEMANAL DE AGUA PENDIENTE ── */}
        {aguaPendiente && (
          <div onClick={()=>onNavigate('records')} style={{
            display:'flex', alignItems:'center', gap:11, cursor:'pointer',
            background:'rgba(36,113,163,.10)', border:'1px solid rgba(36,113,163,.30)',
            borderRadius:'var(--radius)', padding:'11px 13px', marginBottom:12,
          }}>
            <span style={{fontSize:20,flexShrink:0}}>💧</span>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:12.5,fontWeight:700,color:'#5aa7d6'}}>
                Medición semanal de agua pendiente
              </div>
              <div style={{fontSize:11,color:'var(--muted)',marginTop:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                Falta{aguaMissing.length!==1?'n':''} {aguaMissing.length} de {aguaTracked.length}: {aguaMissing.slice(0,5).map(uname).join(', ')}{aguaMissing.length>5?'…':''}
              </div>
            </div>
            <span style={{color:'var(--muted)',fontSize:16,flexShrink:0}}>›</span>
          </div>
        )}

        {/* ── VERIFICACIONES DE UNIDADES (salidas y entradas próximas) ── */}
        {(()=>{
          const in7 = new Date(now.getFullYear(),now.getMonth(),now.getDate()+7);
          const hoy0 = new Date(now.getFullYear(),now.getMonth(),now.getDate());
          const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
          // Recolectar eventos y fusionar salida+entrada del mismo día en "cambio"
          const evMap = {};
          reservations.forEach(r=>{
            if (r.checkOut>=hoy0 && r.checkOut<=in7) {
              const k = `${iso(r.checkOut)}_${r.unitId}`;
              evMap[k] = {...(evMap[k]||{}), date:r.checkOut, unitId:r.unitId, salida:true, guestOut:r.guest};
            }
            if (r.checkIn >=hoy0 && r.checkIn <=in7) {
              const k = `${iso(r.checkIn)}_${r.unitId}`;
              evMap[k] = {...(evMap[k]||{}), date:r.checkIn, unitId:r.unitId, entrada:true, guestIn:r.guest};
            }
          });
          const eventos = Object.values(evMap).map(e=>({
            ...e, tipo: e.salida&&e.entrada ? 'cambio' : (e.salida?'salida':'entrada')
          })).sort((a,b)=>a.date-b.date || a.unitId-b.unitId);
          if (eventos.length===0) return null;

          const titleFor = ev => `Verificación ${ev.tipo} · ${uname(ev.unitId)}`;
          const yaExiste = ev => tasks.some(t=>t.title===titleFor(ev) && String(t.dueDate||'').slice(0,10)===iso(ev.date));
          // Las de hoy se hacen desde la tarjeta «Revisión entre huéspedes»
          const pendientes = eventos.filter(ev=>!yaExiste(ev) && iso(ev.date)!==iso(now));
          if (pendientes.length===0) return null; // todas creadas → la sección desaparece

          const CHECK_ENTRADA = 'Verificar que el equipo de limpieza dejó la unidad lista para el huésped:\n☐ Limpieza general (pisos, superficies, cocina)\n☐ Baños impecables\n☐ Sábanas y toallas completas y limpias\n☐ A/C funcionando\n☐ Agua caliente\n☐ Electrodomésticos operativos\n☐ Inventario completo (controles, secador, utensilios)\n☐ Sin daños visibles ni olores\n\nSi algo falla: foto + reportar a la compañía de rentas.';
          const CHECK_SALIDA  = 'Inspeccionar la unidad tras la salida del huésped:\n☐ Daños o faltantes causados por el huésped\n☐ Objetos olvidados\n☐ Estado de electrodomésticos y A/C\n☐ Novedades para reportar a la compañía de rentas\n\nRegistrar con fotos si hay algo anormal.';
          const CHECK_CAMBIO  = 'Cambio de huésped (salida + entrada el mismo día). Verificar tras la limpieza:\n\nSALIDA:\n☐ Daños o faltantes causados por el huésped\n☐ Objetos olvidados\n\nENTRADA:\n☐ Limpieza general y baños impecables\n☐ Sábanas y toallas completas\n☐ A/C y agua caliente funcionando\n☐ Electrodomésticos e inventario completos\n☐ Sin daños visibles ni olores\n\nSi algo falla: foto + reportar a la compañía de rentas.';

          // Una verificación pendiente de hace días ya no sirve: el huésped se
          // fue y la unidad se limpió varias veces. Al crear la nueva se retira
          // la anterior de la misma unidad, así no se acumulan.
          const esVerificacion = t => /^Verificación (entrada|salida|cambio) · /.test(t.title||'');
          const tipoDe = t => (String(t.title||'').match(/^Verificación (\w+)/)||[])[1] || '';
          const limpiarPrevias = async (unitId, tipo) => {
            // Cualquier verificación previa del mismo tipo en esa unidad, tenga
            // la fecha que tenga: la nueva la reemplaza.
            const viejas = tasks.filter(t =>
              t.unitId === Number(unitId) &&
              t.status !== 'completado' &&
              esVerificacion(t) &&
              tipoDe(t) === tipo
            );
            for (const t of viejas) {
              await authFetch(`/tasks/${t.id}`, { method:'DELETE' });
            }
            return viejas.length;
          };

          const crear = async (ev) => {
            const desc = ev.tipo==='cambio'?CHECK_CAMBIO:(ev.tipo==='entrada'?CHECK_ENTRADA:CHECK_SALIDA);
            const guests = [ev.guestOut&&`Sale: ${ev.guestOut}`, ev.guestIn&&`Entra: ${ev.guestIn}`].filter(Boolean).join(' · ');
            const payload = {
              unitId: Number(ev.unitId), level:'N1', category:'mantenimiento',
              title: titleFor(ev),
              description: desc + (guests?`\n\n${guests}`:''),
              priority: iso(ev.date)===iso(now) ? 'urgente' : 'normal',
              type:'preventivo', status:'pendiente', assignee:'Ricardo',
              dueDate: iso(ev.date),
            };
            await limpiarPrevias(ev.unitId, ev.tipo);
            const r = await authFetch('/tasks',{method:'POST',body:JSON.stringify(payload)});
            return r.ok;
          };
          const crearVarias = async (list, busyKey) => {
            setVerifBusy(busyKey);
            for (const ev of list) await crear(ev);
            await reloadTasks();
            setVerifBusy('');
          };

          // Agrupar por día (solo las pendientes: al crearse desaparecen de acá)
          const dias = {};
          pendientes.forEach(ev=>{ const k=iso(ev.date); if(!dias[k])dias[k]=[]; dias[k].push(ev); });
          const diaKeys = Object.keys(dias).sort();
          const hoyIso = iso(now);
          const mananaIso = iso(new Date(now.getFullYear(),now.getMonth(),now.getDate()+1));
          const fmtDia = k => { const d=new Date(k+'T12:00:00'); const lbl=d.toLocaleDateString('es',{weekday:'long',day:'numeric',month:'short'}); return k===hoyIso?`HOY · ${lbl}`:k===mananaIso?`MAÑANA · ${lbl}`:lbl; };
          const tipoUi = {salida:{ico:'←',lbl:'Salida',col:'var(--urgent)'},entrada:{ico:'→',lbl:'Entrada',col:'var(--done)'},cambio:{ico:'↔',lbl:'Cambio',col:'var(--gold)'}};

          return (
            <div>
              <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
                <div className="dash-section-title" style={{marginBottom:0}}>🔎 Verificaciones próximas</div>
                {pendientes.length>1&&(
                  <button onClick={()=>crearVarias(pendientes,'all')} disabled={!!verifBusy}
                    style={{background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:8,padding:'5px 10px',fontSize:10,fontWeight:800,cursor:'pointer'}}>
                    {verifBusy==='all'?'Creando...':`Crear todas (${pendientes.length})`}
                  </button>
                )}
              </div>
              <div style={{display:'flex',flexDirection:'column',gap:6}}>
                {diaKeys.map(dk=>{
                  const evs = dias[dk];
                  const abierto = verifOpenDay[dk] ?? (dk===hoyIso||dk===mananaIso);
                  return (
                    <div key={dk} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,overflow:'hidden'}}>
                      <div style={{display:'flex',alignItems:'center',gap:8,padding:'9px 12px',background:dk===hoyIso?'rgba(201,150,58,.08)':'transparent'}}>
                        <button onClick={()=>setVerifOpenDay(p=>({...p,[dk]:!abierto}))}
                          style={{flex:1,display:'flex',alignItems:'center',gap:8,background:'none',border:'none',cursor:'pointer',textAlign:'left',padding:0}}>
                          <span style={{fontSize:10,color:'var(--muted)',transition:'transform .15s',transform:abierto?'rotate(90deg)':'none'}}>▶</span>
                          <span style={{fontSize:11,fontWeight:800,color:dk===hoyIso?'var(--gold)':'var(--text)',textTransform:'capitalize'}}>{fmtDia(dk)}</span>
                          <span style={{fontSize:9,color:'var(--muted)'}}>{evs.length} unidad{evs.length!==1?'es':''}</span>
                        </button>
                        <button onClick={()=>crearVarias(evs,dk)} disabled={!!verifBusy}
                          style={{background:'var(--bg)',color:'var(--gold)',border:'1px solid var(--gold)',borderRadius:7,padding:'3px 9px',fontSize:9,fontWeight:800,cursor:'pointer',flexShrink:0}}>
                          {verifBusy===dk?'...':`Crear ${evs.length}`}
                        </button>
                      </div>
                      {abierto&&(
                        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(190px,1fr))',gap:6,padding:'0 10px 10px'}}>
                          {evs.map((ev,i)=>{
                            const ui = tipoUi[ev.tipo];
                            const g = ev.guestIn||ev.guestOut||'';
                            const busy = verifBusy===titleFor(ev)+iso(ev.date);
                            return (
                              <div key={i} onClick={()=>!verifBusy&&crearVarias([ev],titleFor(ev)+iso(ev.date))}
                                style={{display:'flex',alignItems:'center',gap:7,background:'var(--bg)',border:'1px solid var(--border)',borderRadius:9,padding:'7px 9px',cursor:'pointer'}}>
                                <span style={{fontSize:9,fontWeight:800,color:'var(--gold)',background:'rgba(201,150,58,.1)',padding:'2px 7px',borderRadius:5,flexShrink:0}}>{uname(ev.unitId)}</span>
                                <div style={{flex:1,minWidth:0}}>
                                  <span style={{fontSize:10,fontWeight:800,color:ui.col}}>{ui.ico} {ui.lbl}</span>
                                  {g&&<div style={{fontSize:8,color:'var(--muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{g}</div>}
                                </div>
                                <span style={{fontSize:13,fontWeight:800,color:'var(--gold)',flexShrink:0}}>{busy?'·':'+'}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div style={{fontSize:9,color:'var(--muted)',marginTop:6,fontStyle:'italic'}}>Tocá una unidad para crear su verificación (asignada a Ricardo) · ↔ Cambio = salida y entrada el mismo día, una sola visita.</div>
            </div>
          );
        })()}

        {/* VENCIDAS */}
        {vencidas.length>0&&(
          <div>
            <div className="dash-section-title">⚠ Tareas vencidas</div>
            <div style={{display:'flex',flexDirection:'column',gap:6}}>
              {vencidas.slice(0,3).map(t=>(
                <div key={t.id} className="dash-overdue" onClick={()=>onNavigate('tasks')}>
                  <div style={{fontSize:18}}>⚠️</div>
                  <div style={{flex:1}}>
                    <div style={{fontSize:13,fontWeight:700,color:'var(--gold)'}}>{t.title}</div>
                    <div style={{fontSize:10,color:'var(--muted)'}}>{uname(t.unitId)} · Venció {t.dueDate}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* URGENTES */}
        {urgentes.length>0&&(
          <div>
            <div className="dash-section-title">🔴 Urgentes</div>
            <div style={{display:'flex',flexDirection:'column',gap:6}}>
              {urgentes.slice(0,3).map(t=>(
                <div key={t.id} className="dash-urgent-card" onClick={()=>onNavigate('tasks')}>
                  <div className="dash-urgent-title">{t.title}</div>
                  <div className="dash-urgent-meta">
                    <span>{uname(t.unitId)}</span>
                    <span>·</span>
                    <span>{t.level}</span>
                    {t.assignee&&<><span>·</span><span>👤 {t.assignee}</span></>}
                  </div>
                </div>
              ))}
              {urgentes.length>3&&<div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'4px 0'}}
                onClick={()=>onNavigate('tasks')}>+{urgentes.length-3} más →</div>}
            </div>
          </div>
        )}

        {/* UNIDADES CON MÁS TAREAS */}
        {unitCounts.length>0&&(
          <div>
            <div className="dash-section-title">📊 Tareas por unidad</div>
            <div className="dash-bar-wrap">
              {unitCounts.map(({uid,count})=>(
                <div key={uid} className="dash-bar-row" onClick={()=>onNavigate('units')}>
                  <div className="dash-bar-label">{SPECIAL[uid]?SPECIAL[uid].split(' ')[0]:uid}</div>
                  <div className="dash-bar-track">
                    <div className="dash-bar-fill" style={{width:`${Math.round(count/maxCount*100)}%`,background: tasks.filter(t=>t.unitId===uid&&t.priority==='urgente'&&t.status!=='completado').length>0?'var(--urgent)':'var(--gold)'}}/>
                  </div>
                  <div className="dash-bar-val">{count}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ACTIVIDAD RECIENTE */}
        {recentActivity.length>0&&(
          <div>
            <div className="dash-section-title">🕐 Actividad reciente</div>
            <div className="dash-activity">
              {recentActivity.map((h,i)=>(
                <div key={i} className="dash-act-item">
                  <div className="dash-act-dot" style={{background:'var(--gold)'}}/>
                  <div style={{flex:1}}>
                    <div className="dash-act-text">{h.taskTitle}</div>
                    <div className="dash-act-meta">{h.action} · <span style={{color:'var(--gold)',fontWeight:600}}>{h.user}</span> · {h.date}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        </div>
        <div className="dash-col">

        {/* OCCUPANCY SECTION - only if reservations loaded */}
        {reservations.length>0&&(
          <div>
            <div className="dash-section-title">🏠 Ocupación</div>

            {/* Occupancy KPIs */}
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:10}}>
              <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'12px 14px'}}>
                <div style={{fontSize:28,fontWeight:800,fontFamily:'var(--serif)',color:occupiedNow.length>0?'var(--urgent)':'var(--done)',lineHeight:1}}>
                  {occupiedNow.length}<span style={{fontSize:14,color:'var(--muted)'}}>/{rentableUnits.length}</span>
                </div>
                <div style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5,marginTop:3,fontWeight:700}}>Ocupadas ahora</div>
              </div>
              <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'12px 14px'}}>
                <div style={{fontSize:28,fontWeight:800,fontFamily:'var(--serif)',color:'var(--gold)',lineHeight:1}}>
                  {monthOccRate!==null?monthOccRate+'%':'—'}
                </div>
                <div style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5,marginTop:3,fontWeight:700}}>Ocupación del mes</div>
                {monthOccRate!==null&&<div style={{height:3,borderRadius:2,background:'var(--border)',overflow:'hidden',marginTop:6}}>
                  <div style={{height:'100%',borderRadius:2,background:'var(--gold)',width:monthOccRate+'%'}}/>
                </div>}
              </div>
            </div>

            {/* Today's checkins/checkouts */}
            {(checkinsToday.length>0||checkoutsToday.length>0)&&(
              <div onClick={()=>onNavigate('units')} style={{display:'flex',gap:8,marginBottom:10,cursor:'pointer'}}>
                {checkinsToday.length>0&&<div style={{flex:1,background:'rgba(45,110,78,.08)',border:'1px solid rgba(45,110,78,.2)',borderRadius:10,padding:'8px 10px'}}>
                  <div style={{fontSize:10,fontWeight:800,color:'var(--done)',marginBottom:4}}>✈ Check-in hoy ({checkinsToday.length})</div>
                  {checkinsToday.map((r,i)=><div key={i} style={{fontSize:10,color:'var(--text)'}}>{uname(r.unitId)} · {r.guest}</div>)}
                </div>}
                {checkoutsToday.length>0&&<div style={{flex:1,background:'rgba(184,50,50,.06)',border:'1px solid rgba(184,50,50,.15)',borderRadius:10,padding:'8px 10px'}}>
                  <div style={{fontSize:10,fontWeight:800,color:'var(--urgent)',marginBottom:4}}>🚪 Check-out hoy ({checkoutsToday.length})</div>
                  {checkoutsToday.map((r,i)=><div key={i} style={{fontSize:10,color:'var(--text)'}}>{uname(r.unitId)} · {r.guest}</div>)}
                </div>}
              </div>
            )}

            {/* Occupied units list */}
            {occupiedNow.length>0&&(
              <div style={{display:'flex',gap:5,flexWrap:'wrap',marginBottom:8}}>
                {occupiedNow.map(uid=>(
                  <div key={uid} onClick={()=>onNavigate('units')} style={{background:'rgba(184,50,50,.08)',border:'1px solid rgba(184,50,50,.2)',borderRadius:8,padding:'4px 10px',fontSize:11,fontWeight:700,color:'var(--urgent)',cursor:'pointer'}}>
                    {uname(uid)}
                  </div>
                ))}
              </div>
            )}

            {/* Upcoming checkins next 7 days */}
            {upcomingCheckins.length>0&&(
              <div>
                <div style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:1,fontWeight:800,marginBottom:6}}>Próximos 7 días</div>
                {upcomingCheckins.slice(0,4).map((r,i)=>{
                  const days=Math.ceil((r.checkIn-now)/(1000*60*60*24));
                  const hasUrgent=tasks.some(t=>t.unitId===r.unitId&&t.status!=='completado'&&t.priority==='urgente');
                  return (
                    <div key={i} onClick={()=>onNavigate('units')} style={{display:'flex',alignItems:'center',gap:10,padding:'8px 10px',background:'var(--surface)',border:`1px solid ${hasUrgent?'rgba(184,50,50,.3)':'var(--border)'}`,borderRadius:10,marginBottom:6,cursor:'pointer'}}>
                      <div style={{width:36,height:36,borderRadius:8,background:hasUrgent?'rgba(184,50,50,.1)':'rgba(201,150,58,.1)',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}>
                        <span style={{fontSize:14}}>{hasUrgent?'⚠️':'🔑'}</span>
                      </div>
                      <div style={{flex:1}}>
                        <div style={{fontSize:12,fontWeight:700,color:'var(--text)'}}>{uname(r.unitId)} · {r.guest}</div>
                        <div style={{fontSize:10,color:'var(--muted)',marginTop:1}}>{r.checkIn.toLocaleDateString('es-VE',{day:'numeric',month:'short'})}</div>
                      </div>
                      <div style={{fontSize:11,fontWeight:800,color:days<=2?'var(--urgent)':days<=4?'var(--gold)':'var(--muted)',background:days<=2?'rgba(184,50,50,.1)':days<=4?'rgba(201,150,58,.1)':'rgba(0,0,0,.04)',padding:'3px 8px',borderRadius:8}}>
                        {days===1?'Mañana':`${days}d`}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {reservations.length===0&&user?.username==='admin'&&(
          <div style={{background:'rgba(201,150,58,.06)',border:'1px dashed rgba(201,150,58,.3)',borderRadius:12,padding:'14px',textAlign:'center'}}>
            <div style={{fontSize:11,color:'var(--muted)',marginBottom:8}}>📅 Subí el CSV de Hostaway para ver ocupación</div>
            <button onClick={()=>onNavigate('units')} style={{background:'none',border:'1px solid var(--gold)',color:'var(--gold)',borderRadius:8,padding:'6px 14px',fontSize:11,fontWeight:700,cursor:'pointer'}}>
              Ir a Unidades → Reservas
            </button>
          </div>
        )}

        </div>
        </div>

        {tasks.length===0&&(
          <div className="empty" style={{marginTop:40}}>
            <div className="empty-icon"><Ic d={D.check} sz={22} col="var(--done)"/></div>
            <div className="empty-t">Sin datos aún</div>
            <div className="empty-s">No hay tareas registradas todavía.</div>
            {user?.username==='admin'&&<button onClick={loadDemoData} style={{marginTop:16,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:10,padding:'10px 20px',fontSize:12,fontWeight:800,cursor:'pointer',letterSpacing:.5}}>
              Ver datos de ejemplo
            </button>}
          </div>
        )}
      </div>
    </div>
  );
}

export default DashboardScreen;

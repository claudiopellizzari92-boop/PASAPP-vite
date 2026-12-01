// src/pantallas/DashboardScreen.jsx — Porta al Sole
// 2026-12-01: Inicio más simple: bloque «Hoy» con una fila por casa (sin repetir la misma tarea en
//   varias secciones), Resumen del día corto, PIN corto para Claudio, «Próximos días» en una línea
//   por día, y Actividad / Tareas por casa plegadas. Se quitó «Verificaciones próximas».
// 2026-12-01: tarjeta «Avisos en este celular» para activar las notificaciones
// 2026-12-01: tarjeta «Revisión entre huéspedes · hoy» (lista con ✓/✗; las fallas crean tareas)
// 2026-12-01: tarjeta «PIN del mes» (cambio mensual del PIN de cada casa)
// 2026-12-01: nuevo encabezado + tarjetas «Resumen del día» y «Por aprobar» dentro del Inicio
// 2026-11-30: separado de App.jsx
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, SPECIAL, UNIT_IDS, uname, useAuth, vendidaHoy } from '../nucleo.jsx';
import { TarjetaPines } from '../CambioPin.jsx';
import { TarjetaHoy } from '../InicioHoy.jsx';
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

  const esAdmin = user?.username === 'admin';

  // Próximos días (mañana en adelante, hasta 7 días): una línea por día con quién entra y sale
  const lista = us => us.length > 3 ? `${us.length} casas` : us.map(u => uname(u)).join(', ').replace(/, ([^,]*)$/, ' y $1');
  const proximos = (() => {
    const out = [];
    for (let i = 1; i <= 7; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const k = d.toDateString();
      const entran = [...new Set(reservations.filter(r => r.checkIn.toDateString() === k).map(r => r.unitId))].sort((a, b) => a - b);
      const salen  = [...new Set(reservations.filter(r => r.checkOut.toDateString() === k).map(r => r.unitId))].sort((a, b) => a - b);
      if (!entran.length && !salen.length) continue;
      const etq = i === 1 ? 'Mañana' : (f => f.charAt(0).toUpperCase() + f.slice(1))(d.toLocaleDateString('es', { weekday: 'short', day: 'numeric' }).replace('.', ''));
      const partes = [entran.length && `Entran ${lista(entran)}`, salen.length && `Salen ${lista(salen)}`].filter(Boolean);
      out.push({ etq, txt: partes.join(' · ') });
    }
    return out.slice(0, 5);
  })();

  const [plegado, setPlegado] = useState({ actividad: true, porCasa: true });
  const alternar = k => setPlegado(p => ({ ...p, [k]: !p[k] }));
  const tarjeta = { background:'var(--surface)', border:'1px solid var(--border)', borderRadius:16, padding:'13px 16px', marginBottom:12, flexShrink:0 };
  const tituloT = { fontSize:10.5, fontWeight:800, letterSpacing:1.2, textTransform:'uppercase', color:'var(--gold)' };

  // Resumen del día corto (sale en la columna derecha en la computadora y debajo de «Hoy» en el teléfono)
  const resumen = resumenHoy?.texto ? (
    <div style={{...tarjeta, display:'flex', flexDirection:'column', gap:6}}>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8}}>
        <div style={tituloT}>☀️ Resumen del día{resumenHoy.esDeHoy?'':' (de ayer)'}</div>
        <button onClick={abrirResumen} style={{background:'none',border:'none',color:'var(--gold)',fontSize:12.5,fontWeight:700,cursor:'pointer',padding:'4px 0',fontFamily:'var(--sans)'}}>Ver completo ›</button>
      </div>
      {lineasResumen.map((l,i)=>(
        <div key={i} style={{fontSize:13.5,lineHeight:1.4,color:'var(--text)',display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical',overflow:'hidden'}}>{l}</div>
      ))}
    </div>
  ) : null;

  // Pie de la tarjeta «Hoy»: medición de agua pendiente
  const pieHoy = aguaPendiente ? (
    <button onClick={()=>onNavigate('records')} style={{display:'flex',alignItems:'center',gap:8,width:'100%',textAlign:'left',background:'rgba(36,113,163,.08)',border:'none',borderRadius:10,padding:'9px 11px',marginTop:8,cursor:'pointer',fontFamily:'var(--sans)'}}>
      <span>💧</span>
      <span style={{flex:1,fontSize:13,color:'var(--text)'}}>Falta medir el agua en {aguaMissing.length} casa{aguaMissing.length!==1?'s':''}: {aguaMissing.slice(0,4).map(uname).join(', ')}{aguaMissing.length>4?'…':''}</span>
      <span style={{color:'var(--muted)'}}>›</span>
    </button>
  ) : null;

  const Plegable = ({ k, titulo, resumen: res, children }) => (
    <div style={{...tarjeta, padding:0, overflow:'hidden'}}>
      <button onClick={()=>alternar(k)} aria-expanded={!plegado[k]} style={{display:'flex',alignItems:'center',justifyContent:'space-between',width:'100%',background:'none',border:'none',padding:'13px 16px',cursor:'pointer',fontFamily:'var(--sans)'}}>
        <span style={{fontSize:14,fontWeight:700,color:'var(--text)'}}>{titulo}</span>
        <span style={{fontSize:12.5,color:'var(--muted)'}}>{res} {plegado[k]?'›':'⌄'}</span>
      </button>
      {!plegado[k] && <div style={{padding:'0 16px 12px'}}>{children}</div>}
    </div>
  );

  const hoyIso = new Date().toISOString().slice(0,10);
  const actividadHoy = recentActivity.filter(h=>String(h.date).slice(0,10)===hoyIso).length;

  return (
    <div className="dash">
      <style>{`.dash .dash-body,.dash .dash-col{gap:0 !important}.solo-movil{display:block}.solo-pc{display:none}@media(min-width:900px){.solo-movil{display:none}.solo-pc{display:block}}`}</style>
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

        {/* ── HOY: una fila por casa ── */}
        <TarjetaHoy onNavigate={onNavigate} pie={pieHoy}/>

        {/* ── RESUMEN DEL DÍA (teléfono) ── */}
        {resumen && <div className="solo-movil">{resumen}</div>}

        {/* ── PIN DEL MES (corto para Claudio) ── */}
        <TarjetaPines compacto={esAdmin}/>

        {/* ── ACTIVIDAD RECIENTE (plegada) ── */}
        {recentActivity.length>0 && (
          <Plegable k="actividad" titulo="Actividad reciente" resumen={actividadHoy?`${actividadHoy} hoy`:'Ver'}>
            {recentActivity.map((h,i)=>(
              <div key={i} style={{display:'flex',gap:9,padding:'8px 0',borderTop:i?'1px solid var(--border)':'none'}}>
                <div style={{width:7,height:7,borderRadius:4,background:'var(--gold)',marginTop:6,flexShrink:0}}/>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:13.5,fontWeight:600,color:'var(--text)'}}>{uname(h.unitId)} · {h.taskTitle}</div>
                  <div style={{fontSize:12,color:'var(--muted)'}}>{h.action} · {h.user} · {h.date}</div>
                </div>
              </div>
            ))}
          </Plegable>
        )}

        </div>
        <div className="dash-col">

        {/* ── RESUMEN DEL DÍA (computadora) ── */}
        {resumen && <div className="solo-pc">{resumen}</div>}

        {/* ── OCUPACIÓN DEL MES ── */}
        {reservations.length>0 && monthOccRate!==null && (
          <div style={tarjeta} onClick={()=>onNavigate('reservations')}>
            <div style={tituloT}>Ocupación del mes</div>
            <div style={{fontFamily:'var(--serif)',fontSize:34,fontWeight:700,color:'var(--gold)',lineHeight:1.1,marginTop:4}}>{monthOccRate}%</div>
            <div style={{height:7,borderRadius:4,background:'var(--border)',overflow:'hidden',marginTop:6}}>
              <div style={{height:'100%',borderRadius:4,background:'var(--gold)',width:Math.min(100,monthOccRate)+'%'}}/>
            </div>
          </div>
        )}

        {/* ── PRÓXIMOS DÍAS ── */}
        {proximos.length>0 && (
          <div style={tarjeta}>
            <div style={{...tituloT,marginBottom:4}}>Próximos días</div>
            {proximos.map((p,i)=>(
              <div key={i} onClick={()=>onNavigate('reservations')} style={{display:'flex',justifyContent:'space-between',gap:12,padding:'8px 0',borderTop:i?'1px solid var(--border)':'none',fontSize:13.5,cursor:'pointer'}}>
                <b style={{color:'var(--text)',flexShrink:0}}>{p.etq}</b>
                <span style={{color:'var(--muted)',textAlign:'right'}}>{p.txt}</span>
              </div>
            ))}
          </div>
        )}

        {/* ── TAREAS POR CASA (plegada) ── */}
        {unitCounts.length>0 && (
          <Plegable k="porCasa" titulo="Tareas abiertas por casa" resumen="Ver">
            {unitCounts.map(({uid,count})=>{
              const conUrg = tasks.some(t=>t.unitId===uid&&t.priority==='urgente'&&t.status!=='completado');
              return (
                <div key={uid} onClick={()=>onNavigate('units')} style={{display:'flex',alignItems:'center',gap:10,padding:'6px 0',cursor:'pointer'}}>
                  <div style={{width:96,fontSize:13,fontWeight:700,color:'var(--text)',flexShrink:0}}>{uname(uid)}</div>
                  <div style={{flex:1,height:7,borderRadius:4,background:'var(--border)',overflow:'hidden'}}>
                    <div style={{height:'100%',borderRadius:4,width:`${Math.round(count/maxCount*100)}%`,background:conUrg?'var(--urgent)':'var(--gold)'}}/>
                  </div>
                  <div style={{fontSize:12.5,color:'var(--muted)',width:70,textAlign:'right',flexShrink:0}}>{count} abierta{count>1?'s':''}</div>
                </div>
              );
            })}
          </Plegable>
        )}

        {reservations.length===0&&esAdmin&&(
          <div style={{background:'rgba(201,150,58,.06)',border:'1px dashed rgba(201,150,58,.3)',borderRadius:12,padding:'14px',textAlign:'center'}}>
            <div style={{fontSize:12,color:'var(--muted)',marginBottom:8}}>📅 Sube el CSV de Hostaway para ver la ocupación</div>
            <button onClick={()=>onNavigate('reservations')} style={{background:'none',border:'1px solid var(--gold)',color:'var(--gold)',borderRadius:8,padding:'6px 14px',fontSize:12,fontWeight:700,cursor:'pointer'}}>
              Ir a Reservas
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
            {esAdmin&&<button onClick={loadDemoData} style={{marginTop:16,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:10,padding:'10px 20px',fontSize:12,fontWeight:800,cursor:'pointer',letterSpacing:.5}}>
              Ver datos de ejemplo
            </button>}
          </div>
        )}
      </div>
    </div>
  );
}

export default DashboardScreen;

// src/App.jsx — Porta al Sole — 2026-11-30: el asistente recibe la pestaña activa (botones de Resumen y Por aprobar en Inicio)
// src/App.jsx — Porta al Sole — 2026-11-24: las facturas se descargan como PDF real (también en iPhone)
// 2026-11-20: casillas para elegir qué facturas descargar
// 2026-12-01: menú nuevo — 4 pestañas + «Más» en celular; menú lateral en computadora
// 2026-11-30: App.jsx dividido en archivos (nucleo.jsx + pantallas/); cada pantalla se carga al abrirla
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import './styles.css';
import AgentChat from './AgentChat.jsx';
import { AuthProvider, ErrorBoundary, LoginScreen, WakeMessage, useAuth } from './nucleo.jsx';

// Cada pantalla se descarga solo cuando se abre por primera vez
const TasksScreen = React.lazy(() => import('./pantallas/TasksScreen.jsx'));
const UnitsScreen = React.lazy(() => import('./pantallas/UnitsScreen.jsx'));
const RecordsScreen = React.lazy(() => import('./pantallas/RecordsScreen.jsx'));
const UsersScreen = React.lazy(() => import('./pantallas/UsersScreen.jsx'));
const DashboardScreen = React.lazy(() => import('./pantallas/DashboardScreen.jsx'));
const ReservationsScreen = React.lazy(() => import('./pantallas/ReservationsScreen.jsx'));
const InvoicesScreen = React.lazy(() => import('./pantallas/InvoicesScreen.jsx'));
const FindingsScreen = React.lazy(() => import('./pantallas/FindingsScreen.jsx'));

// Lo que se ve mientras se descarga una pantalla (solo la primera vez que se abre)
function CargandoPantalla() {
  return (
    <div style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',padding:40}}>
      <div style={{width:26,height:2,background:'rgba(201,150,58,.25)',borderRadius:1,overflow:'hidden'}}>
        <div style={{width:'100%',height:'100%',background:'#c9963a',animation:'ld 1.1s ease-in-out infinite'}}/>
      </div>
    </div>
  );
}

// Íconos del menú (mismo trazo en celular y computadora)
const ICONOS = {
  dashboard: <><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></>,
  tasks: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>,
  units: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></>,
  records: <path d="M18 20V10M12 20V4M6 20v-6"/>,
  reservations: <><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></>,
  invoices: <><path d="M4 2v20l2.5-1.5L9 22l2.5-1.5L14 22l2.5-1.5L19 22V2l-2.5 1.5L14 2l-2.5 1.5L9 2 6.5 3.5 4 2z"/><line x1="8" y1="8" x2="15" y2="8"/><line x1="8" y1="12" x2="15" y2="12"/></>,
  findings: <><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="12"/><line x1="11" y1="14.5" x2="11" y2="14.51"/></>,
  users: <><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></>,
  mas: <><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></>,
  novedades: <><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 01-2 2H7a2 2 0 01-2-2v-7M7.5 8a2.5 2.5 0 010-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 010 5"/></>,
};
const Icono = ({ id, sz = 20, sw = 1.8 }) => (
  <svg width={sz} height={sz} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONOS[id]}</svg>
);
const DESC = { records:'Agua y luz', reservations:'Ocupación y llegadas', invoices:'MBL y Condominio', findings:'Hallazgos', users:'Solo administrador' };
const COLOR_ICONO = { records:['#2b6a9e','rgba(43,106,158,.13)'], reservations:['#2e7a4f','rgba(46,122,79,.13)'], invoices:['#a8761f','rgba(201,150,58,.16)'], findings:['#b3402f','rgba(179,64,47,.12)'], users:['#5b4a92','rgba(91,74,146,.13)'], novedades:['#a8761f','rgba(201,150,58,.16)'] };

// Hoja «Más» (celular): el resto de secciones + ajustes
function MenuMas({ items, actual, onPick, onClose, dark, onToggleDark, onLogout }) {
  const tile = { display:'flex', flexDirection:'column', gap:10, padding:14, minHeight:92, borderRadius:16, border:'1px solid var(--border)', background:'var(--surface)', color:'var(--text)', textAlign:'left', cursor:'pointer', fontFamily:'var(--sans)' };
  const fila = { display:'flex', alignItems:'center', justifyContent:'space-between', width:'100%', minHeight:48, padding:'0 16px', background:'transparent', border:'none', color:'var(--text)', fontSize:14, fontWeight:600, cursor:'pointer', fontFamily:'var(--sans)' };
  return (
    <div onClick={e=>e.target===e.currentTarget&&onClose()} style={{position:'absolute',inset:0,zIndex:950,background:'rgba(0,0,0,.45)',display:'flex',flexDirection:'column',justifyContent:'flex-end'}}>
      <div role="dialog" aria-label="Más secciones" style={{background:'var(--bg)',borderRadius:'22px 22px 0 0',padding:'10px 16px calc(var(--nav-h) + 16px)',display:'flex',flexDirection:'column',gap:14,maxHeight:'88%',overflowY:'auto'}}>
        <div style={{width:40,height:5,borderRadius:3,background:'var(--border)',alignSelf:'center'}}/>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between'}}>
          <div style={{fontFamily:'var(--serif)',fontSize:24,fontWeight:700,color:'var(--text)'}}>Más</div>
          <button onClick={onClose} style={{...fila,width:'auto',padding:'0 6px',color:'var(--gold)'}}>Cerrar</button>
        </div>
        <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:10}}>
          {items.map(t=>{ const [c,bg]=COLOR_ICONO[t.id]||['var(--gold)','var(--gold-dim)']; return (
            <button key={t.id} onClick={()=>onPick(t.id)} style={{...tile, ...(actual===t.id?{borderColor:'var(--gold)'}:{})}}>
              <span style={{width:38,height:38,borderRadius:11,background:bg,color:c,display:'flex',alignItems:'center',justifyContent:'center'}}><Icono id={t.id} sw={2}/></span>
              <span style={{display:'flex',flexDirection:'column'}}><span style={{fontSize:15,fontWeight:700}}>{t.label}</span><span style={{fontSize:12,color:'var(--muted)'}}>{DESC[t.id]||''}</span></span>
            </button>
          );})}
          <button onClick={()=>{ onClose(); window.dispatchEvent(new Event('ps:novedades')); }} style={tile}>
            <span style={{width:38,height:38,borderRadius:11,background:COLOR_ICONO.novedades[1],color:COLOR_ICONO.novedades[0],display:'flex',alignItems:'center',justifyContent:'center'}}><Icono id="novedades" sw={2}/></span>
            <span style={{display:'flex',flexDirection:'column'}}><span style={{fontSize:15,fontWeight:700}}>Novedades</span><span style={{fontSize:12,color:'var(--muted)'}}>Lo nuevo en la app</span></span>
          </button>
        </div>
        <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:16,overflow:'hidden'}}>
          <button onClick={onToggleDark} role="switch" aria-checked={dark} style={{...fila,borderBottom:'1px solid var(--border)'}}>
            <span>Modo oscuro</span>
            <span style={{width:44,height:26,borderRadius:13,background:dark?'var(--gold)':'var(--border)',position:'relative',display:'block',transition:'background .15s'}}>
              <span style={{position:'absolute',top:3,left:dark?21:3,width:20,height:20,borderRadius:'50%',background:'#fff',display:'block',transition:'left .15s'}}/>
            </span>
          </button>
          <button onClick={onLogout} style={{...fila,color:'var(--urgent)'}}>Cerrar sesión</button>
        </div>
      </div>
    </div>
  );
}

/* APP */
function App() {
  const { user, loading, token, fetchTasks, logout } = useAuth();
  const [tab, setTab] = useState('dashboard');
  const [masOpen, setMasOpen] = useState(false);
  // Computadora (≥ 900 px de ancho): menú lateral en vez de la barra de abajo
  const [ancho, setAncho] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 900px)');
    const f = e => setAncho(e.matches);
    mq.addEventListener ? mq.addEventListener('change', f) : mq.addListener(f);
    return () => { mq.removeEventListener ? mq.removeEventListener('change', f) : mq.removeListener(f); };
  }, []);
  const [dark, setDark] = useState(() => localStorage.getItem('ps_theme')==='dark');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('ps_theme', dark ? 'dark' : 'light');
  }, [dark]);

  if (loading) return (
    <div style={{height:'100%',background:'#1a1208',display:'flex',alignItems:'center',justifyContent:'center',flexDirection:'column',gap:14}}>
      <img src="customcolor_text-logoname_transparent_background.png" style={{width:'52%',maxWidth:190,opacity:.85}} onError={e=>e.target.style.display='none'}/>
      <div style={{width:26,height:2,background:'rgba(201,150,58,.25)',borderRadius:1,overflow:'hidden'}}><div style={{width:'100%',height:'100%',background:'#c9963a',animation:'ld 1.1s ease-in-out infinite'}}/></div>
      <WakeMessage/>
    </div>
  );
  if (!user) return <LoginScreen/>;

  const isAdmin = user.username==='admin';
  const tabs = [
    {id:'dashboard',label:'Inicio'},
    {id:'tasks',   label:'Tareas'},
    {id:'units',   label:'Unidades'},
    {id:'records', label:'Registros'},
    {id:'reservations', label:'Reservas'},
    {id:'invoices', label:'Facturas'},
    {id:'findings', label:'Bocobay'},
    ...(isAdmin?[{id:'users',label:'Usuarios'}]:[]),
  ];

  const screens = {
    dashboard: <DashboardScreen onNavigate={setTab}/>,
    tasks:   <TasksScreen isDark={dark} onThemeToggle={()=>setDark(d=>!d)}/>,
    units:   <UnitsScreen/>,
    records: <RecordsScreen/>,
    reservations: <ReservationsScreen/>,
    invoices: <InvoicesScreen/>,
    findings: <FindingsScreen/>,
    users:   <UsersScreen/>,
  };

  const PRINCIPALES = ['dashboard','tasks','units'];
  const enMas = tabs.filter(t=>!PRINCIPALES.includes(t.id));
  const ir = id => { setTab(id); setMasOpen(false); };
  const contenido = (
    <div style={{flex:1,minWidth:0,overflow:'hidden',display:'flex',flexDirection:'column'}}>
      <React.Suspense fallback={<CargandoPantalla/>}>
        {screens[tab]||screens.tasks}
      </React.Suspense>
    </div>
  );

  // ── Computadora: menú lateral ──
  if (ancho) return (
    <div className="app con-lateral" style={{position:'relative',flexDirection:'row'}}>
      <style>{`
        .app.con-lateral{max-width:1040px}
        .con-lateral .fab{right:calc(50% - 506px)}
        @media (min-width:1400px){ .app.con-lateral{max-width:1100px} .con-lateral .fab{right:calc(50% - 536px)} }
        .lat-item{display:flex;align-items:center;gap:12px;height:42px;padding:0 12px;border-radius:10px;border:none;background:transparent;color:#e8dcc4;font-size:14px;font-weight:500;cursor:pointer;font-family:var(--sans);text-align:left;width:100%}
        .lat-item:hover{background:rgba(201,150,58,.12)}
        .lat-item.activo{background:var(--gold);color:#1a1208;font-weight:700}
      `}</style>
      <aside style={{width:220,flexShrink:0,background:'#1a1208',padding:'22px 12px 16px',display:'flex',flexDirection:'column',gap:4,boxSizing:'border-box'}}>
        <div style={{fontFamily:'var(--serif)',fontSize:24,fontWeight:700,color:'#f7f2eb',padding:'0 10px 16px'}}>Porta al Sole</div>
        <nav aria-label="Secciones" style={{display:'flex',flexDirection:'column',gap:2}}>
          {tabs.map(t=>(
            <button key={t.id} className={`lat-item ${tab===t.id?'activo':''}`} onClick={()=>ir(t.id)}>
              <Icono id={t.id} sz={19}/>{t.label}
            </button>
          ))}
          <button className="lat-item" onClick={()=>window.dispatchEvent(new Event('ps:novedades'))}><Icono id="novedades" sz={19}/>Novedades</button>
        </nav>
        <div style={{marginTop:'auto',display:'flex',flexDirection:'column',gap:2,paddingTop:12,borderTop:'1px solid #3a2f20'}}>
          <button className="lat-item" onClick={()=>setDark(d=>!d)}>{dark?'☀ Modo claro':'☾ Modo oscuro'}</button>
          <button className="lat-item" onClick={logout} style={{color:'#ff8a7a'}}>Cerrar sesión</button>
          <div style={{display:'flex',alignItems:'center',gap:10,padding:'10px 12px 0'}}>
            <span style={{width:32,height:32,borderRadius:'50%',background:'var(--gold)',color:'#1a1208',display:'flex',alignItems:'center',justifyContent:'center',fontWeight:700}}>{(user.displayName||user.username||'?').slice(0,1).toUpperCase()}</span>
            <span style={{display:'flex',flexDirection:'column',minWidth:0}}>
              <span style={{fontSize:13,fontWeight:700,color:'#f7f2eb',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{user.displayName||user.username}</span>
              <span style={{fontSize:11,color:'#cdbb9c'}}>{isAdmin?'Administrador':'Mantenimiento'}</span>
            </span>
          </div>
        </div>
      </aside>
      {contenido}
      <AgentChat token={token} tab={tab} onChanged={()=>fetchTasks(true)}/>
    </div>
  );

  // ── Celular: 4 pestañas + «Más» ──
  const masActivo = masOpen || !PRINCIPALES.includes(tab);
  return (
    <div className="app" style={{position:'relative'}}>
      {contenido}
      <AgentChat token={token} tab={tab} onChanged={()=>fetchTasks(true)}/>
      {masOpen && (
        <MenuMas items={enMas} actual={tab} onPick={ir} onClose={()=>setMasOpen(false)}
          dark={dark} onToggleDark={()=>setDark(d=>!d)} onLogout={logout}/>
      )}
      <nav className="nav" aria-label="Navegación principal" style={{position:'relative',zIndex:960}}>
        {PRINCIPALES.map(id=>{ const t=tabs.find(x=>x.id===id); const on=!masOpen&&tab===id; return (
          <button key={id} className={`nav-item ${on?'active':''}`} onClick={()=>ir(id)}>
            <Icono id={id}/><span style={{fontSize:11}}>{t.label}</span><div className="nav-dot"/>
          </button>
        );})}
        <button className={`nav-item ${masActivo?'active':''}`} onClick={()=>setMasOpen(o=>!o)} aria-expanded={masOpen}>
          <Icono id="mas" sw={2.2}/><span style={{fontSize:11}}>{masActivo&&!masOpen&&!PRINCIPALES.includes(tab) ? (tabs.find(x=>x.id===tab)?.label||'Más') : 'Más'}</span><div className="nav-dot"/>
        </button>
      </nav>
    </div>
  );
}

function AppWithBoundary() {
  return (
    <ErrorBoundary>
      <App/>
    </ErrorBoundary>
  );
}

export { AuthProvider };

export default AppWithBoundary;

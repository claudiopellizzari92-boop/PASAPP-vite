// src/App.jsx — Porta al Sole — 2026-11-30: el asistente recibe la pestaña activa (botones de Resumen y Por aprobar en Inicio)
// src/App.jsx — Porta al Sole — 2026-11-24: las facturas se descargan como PDF real (también en iPhone)
// 2026-11-20: casillas para elegir qué facturas descargar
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

/* APP */
function App() {
  const { user, loading, token, fetchTasks } = useAuth();
  const [tab, setTab] = useState('dashboard');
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

  return (
    <div className="app" style={{position:'relative'}}>
      {/* Con 8 pestañas la barra ya no entra en pantallas angostas: se vuelve
          deslizable en vez de apretar los rótulos hasta cortarlos.
          flex:1 0 auto hace que se repartan el ancho cuando sobra espacio y
          conserven su tamaño mínimo cuando falta. */}
      <style>{`
        .nav{
          overflow-x:auto;
          overflow-y:hidden;
          flex-wrap:nowrap;
          justify-content:flex-start;
          scrollbar-width:none;
          -ms-overflow-style:none;
          -webkit-overflow-scrolling:touch;
          scroll-behavior:smooth;
        }
        .nav::-webkit-scrollbar{display:none}
        .nav .nav-item{
          flex:1 0 auto;
          min-width:64px;
        }
      `}</style>
      <div style={{flex:1,overflow:'hidden',display:'flex',flexDirection:'column'}}>
        <React.Suspense fallback={<CargandoPantalla/>}>
          {screens[tab]||screens.tasks}
        </React.Suspense>
      </div>
      <AgentChat token={token} tab={tab} onChanged={()=>fetchTasks(true)}/>
      <nav className="nav">
        {tabs.map(t=>(
          <button key={t.id} className={`nav-item ${tab===t.id?'active':''}`}
            ref={el=>{ if(el && tab===t.id) el.scrollIntoView({block:'nearest',inline:'nearest'}); }}
            onClick={()=>setTab(t.id)}>
            {t.id==='dashboard'&&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>}
            {t.id==='tasks'   &&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>}
            {t.id==='units'   &&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>}
            {t.id==='records' &&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 20V10M12 20V4M6 20v-6"/></svg>}
            {t.id==='reservations'&&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>}
            {t.id==='invoices'&&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 2v20l2.5-1.5L9 22l2.5-1.5L14 22l2.5-1.5L19 22V2l-2.5 1.5L14 2l-2.5 1.5L9 2 6.5 3.5 4 2z"/><line x1="8" y1="8" x2="15" y2="8"/><line x1="8" y1="12" x2="15" y2="12"/></svg>}
            {t.id==='findings'&&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="12"/><line x1="11" y1="14.5" x2="11" y2="14.51"/></svg>}
            {t.id==='users'   &&<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75"/></svg>}
            <span>{t.label}</span>
            <div className="nav-dot"/>
          </button>
        ))}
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

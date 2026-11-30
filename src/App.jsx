// src/App.jsx — Porta al Sole — 2026-11-30: el asistente recibe la pestaña activa (botones de Resumen y Por aprobar en Inicio)
// src/App.jsx — Porta al Sole — 2026-11-24: las facturas se descargan como PDF real (también en iPhone)
// 2026-11-20: casillas para elegir qué facturas descargar
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import './styles.css';
import AgentChat from './AgentChat.jsx';

const API = 'https://porta-al-sole-api.onrender.com/api';

/* AUTH */
const AuthCtx = createContext(null);
const useAuth = () => useContext(AuthCtx);

function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [token,   setToken]   = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = localStorage.getItem('ps_token');
    if (t) {
      fetch(`${API}/auth/me`, { headers:{ Authorization:`Bearer ${t}` } })
        .then(r => r.ok ? r.json() : null)
        .then(u => { if(u){ setToken(t); setUser(u); } else { localStorage.removeItem('ps_token'); } })
        .catch(() => { localStorage.removeItem('ps_token'); })
        .finally(() => setLoading(false));
    } else { setLoading(false); }
  }, []);

  const _setSession = (t, u) => { localStorage.setItem('ps_token', t); setToken(t); setUser(u); };

  const login = async (username, password) => {
    const r = await fetch(`${API}/auth/login`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ username, password })
    });
    if (!r.ok) throw new Error('Usuario o contraseña incorrectos');
    const { token: t, user: u } = await r.json();
    _setSession(t, u);
  };

  const logout = () => { localStorage.removeItem('ps_token'); setToken(null); setUser(null); };

  const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=/g,'');
  const fromb64url = s => Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));

  const registerBiometric = async () => {
    const r1 = await fetch(`${API}/auth/webauthn/register/start`, {
      method:'POST', headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` }
    });
    if (!r1.ok) throw new Error('No se pudo iniciar el registro');
    const opts = await r1.json();
    opts.challenge = fromb64url(opts.challenge);
    opts.user.id   = fromb64url(typeof opts.user.id === 'string' ? opts.user.id : b64url(opts.user.id));
    if (opts.excludeCredentials) opts.excludeCredentials = opts.excludeCredentials.map(c => ({ ...c, id: fromb64url(c.id) }));
    const cred = await navigator.credentials.create({ publicKey: opts });
    const r2 = await fetch(`${API}/auth/webauthn/register/finish`, {
      method:'POST',
      headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
      body: JSON.stringify({
        id: cred.id, rawId: b64url(cred.rawId), type: cred.type,
        response: { clientDataJSON: b64url(cred.response.clientDataJSON), attestationObject: b64url(cred.response.attestationObject) },
      })
    });
    if (!r2.ok) throw new Error('No se pudo registrar la huella');
    localStorage.setItem('ps_biometric_user', user.username);
  };

  const loginBiometric = async () => {
    const savedUser = localStorage.getItem('ps_biometric_user') || '';
    const r1 = await fetch(`${API}/auth/webauthn/login/start`, {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body: JSON.stringify({ username: savedUser })
    });
    if (!r1.ok) throw new Error('No se pudo iniciar autenticación');
    const opts = await r1.json();
    const challengeKey = opts._challengeKey;
    const assertion = await navigator.credentials.get({ publicKey: {
      challenge: fromb64url(opts.challenge), rpId: opts.rpId,
      userVerification: 'required', timeout: opts.timeout || 60000,
      allowCredentials: (opts.allowCredentials||[]).map(c => ({ ...c, id: fromb64url(c.id) })),
    }});
    const r2 = await fetch(`${API}/auth/webauthn/login/finish`, {
      method:'POST', headers:{ 'Content-Type':'application/json' },
      body: JSON.stringify({ challengeKey, response: {
        id: assertion.id, rawId: b64url(assertion.rawId), type: assertion.type,
        response: {
          clientDataJSON:    b64url(assertion.response.clientDataJSON),
          authenticatorData: b64url(assertion.response.authenticatorData),
          signature:         b64url(assertion.response.signature),
          userHandle:        assertion.response.userHandle ? b64url(assertion.response.userHandle) : null,
        },
      }})
    });
    if (!r2.ok) throw new Error('Autenticación biométrica fallida');
    const { token: t, user: u } = await r2.json();
    _setSession(t, u);
  };

  const hasBiometric = () => !!localStorage.getItem('ps_biometric_user') && !!window.PublicKeyCredential;

  // ── Global data cache ─────────────────────────────────────────────────────
  const [tasks,        setTasks]        = useState(null); // null = not loaded yet
  const [measurements, setMeasurements] = useState(null);
  const [reservations, setReservations] = useState([]);
  const [cancellations, setCancellations] = useState([]);
  const [tasksFetching, setTasksFetching] = useState(false);
  const [measFetching,  setMeasFetching]  = useState(false);

  const fetchTasks = useCallback(async (force=false) => {
    if (!token) return;
    if (tasksFetching) return;
    if (tasks !== null && !force) return; // already cached
    setTasksFetching(true);
    try {
      const r = await fetch(`${API}/tasks`, { headers:{ Authorization:`Bearer ${token}` } });
      if (r.ok) setTasks(await r.json());
    } finally { setTasksFetching(false); }
  }, [token, tasks, tasksFetching]);

  const fetchReservations = useCallback(async () => {
    if (!token) return;
    try {
      const r = await fetch(`${API}/reservations`, { headers:{ Authorization:`Bearer ${token}` } });
      if (r.ok) {
        const data = await r.json();
        // Convert date strings back to Date objects
        setReservations(data.map(r=>({
          unitId:   r.unit_id,
          guest:    r.guest,
          checkIn:  new Date(r.check_in),
          checkOut: new Date(r.check_out),
          income:   r.income,
          hostawayId: r.hostaway_id,
          reservationId: r.reservation_id || '',
          isOwner:   r.is_owner === true,
        // Lo posterior a la venta es del nuevo propietario (ej. un bloqueo a futuro en PAS 17)
        })).filter(r => unidadActivaEn(r.unitId, r.checkIn)));
      }
    } catch(e) { console.log('Reservations fetch failed', e); }
  }, [token]);

  const fetchCancellations = useCallback(async () => {
    if (!token) return;
    try {
      const r = await fetch(`${API}/cancellations`, { headers:{ Authorization:`Bearer ${token}` } });
      if (r.ok) {
        const data = await r.json();
        setCancellations(data.map(r=>({
          unitId:   r.unit_id,
          guest:    r.guest,
          checkIn:  new Date(r.check_in),
          checkOut: new Date(r.check_out),
          income:   r.income,
          hostawayId: r.hostaway_id,
          reservationId: r.reservation_id || '',
        })));
      }
    } catch(e) {}
  }, [token]);

  // ── Gastos por unidad ────────────────────────────────────────
  // expenses === null → el endpoint no está disponible (backend sin actualizar)
  const [expenses, setExpenses] = useState([]);

  const fetchExpenses = useCallback(async () => {
    if (!token) return;
    try {
      const r = await fetch(`${API}/expenses`, { headers:{ Authorization:`Bearer ${token}` } });
      if (r.ok) {
        const data = await r.json();
        setExpenses(data.map(e=>({
          id: e.id,
          unitId: e.unit_id ?? e.unitId,
          concept: e.concept,
          amount: Number(e.amount)||0,
          category: e.category||'',
          date: (e.date||'').slice(0,10),
        })));
      } else if (r.status===404) { setExpenses(null); }
    } catch(e) {}
  }, [token]);

  const addExpense = useCallback(async (exp) => {
    if (!token) return { ok:false };
    try {
      const r = await fetch(`${API}/expenses`, {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify(exp)
      });
      return { ok: r.ok };
    } catch(e) { return { ok:false }; }
  }, [token]);

  const deleteExpense = useCallback(async (id) => {
    if (!token) return { ok:false };
    try {
      const r = await fetch(`${API}/expenses/${id}`, {
        method:'DELETE', headers:{ Authorization:`Bearer ${token}` }
      });
      return { ok: r.ok || r.status===204 };
    } catch(e) { return { ok:false }; }
  }, [token]);

  const updateExpense = useCallback(async (id, patch) => {
    if (!token) return { ok:false };
    try {
      const r = await fetch(`${API}/expenses/${id}`, {
        method:'PATCH',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify(patch)
      });
      return { ok: r.ok };
    } catch(e) { return { ok:false }; }
  }, [token]);

  // Borrado masivo por rango de fechas (una sola petición)
  const deleteExpensesRange = useCallback(async (from, to) => {
    if (!token) return { ok:false };
    try {
      const r = await fetch(`${API}/expenses/delete-range`, {
        method:'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ from, to })
      });
      return { ok: r.ok };
    } catch(e) { return { ok:false }; }
  }, [token]);

  // ── Plantillas de mantenimiento preventivo ──
  const [maintTemplates, setMaintTemplates] = useState([]);
  const fetchMaintTemplates = useCallback(async () => {
    if (!token) return;
    try {
      const r = await fetch(`${API}/maint-templates`, { headers:{ Authorization:`Bearer ${token}` } });
      if (!r.ok) { setMaintTemplates(r.status===404?null:[]); return; }
      const rows = await r.json();
      setMaintTemplates(rows.map(t=>({
        id:t.id, title:t.title, description:t.description||'', category:t.category||'mantenimiento',
        intervalDays:t.interval_days, assignee:t.assignee||'', unitIds:t.unit_ids||[], active:t.active!==false,
      })));
    } catch(e) { setMaintTemplates(null); }
  }, [token]);
  const saveMaintTemplate = useCallback(async (tpl) => {
    if (!token) return { ok:false };
    try {
      const isEdit = !!tpl.id;
      const r = await fetch(`${API}/maint-templates${isEdit?'/'+tpl.id:''}`, {
        method: isEdit?'PATCH':'POST',
        headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify(tpl)
      });
      return { ok: r.ok };
    } catch(e) { return { ok:false }; }
  }, [token]);
  const deleteMaintTemplate = useCallback(async (id) => {
    if (!token) return { ok:false };
    try {
      const r = await fetch(`${API}/maint-templates/${id}`, { method:'DELETE', headers:{ Authorization:`Bearer ${token}` } });
      return { ok: r.ok || r.status===204 };
    } catch(e) { return { ok:false }; }
  }, [token]);

  const saveCancellations = useCallback(async (res) => {
    if (!token) return { ok:false, error:'No autenticado' };
    try {
      const r = await fetch(`${API}/cancellations`, {
        method: 'POST',
        headers: { 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ cancellations: res.map(r=>({
          unitId:     r.unitId,
          guest:      r.guest,
          checkIn:    r.checkIn.toISOString(),
          checkOut:   r.checkOut.toISOString(),
          income:     r.income||'',
          hostawayId: r.hostawayId||'',
          reservationId: r.reservationId||'',
        }))})
      });
      if (!r.ok) return { ok:false, error:`Error ${r.status} del servidor` };
      return { ok:true };
    } catch(e) { return { ok:false, error:'No se pudo conectar al servidor' }; }
  }, [token]);

  const saveReservations = useCallback(async (res) => {
    if (!token) return { ok:false, error:'No autenticado' };
    try {
      const r = await fetch(`${API}/reservations`, {
        method: 'POST',
        headers: { 'Content-Type':'application/json', Authorization:`Bearer ${token}` },
        body: JSON.stringify({ reservations: res.map(r=>({
          unitId:     r.unitId,
          guest:      r.guest,
          checkIn:    r.checkIn.toISOString(),
          checkOut:   r.checkOut.toISOString(),
          income:     r.income||'',
          hostawayId: r.hostawayId||'',
          reservationId: r.reservationId||'',
          isOwner:    r.isOwner===true,
        }))})
      });
      if (!r.ok) return { ok:false, error:`Error ${r.status} del servidor` };
      return { ok:true };
    } catch(e) { return { ok:false, error:'No se pudo conectar al servidor' }; }
  }, [token]);

  const fetchMeasurements = useCallback(async (force=false) => {
    if (!token) return;
    if (measFetching) return;
    if (measurements !== null && !force) return;
    setMeasFetching(true);
    try {
      const r = await fetch(`${API}/measurements`, { headers:{ Authorization:`Bearer ${token}` } });
      if (r.ok) setMeasurements(await r.json());
      else setMeasurements([]); // endpoint error → show empty instead of infinite spinner
    } catch { setMeasurements([]); }
    finally { setMeasFetching(false); }
  }, [token, measurements, measFetching]);

  const reloadTasks = useCallback(() => {
    setTasks(null); // force refetch
  }, []);

  const reloadMeasurements = useCallback(() => {
    setMeasurements(null);
  }, []);

  // Fetch on login
  useEffect(() => { if (token) { fetchTasks(true); fetchMeasurements(true); fetchReservations(); fetchCancellations(); fetchExpenses(); } }, [token]);

  // ── Demo data loader (remove after real data exists) ─────────────────────
  const loadDemoData = useCallback(() => {
    const today = new Date().toISOString().split('T')[0];
    const past  = d => { const x=new Date(); x.setDate(x.getDate()-d); return x.toISOString().split('T')[0]; };
    const future= d => { const x=new Date(); x.setDate(x.getDate()+d); return x.toISOString().split('T')[0]; };

    setTasks([
      { id:1,  unitId:1,  level:'N1', category:'electricidad', title:'Lámparas no encendían',       description:'Se chequearon bombillos, se llamó a técnico Toro.',  priority:'urgente',    type:'reparacion',  status:'completado', assignee:'Toro',    createdAt:past(10), dueDate:past(5),    history:[{date:past(10),action:'Tarea creada',user:'Admin'},{date:past(5),action:'Estado → Completado',user:'Toro'}],   photoStart:'https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=400&q=80', photoComplete:'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=400&q=80' },
      { id:2,  unitId:3,  level:'N2', category:'plomería',     title:'Fuga en tubería principal',    description:'Fuga detectada bajo el lavamanos del baño.',         priority:'urgente',    type:'reparacion',  status:'en_proceso', assignee:'Carlos',  createdAt:past(3),  dueDate:today,      history:[{date:past(3),action:'Tarea creada',user:'Admin'},{date:past(1),action:'Estado → En Proceso',user:'Carlos'}],  photoStart:'https://images.unsplash.com/photo-1504328345606-18bbc8c9d7d1?w=400&q=80', photoComplete:null },
      { id:3,  unitId:8,  level:'N1', category:'aires',        title:'A/C no enfría correctamente',  description:'Unidad interior no baja de 26°C.',                   priority:'urgente',    type:'reparacion',  status:'pendiente',  assignee:'Toro',    createdAt:past(2),  dueDate:future(1),  history:[{date:past(2),action:'Tarea creada',user:'Admin'}],                                                             photoStart:'https://images.unsplash.com/photo-1585771724684-38269d6639fd?w=400&q=80', photoComplete:null },
      { id:4,  unitId:4,  level:'N3', category:'electricidad', title:'Toma corriente quemado',       description:'Toma de la sala presenta quemadura visible.',        priority:'urgente',    type:'reparacion',  status:'pendiente',  assignee:'Toro',    createdAt:past(1),  dueDate:future(2),  history:[{date:past(1),action:'Tarea creada',user:'Admin'}],                                                             photoStart:'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=400&q=80', photoComplete:null },
      { id:5,  unitId:12, level:'N2', category:'plomería',     title:'Presión de agua baja',         description:'El residente reporta presión baja en ducha.',        priority:'normal',     type:'reparacion',  status:'pendiente',  assignee:'Carlos',  createdAt:past(4),  dueDate:future(3),  history:[{date:past(4),action:'Tarea creada',user:'Admin'}],                                                             photoStart:null, photoComplete:null },
      { id:6,  unitId:2,  level:'N1', category:'mantenimiento',title:'Limpieza filtros A/C',         description:'Mantenimiento preventivo mensual de filtros.',        priority:'programado', type:'preventivo',  status:'pendiente',  assignee:'Toro',    createdAt:past(7),  dueDate:future(5),  history:[{date:past(7),action:'Tarea creada',user:'Admin'}],                                                             photoStart:null, photoComplete:null },
      { id:7,  unitId:10, level:'N2', category:'electricidad', title:'Interruptor sala dañado',      description:'Interruptor no responde al accionamiento.',           priority:'normal',     type:'reparacion',  status:'en_proceso', assignee:'Toro',    createdAt:past(5),  dueDate:future(2),  history:[{date:past(5),action:'Tarea creada',user:'Admin'},{date:past(2),action:'Estado → En Proceso',user:'Toro'}],   photoStart:'https://images.unsplash.com/photo-1558618047-3c8c76ca7d13?w=400&q=80', photoComplete:null },
      { id:8,  unitId:15, level:'N3', category:'pintura',      title:'Mancha de humedad en techo',   description:'Mancha oscura en techo del cuarto principal.',        priority:'normal',     type:'reparacion',  status:'pendiente',  assignee:'Carlos',  createdAt:past(6),  dueDate:future(7),  history:[{date:past(6),action:'Tarea creada',user:'Admin'}],                                                             photoStart:'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=400&q=80', photoComplete:null },
      { id:9,  unitId:1,  level:'N2', category:'plomería',     title:'Revisión general tuberías',    description:'Inspección preventiva trimestral.',                   priority:'programado', type:'preventivo',  status:'completado', assignee:'Carlos',  createdAt:past(15), dueDate:past(8),    history:[{date:past(15),action:'Tarea creada',user:'Admin'},{date:past(8),action:'Estado → Completado',user:'Carlos'}],  photoStart:'https://images.unsplash.com/photo-1504328345606-18bbc8c9d7d1?w=400&q=80', photoComplete:'https://images.unsplash.com/photo-1585771724684-38269d6639fd?w=400&q=80' },
      { id:10, unitId:11, level:'N1', category:'cerrajería',   title:'Cerradura puerta principal',   description:'Cerradura difícil de abrir desde exterior.',          priority:'normal',     type:'reparacion',  status:'pendiente',  assignee:'Toro',    createdAt:past(2),  dueDate:future(4),  history:[{date:past(2),action:'Tarea creada',user:'Admin'}],                                                             photoStart:null, photoComplete:null },
      { id:11, unitId:18, level:'N3', category:'electricidad', title:'Medidor luz parpadea',         description:'Medidor eléctrico parpadea intermitentemente.',       priority:'urgente',    type:'reparacion',  status:'pendiente',  assignee:'Toro',    createdAt:past(1),  dueDate:today,      history:[{date:past(1),action:'Tarea creada',user:'Admin'}],                                                             photoStart:'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?w=400&q=80', photoComplete:null },
      { id:12, unitId:13, level:'N2', category:'aires',        title:'Limpieza unidad exterior A/C', description:'Mantenimiento preventivo semestral.',                 priority:'programado', type:'preventivo',  status:'completado', assignee:'Toro',    createdAt:past(20), dueDate:past(12),   history:[{date:past(20),action:'Tarea creada',user:'Admin'},{date:past(12),action:'Estado → Completado',user:'Toro'}],   photoStart:'https://images.unsplash.com/photo-1585771724684-38269d6639fd?w=400&q=80', photoComplete:'https://images.unsplash.com/photo-1565193566173-7a0ee3dbe261?w=400&q=80' },
    ]);

    const w = () => { const d=new Date(); const day=d.getDay()||7; d.setDate(d.getDate()+4-day); const ys=new Date(d.getFullYear(),0,1); const wn=Math.ceil(((d-ys)/86400000+1)/7); return `${d.getFullYear()}-W${String(wn).padStart(2,'0')}`; };
    setMeasurements([
      {id:1,unitId:1, type:'agua',value:12.5,week:w(),createdAt:today},
      {id:2,unitId:2, type:'agua',value:9.8, week:w(),createdAt:today},
      {id:3,unitId:3, type:'agua',value:15.2,week:w(),createdAt:today},
      {id:4,unitId:1, type:'luz', value:145, week:w(),createdAt:today},
      {id:5,unitId:2, type:'luz', value:98,  week:w(),createdAt:today},
    ]);
  }, []);

  const authFetch = useCallback(async (url, opts = {}) => {
    const r = await fetch(`${API}${url}`, {
      ...opts,
      headers: { 'Content-Type':'application/json', Authorization:`Bearer ${token}`, ...(opts.headers||{}) }
    });
    if (r.status === 401) { localStorage.removeItem('ps_token'); setToken(null); setUser(null); }
    return r;
  }, [token]);

  useEffect(() => {
    if (!user) return;
    // Si el usuario marcó "Mantener sesión abierta", no hay auto-logout por inactividad
    if (localStorage.getItem('ps_keep') === '1') return;
    let t = setTimeout(logout, 30*60*1000);
    const reset = () => { clearTimeout(t); t = setTimeout(logout, 30*60*1000); };
    const evs = ['mousedown','mousemove','keydown','touchstart','scroll','click'];
    evs.forEach(e => window.addEventListener(e, reset, true));
    return () => { clearTimeout(t); evs.forEach(e => window.removeEventListener(e, reset, true)); };
  }, [user]);

  return React.createElement(AuthCtx.Provider, {value:{user,token,loading,login,logout,authFetch,registerBiometric,loginBiometric,hasBiometric,tasks,measurements,tasksFetching,measFetching,fetchTasks,fetchMeasurements,reloadTasks,reloadMeasurements,setTasks,setMeasurements,loadDemoData,reservations,setReservations,saveReservations,cancellations,setCancellations,saveCancellations,expenses,fetchExpenses,addExpense,deleteExpense,updateExpense,deleteExpensesRange,maintTemplates,fetchMaintTemplates,saveMaintTemplate,deleteMaintTemplate}}, children);
}

/* CONSTANTS */
const UNIT_IDS  = [1,2,3,4,8,10,11,12,13,14,15,16,17,18,19,20,100,101];

// ── Unidades vendidas ─────────────────────────────────────────────────────
// Una unidad vendida es tuya hasta el último día indicado (inclusive). Desde el día
// siguiente es del nuevo propietario y deja de contar: ocupación, calendario, recordatorios,
// condominio e informes. Su historia hasta esa fecha se conserva.
// Para registrar otra venta basta con agregar una línea acá.
const UNIDADES_VENDIDAS = { 17: '2026-08-12' };   // PAS 17: vendida el 12/8/2026 (QuickBooks registra la venta ese día)
const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
// ¿La unidad es tuya en esa fecha? (fecha: Date o 'YYYY-MM-DD')
const unidadActivaEn = (uid, fecha) => {
  const v = UNIDADES_VENDIDAS[uid]; if (!v) return true;
  return (typeof fecha==='string' ? fecha.slice(0,10) : isoLocal(fecha)) <= v;
};
const vendidaHoy = uid => !unidadActivaEn(uid, new Date());
const unameV = id => uname(id) + (vendidaHoy(id) ? ' (vendida)' : '');
// Días de ese mes (y, m = 0-11) en que la unidad fue tuya
const diasActivosMes = (uid, y, m) => {
  const dim = new Date(y, m+1, 0).getDate(); const v = UNIDADES_VENDIDAS[uid]; if (!v) return dim;
  let n = 0; for (let d=1; d<=dim; d++) if (isoLocal(new Date(y,m,d)) <= v) n++;
  return n;
};
const fechaLarga = iso => { const [y,m,d]=String(iso).slice(0,10).split('-').map(Number);
  return `${d} de ${['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][m-1]} de ${y}`; };

// Hostaway ID → unit IDs mapping
const HOSTAWAY_MAP = {
  'portaalsole1':    [1],
  'portaalsole1-old':[1],
  'portaalsole-sub1':[1],
  'portaalsole-sub-test-old':[1],
  'portaalsole2':    [2],
  'portaalsole3':    [3],
  'portaalsole4':    [4],
  'portaalsole2-3-4':[2,3,4],
  'portaalsole8':    [8],
  'portaalsole10':   [10],
  'portaalsole11':   [11],
  'portaalsole12':   [12],
  'portaalsole12-old':[12],
  'portaalsole-sub12':[12],
  'portaalsole13':   [13],
  'portaalsole-sub13':[13],
  'portaalsole14':   [14],
  'portaalsole15':   [15],
  'portaalsole15-16':[15,16],
  'portaalsole16':   [16],
  'portaalsole17':   [17],
  'portaalsole18':   [18],
  'portaalsole19':   [19],
  'portaalsole20':   [20],
  'portaalsole-sub20':[20],
  'portaalsole8-1BR': [8],
  'portaalsole19-2BR':[19],
  'portaalsole17 - old':[17],
};

// Hostaway empezó a agregar sufijos a los listados ("portaalsole8-1BR",
// "portaalsole17 - old"). Si aparece uno que no está en la lista de arriba, se
// reconoce el número de unidad igual, siempre que el sufijo lleve letras.
// Un sufijo solo de números ("2-3-4") es un listado multi-unidad y NO se adivina:
// tiene que estar declarado arriba, porque tomarlo como una sola unidad
// perdería las demás.
const LISTADO_CON_SUFIJO = /^portaalsole(?:-sub)?(\d{1,2})[\s-]+[0-9]*[a-z][\w\s-]*$/i;
const unidadesDeListado = (hostawayId) => {
  const id = String(hostawayId||'').trim();
  if (HOSTAWAY_MAP[id]) return HOSTAWAY_MAP[id];
  const m = id.match(LISTADO_CON_SUFIJO);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return UNIT_IDS.includes(n) ? [n] : null;
};

// Una estadia real nunca llega a 60 dias; los bloqueos de onboarding de
// Bocobay duran meses o anios. El corte los separa sin ambiguedad.
const MAX_NOCHES_BLOQUEO = 60;

// Parse Hostaway CSV - confirmed reservations only
function parseHostawayCSV(csvText) {
  return parseHostawayCSVWithStatus(csvText, 'confirmed');
}

// Parse and collect import statistics (for showing a summary to the user)
function parseHostawayWithStats(csvText) {
  const lines = csvText.trim().split('\n');
  const headers = lines[0].replace(/\r/,'').split(',');
  const stats = {
    totalRows: 0, confirmed: 0, cancelled: 0,
    ownerBlocks: 0, skippedOther: 0, skippedUnknownUnit: 0, skippedBadDate: 0, skippedSold: 0,
    unknownUnits: new Set(),
  };
  for (let i=1; i<lines.length; i++) {
    const vals = lines[i].replace(/\r/,'').match(/(".*?"|[^,]+|(?<=,)(?=,)|^(?=,)|(?<=,)$)/g)||[];
    const row = {};
    headers.forEach((h,j) => row[h.trim()] = (vals[j]||'').replace(/^"|"$/g,'').trim());
    if (!row.status) continue;
    stats.totalRows++;
    if (row.type === 'owner' || row.type === 'bocobay') stats.ownerBlocks++;
    else if (row.type !== 'guest') { stats.skippedOther++; continue; }
    const hostawayId = (row.display_id||'').split('|')[0].trim().replace(/^aw-/, '');
    if (!unidadesDeListado(hostawayId)) { stats.skippedUnknownUnit++; stats.unknownUnits.add(hostawayId); continue; }
    const dateParts = (row.display_dates||'').split(' - ');
    if (dateParts.length !== 2) { stats.skippedBadDate++; continue; }
    // Reservas de una unidad ya vendida, posteriores a la venta: no se importan
    { const s0 = dateParts[0].trim(); const ini = /\d{4}/.test(s0) ? new Date(s0) : new Date(s0+' '+new Date().getFullYear());
      const ul = unidadesDeListado(hostawayId) || [];
      if (!isNaN(ini) && ul.length && ul.every(u=>!unidadActivaEn(u, ini))) { stats.skippedSold++; continue; } }
    if (row.status === 'confirmed') stats.confirmed++;
    else if (row.status === 'cancelled') stats.cancelled++;
  }
  stats.unknownUnits = [...stats.unknownUnits];
  return stats;
}

// Parse Hostaway CSV - cancelled reservations only
function parseHostawayCancellationsCSV(csvText) {
  return parseHostawayCSVWithStatus(csvText, 'cancelled');
}

function parseHostawayCSVWithStatus(csvText, filterStatus) {
  const lines = csvText.trim().split('\n');
  const headers = lines[0].replace(/\r/,'').split(',');
  const reservations = [];

  for (let i=1; i<lines.length; i++) {
    const vals = lines[i].replace(/\r/,'').match(/(".*?"|[^,]+|(?<=,)(?=,)|^(?=,)|(?<=,)$)/g)||[];
    const row = {};
    headers.forEach((h,j) => row[h.trim()] = (vals[j]||'').replace(/^"|"$/g,'').trim());

    if (row.status !== filterStatus) continue;
    // Tipos sin ingreso que SI ocupan la unidad (importa para el consumo de
    // agua y las verificaciones): bloqueos del propietario y reservas que
    // Bocobay carga a su nombre.
    //
    // Las filas 'bocobay' son de dos clases distintas: reservas reales de
    // pocos dias y bloqueos administrativos de meses o anios (onboarding,
    // "moved to..."). Se separan por duracion: nada real llega a 60 dias.
    if (row.type !== 'guest' && row.type !== 'owner' && row.type !== 'bocobay') continue;
    const isOwner = row.type === 'owner' || row.type === 'bocobay';

    const hostawayId = (row.display_id||'').split('|')[0].trim().replace(/^aw-/, '');
    // display_id trae "aw-portaalsole10 | 30492867": la segunda parte es el
    // numero de reserva de Hostaway, estable aunque cambien fechas o monto.
    const reservationId = ((row.display_id||'').split('|')[1]||'').trim();
    const unitIds = unidadesDeListado(hostawayId);
    if (!unitIds) continue;

    // Parse dates: "May 12 - May 25" or "May 12 - Jan 1 2028"
    const dateParts = (row.display_dates||'').split(' - ');
    if (dateParts.length !== 2) continue;

    const parseDate = (s) => {
      // If string already has a 4-digit year, use as-is; otherwise append current year
      const d = /\d{4}/.test(s) ? new Date(s) : new Date(s + ' ' + new Date().getFullYear());
      return isNaN(d) ? null : d;
    };

    const checkIn  = parseDate(dateParts[0].trim());
    const checkOut = parseDate(dateParts[1].trim());
    if (!checkIn || !checkOut) continue;

    // Bloqueo administrativo de Bocobay, no ocupacion real
    if (row.type === 'bocobay') {
      const noches = Math.round((checkOut - checkIn) / 86400000);
      if (noches > MAX_NOCHES_BLOQUEO) continue;
    }

    const rawIncome = row.Income||'';
    const incomeNum = parseFloat(String(rawIncome).replace(/[^0-9.-]/g,''));
    const splitIncome = unitIds.length > 1 && !isNaN(incomeNum) && incomeNum > 0
      ? '$' + (incomeNum / unitIds.length).toFixed(2)
      : rawIncome;

    unitIds.forEach(uid => {
      // Unidad vendida: lo posterior a la venta es del nuevo propietario
      if (!unidadActivaEn(uid, checkIn)) return;
      reservations.push({
        unitId:   uid,
        guest:    row.name,
        checkIn,
        checkOut,
        income:   isOwner ? '' : splitIncome,
        hostawayId,
        reservationId,
        isOwner,
        // Un listado como portaalsole2-3-4 genera la misma reserva en varias
        // unidades: ahí el número por sí solo no identifica una fila.
        multiUnit: unitIds.length > 1,
      });
    });
  }
  // Deduplicar por unitId + checkIn + checkOut
  const seen = new Set();
  return reservations.filter(r => {
    const key = `${r.unitId}_${r.checkIn.getTime()}_${r.checkOut.getTime()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// ── Fusión de reservas al importar un CSV ──────────────────────────────
// Hostaway exporta como máximo 1000 filas, así que un solo archivo ya no
// alcanza para cubrir todo el histórico. En vez de reemplazar, se acumula.
//
// Clave preferida: número de reserva + unidad. Es estable aunque el huésped
// extienda la estadía o cambie el monto, así que la reserva se actualiza en
// lugar de duplicarse. Las reservas guardadas antes de que existiera ese
// campo caen en la clave de respaldo (unidad + fechas).
const resNum   = r => String(r.reservationId || '').trim();
const resKeyFb = r => `F${r.unitId}_${r.checkIn.getTime()}_${r.checkOut.getTime()}`;

// Una reserva puede cambiar de unidad en Hostaway. Si la unidad formara parte
// de la clave, la versión vieja quedaría huérfana y la unidad anterior se
// vería ocupada para siempre. Por eso la clave es solo el número...
// ...salvo en los listados multi-unidad (portaalsole2-3-4), donde la misma
// reserva existe legítimamente en varias unidades a la vez.
const numsMultiUnidad = (nuevas, existentes) => {
  const multi = new Set();
  (nuevas||[]).forEach(r=>{ if (r.multiUnit && resNum(r)) multi.add(resNum(r)); });

  // Reservas multi-unidad guardadas antes de que existiera la marca: se
  // reconocen porque el mismo número aparece con varias unidades. Solo se
  // consideran si no vinieron en el archivo nuevo, que es la fuente confiable.
  const enNuevas = new Set((nuevas||[]).map(resNum).filter(Boolean));
  const porNum = new Map();
  (existentes||[]).forEach(r=>{
    const n = resNum(r);
    if (!n || enNuevas.has(n)) return;
    if (!porNum.has(n)) porNum.set(n, new Set());
    porNum.get(n).add(r.unitId);
  });
  porNum.forEach((unidades, n)=>{ if (unidades.size > 1) multi.add(n); });
  return multi;
};

const resKeyCon = (multi) => (r) => {
  const n = resNum(r);
  if (!n) return null;
  return multi.has(n) ? `R${n}_${r.unitId}` : `R${n}`;
};

function mergeReservations(existentes, nuevas, canceladasNuevas = []) {
  const multi  = numsMultiUnidad([...(nuevas||[]), ...(canceladasNuevas||[])], existentes);
  const resKey = resKeyCon(multi);
  let movidas = 0; // reservas que cambiaron de unidad
  const porClave = new Map(); // clave definitiva → reserva
  // Solo indexa entradas SIN número de reserva. Las que ya lo tienen no se
  // buscan nunca por fechas: dos reservas distintas pueden compartir unidad y
  // fechas (alguien cancela y vuelve a reservar lo mismo con un número nuevo),
  // y emparejarlas por fecha borraría la reserva equivocada.
  const legadoPorFecha = new Map();
  let nuevas_ = 0, actualizadas = 0, sinCambio = 0;

  const poner = (r, esNueva) => {
    const num = resNum(r);
    const fb  = resKeyFb(r);
    const k   = num ? resKey(r) : fb;

    if (num) {
      // Si la misma reserva estaba guardada de antes sin número, adopta el
      // número: se reemplaza esa entrada en vez de crear una segunda.
      const vieja = legadoPorFecha.get(fb);
      if (vieja && vieja !== k) { porClave.delete(vieja); legadoPorFecha.delete(fb); }
    } else {
      legadoPorFecha.set(fb, k);
    }

    if (esNueva) {
      const previo = porClave.get(k);
      if (previo) {
        if (previo.unitId !== r.unitId) { movidas++; actualizadas++; }
        else if (previo.income === r.income && previo.guest === r.guest) sinCambio++;
        else actualizadas++;
      } else nuevas_++;
    }
    porClave.set(k, r);
  };

  (existentes||[]).forEach(r => poner(r, false));
  (nuevas||[]).forEach(r => poner(r, true));

  // Retirar las que aparecen canceladas en el CSV nuevo. El emparejamiento es
  // por número de reserva: si la cancelada y la activa tienen números distintos
  // son reservas distintas, aunque coincidan unidad y fechas.
  let canceladas = 0;
  const retiradas = []; // detalle, para el informe de anomalías
  (canceladasNuevas||[]).forEach(c => {
    const quitar = (k) => {
      const r = porClave.get(k);
      if (!r) return false;
      porClave.delete(k);
      retiradas.push(r);
      canceladas++;
      return true;
    };
    if (resNum(c)) { quitar(resKey(c)); return; }
    // Cancelada sin número (dato viejo): solo puede retirar una entrada que
    // tampoco tenga número. Nunca toca una reserva ya identificada.
    const vieja = legadoPorFecha.get(resKeyFb(c));
    if (vieja && quitar(vieja)) legadoPorFecha.delete(resKeyFb(c));
  });

  return {
    lista: [...porClave.values()],
    retiradas,
    stats: { nuevas: nuevas_, actualizadas, sinCambio, canceladas, movidas },
  };
}

// ── Detección de anomalías al importar ────────────────────────────────
// Los fallos de importación son silenciosos: una reserva que no llega no
// produce ningún error, simplemente no aparece. Esto los hace visibles.
const MAX_NOCHES_RAZONABLE = 90;

function detectarAnomalias({ existentes, resCsv, cancCsv, listaFinal, retiradas }) {
  const av = [];
  const noches = r => Math.round((r.checkOut - r.checkIn) / 86400000);
  const money  = r => { const n = parseFloat(String(r.income||'').replace(/[^0-9.-]/g,'')); return isNaN(n)?0:n; };
  const fecha  = d => d.toLocaleDateString('es-VE',{day:'numeric',month:'short',year:'numeric'});
  const desc   = r => `${uname(r.unitId)} · ${r.guest||'(sin nombre)'} · ${fecha(r.checkIn)} → ${fecha(r.checkOut)}`;

  // 1) Fechas imposibles ------------------------------------------------
  const malas = resCsv.filter(r => {
    const n = noches(r);
    return n <= 0 || n > MAX_NOCHES_RAZONABLE;
  });
  malas.forEach(r => av.push({
    nivel: noches(r) <= 0 ? 'grave' : 'aviso',
    tipo:  noches(r) <= 0 ? 'Fechas inválidas' : 'Estadía muy larga',
    detalle: `${desc(r)} · ${noches(r)} noche${noches(r)!==1?'s':''}`,
    nota: noches(r) <= 0 ? 'La salida no es posterior a la entrada. Revisar en Hostaway.' : null,
  }));

  // 2) Cancelaciones que retiraron una reserva confirmada ----------------
  (retiradas||[]).forEach(r => av.push({
    nivel: 'aviso',
    tipo: 'Reserva retirada por cancelación',
    detalle: `${desc(r)}${money(r) ? ` · ${'$'+money(r).toLocaleString('en-US')}` : ''}`,
  }));

  // 3) Reservas que estaban y ya no vienen -------------------------------
  // Solo se evalúan las que caen DENTRO del rango y de las unidades que cubre
  // el archivo: si el CSV viene recortado, lo de afuera no es una anomalía.
  const todasCsv = [...resCsv, ...cancCsv];
  if (todasCsv.length > 0) {
    const desde = Math.min(...todasCsv.map(r => r.checkIn.getTime()));
    const hasta = Math.max(...todasCsv.map(r => r.checkOut.getTime()));
    const unidadesCsv = new Set(todasCsv.map(r => r.unitId));
    const numsCsv = new Set(todasCsv.map(r => String(r.reservationId||'').trim()).filter(Boolean));
    const finalNums = new Set(listaFinal.map(r => String(r.reservationId||'').trim()).filter(Boolean));

    (existentes||[]).forEach(r => {
      const num = String(r.reservationId||'').trim();
      if (!num) return;                                   // sin número no se puede juzgar
      if (!unidadesCsv.has(r.unitId)) return;             // unidad fuera del archivo
      if (r.checkIn.getTime() < desde || r.checkOut.getTime() > hasta) return; // fuera del rango
      if (numsCsv.has(num)) return;                       // sí vino
      if (!finalNums.has(num)) return;                    // ya fue retirada, se informa aparte
      av.push({
        nivel: 'aviso',
        tipo: 'No vino en este archivo',
        detalle: `${desc(r)}${money(r) ? ` · ${'$'+money(r).toLocaleString('en-US')}` : ''}`,
        nota: 'Se conserva. Puede haber quedado fuera del filtro de exportación.',
        // La reserva completa, para poder ofrecer quitarla desde el resumen
        ausente: r,
      });
    });
  }

  // 4) Solapamientos en la lista final -----------------------------------
  // Solo huésped contra huésped: los bloqueos (propietario y Bocobay) se cargan
  // a ojo y es normal que pisen el día de salida de un huésped o que estén
  // duplicados. Marcarlos genera ruido y esconde las sobreventas reales.
  const porUnidad = {};
  listaFinal.filter(r => !r.isOwner).forEach(r => { (porUnidad[r.unitId] = porUnidad[r.unitId] || []).push(r); });
  Object.values(porUnidad).forEach(lista => {
    lista.sort((a,b) => a.checkIn - b.checkIn);
    for (let i = 1; i < lista.length; i++) {
      const a = lista[i-1], b = lista[i];
      if (b.checkIn < a.checkOut) {  // el check-out no cuenta como noche ocupada
        av.push({
          nivel: 'grave',
          tipo: 'Dos reservas a la vez',
          detalle: `${uname(a.unitId)} · ${a.guest||'?'} (${fecha(a.checkIn)}→${fecha(a.checkOut)}) y ${b.guest||'?'} (${fecha(b.checkIn)}→${fecha(b.checkOut)})`,
          nota: 'Dos huéspedes en la misma noche. Revisar las fechas en Hostaway.',
        });
      }
    }
  });

  const graves = av.filter(a => a.nivel === 'grave').length;
  return { lista: av, graves, total: av.length };
}

// ── Parser de CSV de QuickBooks (Lista de transacciones por proveedor) ──
const parseQBFields = (l) => {
  const out=[]; let cur=''; let inQ=false;
  for (const ch of l.replace(/\r$/,'')) {
    if (ch==='"') { inQ=!inQ; continue; }
    if (ch===',' && !inQ) { out.push(cur.trim()); cur=''; continue; }
    cur+=ch;
  }
  out.push(cur.trim());
  return out;
};

const guessExpCategory = (nota) => {
  // El banco escribe los pagos en inglés ("MBL DEVELOPMENT N.V. LOAN PAYMENT - 15"): sin
  // "loan payment" caían en "otro" y se sumaban a los gastos operativos.
  if (/amortizaci[óo]n\s+de\s+capital|cuota\s+nro|pr[ée]stamo|loan\s+paym/i.test(nota)) return 'préstamo';
  if (/limpieza|lavander[íi]a\b/i.test(nota)) return 'limpieza';
  if (/condominio|gas\b|luz|agua|el[ée]ctric|internet|wifi|cable|servicio de/i.test(nota)) return 'servicios';
  if (/suministro|reemplazo|repuesto|compra|lavadora|secadora|nevera|a\.?\s?c\.?|aire|equipo/i.test(nota)) return 'repuestos';
  if (/reparaci|mantenimiento|plagas|revisi|instalaci/i.test(nota)) return 'mantenimiento';
  return 'otro';
};

// ── Gastos que NO son de operar la propiedad ──────────────────────────────
// Salen del resultado operativo y los informes los muestran aparte. Se guardan en la
// misma columna "category" (texto libre), así que no hace falta tocar el backend.
const NO_OPERATIVAS = {
  construccion:   'Construcción / equipamiento',
  deuda_empresas: 'Deuda entre empresas',
  venta:          'Costos de venta',
};
const esNoOperativa = (e) => !!NO_OPERATIVAS[e.category];
// El condominio se calcula con la cuota fija: ni los pagos registrados ni un reintegro
// marcado "hoa" se suman de nuevo en los informes.
const esCondoHOA = (e) => e.category==='hoa' || /condominio|condominium/i.test(e.concept||'');
const EXP_CATS = ['mantenimiento','limpieza','repuestos','servicios','hoa','préstamo','construccion','deuda_empresas','venta','otro'];
const EXP_CAT_LABEL = { hoa:'condominio (HOA)', construccion:'construcción / equipamiento', deuda_empresas:'deuda entre empresas', venta:'costos de venta' };
// Clasificación automática al importar de QuickBooks. Es una sugerencia: en la vista previa
// cada fila tiene su selector de categoría para corregirla.
const PROV_CONSTRUCCION = /decoci\s+hunter\s+douglas|tbt\s+hunter\s+douglas|pk\s+spaces|the\s+best\s+marble|d\.?\s?f\.?\s+dreischor|elivic\s+enterprises|machinery\s*&\s*energy\s+abc/i;
const PROV_ENTRE_EMPRESAS = /pelca\s+development|preacero\s+pellizzari/i;
const guessNoOperativa = (vendor, nota) => {
  const v = String(vendor||'');
  // Si la descripción nombra una casa ("closet casa 17") es un arreglo de esa unidad, no obra.
  if (PROV_CONSTRUCCION.test(v)) return /\b(?:casa|apto|apt\.?|unidad|unit|pas)\s*(?:n\s*[°º*]?\s*)?0?\d{1,2}\b/i.test(nota||'') ? null : 'construccion';
  if (PROV_ENTRE_EMPRESAS.test(v)) return 'deuda_empresas';
  if (/venta\s+casa\s+n/i.test(nota||'')) return 'venta';
  return null;
};

// Solo la depreciación se excluye (asiento contable, no hay salida de efectivo).
// Las cuotas del préstamo SÍ entran: son salida real de caja (categoría "préstamo").
const isNonOperating = (nota) => /depreciaci[óo]n/i.test(nota||'');
// Una cuota del préstamo no tiene factura que ya la haya contado, así que aunque el
// reporte la registre como Cheque se importa marcada. El banco corta el texto a
// 32 caracteres ("LOAN PAYMEN"), por eso se busca "loan paym".
const isLoanPayment = (nota) => /amortizaci[óo]n\s+de\s+capital|loan\s+paym/i.test(nota||'');

const QB_UNIT_IDS = [1,2,3,4,8,10,11,12,13,14,15,16,17,18,19,20];
const qbDetectUnits = (txt0) => {
  const found = new Set();
  let m;
  // "Cuota N° 3/12" es el número de cuota de una factura, no la casa 3.
  const txt = String(txt0||'').replace(/cuota\s*(?:n\s*[°º*]?\s*)?\d+\s*\/\s*\d+/gi, ' ');
  const res = [
    /(?:casa|apto|apt\.?|unidad)\s*(?:n\s*[°º*]?\s*)?0?(\d{1,2})\b/gi,
    /n\s*[°º]\s*0?(\d{1,2})\b/gi,
    /pas\s*0?(\d{1,2})\b/gi,
    /unit\s*0?(\d{1,2})\b/gi,
  ];
  for (const re of res) {
    while ((m = re.exec(txt))) { const n=parseInt(m[1]); if(QB_UNIT_IDS.includes(n)) found.add(n); }
  }
  return [...found];
};

// Une líneas partidas por saltos de línea dentro de comillas (descripciones largas)
const joinQuotedLines = (csvText) => {
  const raw = csvText.split('\n');
  const out = [];
  let buf = '';
  for (const l of raw) {
    buf = buf ? buf + ' ' + l : l;
    const quotes = (buf.match(/"/g)||[]).length;
    if (quotes % 2 === 0) { out.push(buf); buf = ''; }
  }
  if (buf) out.push(buf);
  return out;
};

// Soporta tres reportes de QuickBooks:
// 1. "Informe detallado de cheques" (RECOMENDADO): base caja — lo realmente pagado cada mes
// 2. "Lista de compras": base devengado — lo facturado cada mes
// 3. "Lista de transacciones por proveedor": agrupado, se excluyen los pagos
const parseQuickBooksCSV = (csvText) => {
  const lines = joinQuotedLines(csvText);
  const rows = [];

  // ¿Formato "Informe detallado de cheques"? (base caja)
  const chequesIdx = lines.findIndex(l=>l.includes('Fecha de la transacción') && l.includes('Compensado'));
  if (chequesIdx >= 0) {
    for (let i=chequesIdx+1; i<lines.length; i++) {
      const f = parseQBFields(lines[i]);
      const dateM = (f[1]||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (!dateM) continue; // filas de cuenta bancaria o totales
      const amt = parseFloat((f[7]||'').replace(/[^0-9.\-]/g,''));
      if (isNaN(amt) || amt===0) continue;
      const vendor = f[4]||'', desc = f[5]||'';
      if (isNonOperating(desc)) continue;
      let units = qbDetectUnits(desc);
      // Pago de condominio en un solo monto (sin unidad): repartir entre las 16 unidades
      if (units.length===0 && /condominio/i.test(vendor+' '+desc)) units = QB_UNIT_IDS.filter(id=>unidadActivaEn(id, `${dateM[3]}-${dateM[2]}-${dateM[1]}`));
      rows.push({
        date: `${dateM[3]}-${dateM[2]}-${dateM[1]}`,
        vendor, tipo: 'Pago',
        // Nombre del proveedor primero, detalle después (separados por ' · ')
        concept: [vendor, desc].filter(Boolean).join(' · ') || 'Pago',
        // Salidas del banco vienen en negativo → gasto positivo.
        // Entradas (reembolsos) vienen en positivo → crédito (resta).
        amount: -amt,
        units,
        unit: units[0] || 101,
        category: guessNoOperativa(vendor, desc) || guessExpCategory(desc),
        include: true,
      });
    }
    return rows;
  }

  // ¿Formato "Lista de compras"?
  const comprasIdx = lines.findIndex(l=>l.includes('Identificación de la transacción'));
  if (comprasIdx >= 0) {
    for (let i=comprasIdx+1; i<lines.length; i++) {
      const f = parseQBFields(lines[i]);
      const dateM = (f[2]||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (!dateM) continue;
      const amt = parseFloat((f[5]||'').replace(/[^0-9.\-]/g,''));
      if (isNaN(amt) || amt===0) continue;
      const vendor = f[1]||'', numero = f[3]||'', desc = f[4]||'';
      if (isNonOperating(desc)) continue; // ignorar depreciaciones (sin salida de caja)
      const esPrestamo = isLoanPayment(desc);
      const units = qbDetectUnits(numero + ' ' + desc);
      rows.push({
        date: `${dateM[3]}-${dateM[2]}-${dateM[1]}`,
        vendor, tipo: esPrestamo?'Préstamo':(amt<0?'Nota de crédito':'Compra'),
        concept: desc || numero || `(${vendor})`,
        // Cuotas de préstamo vienen negativas en el reporte pero son salida de caja → positivo
        amount: esPrestamo ? Math.abs(amt) : amt,
        units,
        unit: units[0] || 101,
        category: guessNoOperativa(vendor, desc) || guessExpCategory(desc),
        include: true,
        _doc: `${vendor}|${dateM[0]}|${numero}`, // clave de documento para detectar multi-línea
      });
    }
    // Documentos con varias líneas: QuickBooks pierde el signo de las líneas que restan
    // (ej: compra con financiamiento/trade-in) → los montos pueden estar inflados. Marcar.
    const docCount = {};
    rows.forEach(r=>{ if(r._doc) docCount[r._doc]=(docCount[r._doc]||0)+1; });
    rows.forEach(r=>{ if(r._doc && docCount[r._doc]>1 && r.tipo!=='Préstamo') r.multiLine = true; });
    // Líneas espejo: mismo documento con el MISMO monto repetido (debe/haber de asientos,
    // típico en impuestos sobre ingresos). La segunda copia se excluye automáticamente.
    const seenLine = {};
    rows.forEach(r=>{
      if (!r._doc) return;
      const k = `${r._doc}|${Math.abs(r.amount).toFixed(2)}`;
      if (seenLine[k]) { r.mirror = true; r.include = false; }
      else seenLine[k] = true;
    });
    return rows;
  }

  // Formato "Lista de transacciones por proveedor"
  let vendor = '';
  let headerFound = false;
  for (const line of lines) {
    if (!headerFound) {
      if (line.includes('Fecha') && line.includes('Importe')) headerFound = true;
      continue;
    }
    const f = parseQBFields(line);
    if (f[0]) {
      if (!f[0].startsWith('Total para')) vendor = f[0];
      continue;
    }
    const dateM = (f[1]||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!dateM) continue;
    const tipo = f[2]||'';
    const nota = f[5]||'';
    const amt = parseFloat((f[7]||'').replace(/[^0-9.\-]/g,''));
    if (isNaN(amt) || amt===0) continue;
    if (isNonOperating(nota)) continue; // ignorar depreciaciones (sin salida de caja)
    const esPrestamo = isLoanPayment(nota);
    const units = qbDetectUnits(nota);
    // "Factura de proveedor" y "Gasto" = gasto real. Cuotas de préstamo también entran.
    const esGasto = esPrestamo || /factura de proveedor/i.test(tipo) || /^gasto$/i.test(tipo);
    rows.push({
      date: `${dateM[3]}-${dateM[2]}-${dateM[1]}`,
      vendor, tipo,
      concept: nota || `(${vendor})`,
      amount: Math.abs(amt),
      units,
      unit: units[0] || 101,
      category: guessNoOperativa(vendor, nota) || guessExpCategory(nota),
      // Un pago entre empresas es un cheque sin factura: se importa marcado, como las cuotas del préstamo
      include: esGasto || guessNoOperativa(vendor, nota)==='deuda_empresas',
    });
  }
  return rows;
};

// Parser del reporte "Lista de transacciones por fecha" de QuickBooks.
// Extrae ingresos: Facturas emitidas (devengado) y Pagos recibidos (cobrado), por mes.
const parseQBIncomeCSV = (csvText) => {
  const lines = csvText.split('\n');
  const facturado = {}, cobrado = {};
  let nFact = 0, nPago = 0;
  let headerFound = false;
  for (const line of lines) {
    if (!headerFound) {
      if (line.includes('Fecha') && line.includes('Tipo de transacción') && line.includes('Importe')) headerFound = true;
      continue;
    }
    const f = parseQBFields(line);
    const dateM = (f[0]||'').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!dateM) continue;
    const tipo = f[1]||'';
    const amt = parseFloat((f[8]||'').replace(/[^0-9.\-]/g,''));
    if (isNaN(amt) || amt===0) continue;
    const ym = `${dateM[3]}-${dateM[2]}`; // YYYY-MM
    if (tipo === 'Factura')      { facturado[ym] = (facturado[ym]||0) + amt; nFact++; }
    else if (tipo === 'Pago')    { cobrado[ym]   = (cobrado[ym]||0)   + amt; nPago++; }
  }
  return { facturado, cobrado, nFact, nPago };
};

const SPECIAL   = {100:'Recepción',101:'Áreas Comunes'};
const uname     = id => SPECIAL[id] ?? `PAS ${id}`;
const pColor    = p => p==='urgente'?'#b83232':p==='normal'?'#c9963a':p==='programado'?'#2d6e4e':'#2471a3';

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

// Comprime una imagen en el cliente antes de subirla (máx 1200px, JPEG 80%).
// Reduce ~5-10x el peso → ahorra espacio en Cloudinary y memoria en el móvil.
// Campos de monto: el <input type="number"> solo acepta punto como decimal.
// En un teléfono configurado en español el teclado ofrece coma, y el navegador
// descarta el valor entero ("12,50" llega como vacío). Por eso los campos son de
// texto con teclado numérico, y estas dos funciones aceptan coma o punto.
const soloDecimal = (v) => {
  let s = String(v ?? '').replace(/[^0-9.,]/g, '');
  if (s.includes(',') && s.includes('.')) {
    // Monto pegado con miles: "9,696.00" o "9.696,00". El último separador es
    // el decimal y el otro es de miles. Sin esto, "9,696.00" se leería como 9,69.
    const ult = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
    return s.slice(0, ult).replace(/[.,]/g, '') + s[ult] + s.slice(ult + 1).replace(/[.,]/g, '');
  }
  const i = s.search(/[.,]/);                       // un solo separador decimal
  if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/[.,]/g, '');
  return s;
};
const aNumero = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return isNaN(n) ? NaN : n;
};

const compressImage = (file, maxDim=1200, quality=0.8) => new Promise((resolve) => {
  const rd = new FileReader();
  rd.onload = e => {
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          const s = Math.min(maxDim/w, maxDim/h);
          w = Math.round(w*s); h = Math.round(h*s);
        }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(c.toDataURL('image/jpeg', quality));
      } catch { resolve(e.target.result); } // fallback: original
    };
    img.onerror = () => resolve(e.target.result);
    img.src = e.target.result;
  };
  rd.onerror = () => resolve(null);
  rd.readAsDataURL(file);
});

const CATS = [
  {id:'plomeria',label:'Plomería'},{id:'electricidad',label:'Electricidad'},
  {id:'pintura',label:'Pintura / Acabados'},{id:'carpinteria',label:'Carpintería'},
  {id:'limpieza',label:'Limpieza Profunda'},{id:'electrodomesticos',label:'Electrodomésticos'},
  {id:'hvac',label:'A/C y Ventilación'},{id:'otro',label:'Otro'},
];
const PRIOS = [
  {id:'urgente',   label:'Urgente',    c:'#b83232'},
  {id:'normal',    label:'Normal',     c:'#c9963a'},
  {id:'programado',label:'Programado', c:'#2d6e4e'},
];
const TYPES = [
  {id:'reparacion', label:'Reparación'},
  {id:'preventivo', label:'Preventivo'},
];
const STATS = [
  {id:'pendiente', label:'Pendiente'},
  {id:'en_proceso',label:'En proceso'},
  {id:'completado',label:'Completado'},
];

/* ICONS */
function Ic({d,sz=20,col='currentColor',sw=1.8,ch}) {
  return (
    <svg width={sz} height={sz} viewBox="0 0 24 24" fill="none" stroke={col} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
      {d?<path d={d}/>:ch}
    </svg>
  );
}
const D = {
  tasks:   'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
  records: 'M18 20V10M12 20V4M6 20v-6',
  plus:    'M12 5v14M5 12h14',
  logout:  'M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9',
  edit:    'M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z',
  trash:   'M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2',
  check:   'M20 6L9 17l-5-5',
  send:    'M22 2L11 13M22 2L15 22l-4-9-9-4 20-7z',
  x:       'M18 6L6 18M6 6l12 12',
  search:  'M21 21l-4.35-4.35M17 11A6 6 0 115 11a6 6 0 0112 0z',
  dl:      'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3',
  uplus:   'M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M8.5 7a4 4 0 100 8 4 4 0 000-8zM20 8v6M23 11h-6',
  undo:    'M3 7v6h6M3.51 15A9 9 0 1021 12',
};

/* LOGIN */
function LoginScreen() {
  const { login, loginBiometric, hasBiometric } = useAuth();
  const [u, setU] = useState('');
  const [p, setP] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [biobusy, setBioBusy] = useState(false);
  const [keep, setKeep] = useState(() => localStorage.getItem('ps_keep') === '1');

  const saveKeep = () => {
    if (keep) localStorage.setItem('ps_keep','1');
    else localStorage.removeItem('ps_keep');
  };

  const submit = async e => {
    e.preventDefault(); setErr(''); setBusy(true);
    saveKeep();
    try { await login(u, p); }
    catch(e2) { setErr(e2.message); }
    finally { setBusy(false); }
  };

  const doBio = async () => {
    setErr(''); setBioBusy(true);
    saveKeep();
    try { await loginBiometric(); }
    catch(e2) { setErr(e2.message||'Error con la huella'); }
    finally { setBioBusy(false); }
  };

  return (
    <div className="login">
      <div className="login-grid"/>
      <div className="login-accent"/>
      <div className="login-body">
        <div className="login-eyebrow">Sistema de Mantenimiento</div>
        <img src="customcolor_text-logoname_transparent_background.png" alt="Porta Al Sole" className="login-logo"
          onError={e=>{e.target.style.display='none';document.querySelector('.login-logo-fb').style.display='block'}}/>
        <div className="login-logo-fb">Porta Al <span>Sole</span></div>
        <div className="login-tag">Condos · v2.0</div>
      </div>
      <div className="login-panel">
        <div className="lpanel-title">Acceso al sistema</div>
        {err&&<div className="login-err">{err}</div>}
        {hasBiometric()&&(
          <button className="login-btn-bio" onClick={doBio} disabled={biobusy}>
            {biobusy
              ? <span>Verificando...</span>
              : <><span style={{fontSize:22}}>&#x1F4F1;</span><span>Ingresar con huella dactilar</span></>
            }
          </button>
        )}
        <form onSubmit={submit}>
          {hasBiometric()&&<div style={{display:'flex',alignItems:'center',gap:10,margin:'14px 0',opacity:.35}}><div style={{flex:1,height:1,background:'rgba(201,150,58,.3)'}}/><span style={{fontSize:9,color:'rgba(201,150,58,.5)',letterSpacing:2,textTransform:'uppercase'}}>o</span><div style={{flex:1,height:1,background:'rgba(201,150,58,.3)'}}/></div>}
          <div className="lfield">
            <label>Usuario</label>
            <input value={u} onChange={e=>setU(e.target.value)} placeholder="nombre de usuario" autoCapitalize="none" autoComplete="username"/>
          </div>
          <div className="lfield">
            <label>Contraseña</label>
            <input type="password" value={p} onChange={e=>setP(e.target.value)} placeholder="••••••••" autoComplete="current-password"/>
          </div>
          <label style={{display:'flex',alignItems:'center',gap:8,margin:'2px 0 14px',cursor:'pointer',userSelect:'none'}}>
            <input type="checkbox" checked={keep} onChange={e=>setKeep(e.target.checked)}
              style={{width:16,height:16,accentColor:'#c9963a',cursor:'pointer',flexShrink:0}}/>
            <span style={{fontSize:12,color:'rgba(255,255,255,.55)'}}>Mantener sesión abierta</span>
          </label>
          <button type="submit" className="login-btn" disabled={busy||!u||!p}>
            {busy?'Verificando...':'Ingresar →'}
          </button>
        </form>
      </div>
    </div>
  );
}

/* NEW TASK MODAL */
function NewTaskModal({ onClose, onSaved, defaultUnitId, fotoInicial }) {
  const { authFetch } = useAuth();
  const [f, setF] = useState({unitId: defaultUnitId ?? 1,level:'N1',category:'plomeria',title:'',description:'',priority:'normal',type:'reparacion',status:'pendiente',assignee:'',dueDate: new Date().toISOString().split('T')[0]});
  const [busy, setBusy] = useState(false);
  const [fotos, setFotos] = useState(fotoInicial ? [fotoInicial] : []); // base64 ya comprimidas
  const [paso, setPaso] = useState('');     // texto de progreso al guardar
  const s = (k,v) => setF(prev=>({...prev,[k]:v}));

  // Sacar la foto desde la app evita que quede en la galería del teléfono:
  // va comprimida directo a la tarea, sin ocupar memoria del dispositivo.
  const MAX_FOTOS = 12;   // varias fotos comprimidas viven en memoria hasta guardar
  const [leyendo, setLeyendo] = useState('');
  const agregarFoto = async (file) => {
    if (!file) return;
    const data = await compressImage(file, 1200, 0.8);
    if (data) setFotos(prev=>[...prev, data]);
  };
  // Varias a la vez desde la galería: se comprimen de a una (en paralelo, un
  // teléfono con poca memoria puede cerrar la app) y se muestran a medida que
  // están listas.
  const agregarFotos = async (files) => {
    if (!files.length) return;
    const lugar = MAX_FOTOS - fotos.length;
    if (lugar <= 0) { alert(`Máximo ${MAX_FOTOS} fotos por tarea. Podés agregar más después, desde el detalle.`); return; }
    const aProcesar = files.slice(0, lugar);
    for (let i = 0; i < aProcesar.length; i++) {
      setLeyendo(aProcesar.length > 1 ? `${i+1} de ${aProcesar.length}` : '');
      const data = await compressImage(aProcesar[i], 1200, 0.8);
      if (data) setFotos(prev=>[...prev, data]);
    }
    setLeyendo('');
    if (files.length > lugar) alert(`Se agregaron ${lugar} de ${files.length}: el máximo es ${MAX_FOTOS} por tarea. Las demás podés agregarlas después, desde el detalle.`);
  };

  const save = async () => {
    if (!f.title.trim()) return;
    setBusy(true);
    const payload = {
      unitId: Number(f.unitId),
      level: f.level,
      category: f.category,
      title: f.title.trim(),
      description: f.description || '',
      priority: f.priority,
      type: f.type,
      status: f.status,
      assignee: f.assignee || '',
      dueDate: f.dueDate || new Date().toISOString().split('T')[0],
    };
    setPaso(fotos.length?'Creando tarea...':'');
    const r = await authFetch('/tasks',{method:'POST',body:JSON.stringify(payload)});
    if (!r.ok) {
      const err = await r.json().catch(()=>({error:'Error desconocido'}));
      alert('Error: ' + (err.error || r.status));
      setBusy(false); setPaso('');
      return;
    }

    // La tarea ya existe: subir las fotos una por una. Si alguna falla, la
    // tarea igual queda creada y la foto se puede reintentar desde el detalle.
    const tarea = await r.json().catch(()=>null);
    let fallidas = 0;
    if (tarea?.id && fotos.length) {
      for (let i=0; i<fotos.length; i++) {
        setPaso(`Subiendo foto ${i+1} de ${fotos.length}...`);
        const rf = await authFetch(`/tasks/${tarea.id}/photo?type=start`,
          {method:'POST',body:JSON.stringify({data:fotos[i]})});
        if (!rf.ok) fallidas++;
      }
    }
    if (fallidas) alert(`La tarea se creó, pero ${fallidas} foto(s) no se pudieron subir. Podés agregarlas desde el detalle de la tarea.`);
    setPaso('');
    setBusy(false);
    onSaved();
  };

  return (
    <div className="overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="modal">
        <div className="mhandle"/>
        <div className="mtitle">Nueva Tarea</div>

        {/* La cámara va primero: sacar la foto desde acá evita que quede
            ocupando memoria en la galería del teléfono. */}
        <div className="msec">
          <span className="mlbl">Fotos {fotos.length>0&&<span style={{color:'var(--gold)'}}>· {fotos.length}</span>}</span>
          {fotos.length>0&&(
            <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:5,marginBottom:7}}>
              {fotos.map((src,i)=>(
                <div key={i} style={{position:'relative'}}>
                  <img src={src} style={{width:'100%',aspectRatio:'1',objectFit:'cover',borderRadius:8,border:'1px solid var(--border)',display:'block'}}/>
                  <button onClick={()=>setFotos(prev=>prev.filter((_,k)=>k!==i))} disabled={busy}
                    style={{position:'absolute',top:-4,right:-4,width:20,height:20,borderRadius:'50%',
                      background:'rgba(184,50,50,.95)',border:'none',color:'#fff',fontSize:12,lineHeight:1,
                      cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>×</button>
                </div>
              ))}
            </div>
          )}
          <div style={{display:'flex',gap:7}}>
            <label style={{flex:2,display:'flex',alignItems:'center',justifyContent:'center',gap:7,
              padding:'12px 8px',borderRadius:10,border:'2px dashed var(--gold)',cursor:busy?'default':'pointer',
              background:'rgba(201,150,58,.07)',opacity:busy?.5:1}}>
              <span style={{fontSize:20,lineHeight:1}}>📷</span>
              <span style={{fontSize:12.5,fontWeight:800,color:'var(--gold)'}}>Tomar foto</span>
              <input type="file" accept="image/*" capture="environment" style={{display:'none'}} disabled={busy}
                onChange={e=>{ agregarFoto(e.target.files[0]); e.target.value=''; }}/>
            </label>
            <label style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',gap:5,
              padding:'12px 8px',borderRadius:10,border:'2px dashed var(--border)',cursor:busy?'default':'pointer',
              background:'var(--bg)',opacity:busy?.5:1}}>
              <span style={{fontSize:17,lineHeight:1}}>🖼️</span>
              <span style={{fontSize:11,fontWeight:700,color:'var(--muted)'}}>{leyendo?`Leyendo ${leyendo}...`:'Galería'}</span>
              <input type="file" accept="image/*" multiple style={{display:'none'}} disabled={busy||!!leyendo}
                onChange={e=>{ const fs=[...e.target.files]; e.target.value=''; agregarFotos(fs); }}/>
            </label>
          </div>
          <div style={{fontSize:9.5,color:'var(--muted)',marginTop:5,lineHeight:1.4}}>
            Sacando la foto desde acá no se guarda en el teléfono: va directo a la tarea.
          </div>
        </div>

        <div className="msec"><span className="mlbl">Unidad</span>
          <select className="minp msel" value={f.unitId} onChange={e=>s('unitId',e.target.value)}>
            {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
          </select></div>
        <div className="msec"><span className="mlbl">Nivel</span>
          <div className="cgrid">{['N1','N2','N3'].map(l=><button key={l} className={`cchip ${f.level===l?'csel':''}`} onClick={()=>s('level',l)}>{l}</button>)}</div></div>
        <div className="msec"><span className="mlbl">Categoría</span>
          <select className="minp msel" value={f.category} onChange={e=>s('category',e.target.value)}>
            {CATS.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}
          </select></div>
        <div className="msec"><span className="mlbl">Título</span>
          <input className="minp" value={f.title} onChange={e=>s('title',e.target.value)} placeholder="Describe el problema..."/></div>
        <div className="msec"><span className="mlbl">Descripción (opcional)</span>
          <input className="minp" value={f.description} onChange={e=>s('description',e.target.value)} placeholder="Detalles adicionales..."/></div>
        <div className="msec"><span className="mlbl">Prioridad</span>
          <div className="cgrid">{PRIOS.map(p=><button key={p.id} className={`cchip ${f.priority===p.id?'csel':''}`} onClick={()=>s('priority',p.id)}>{p.label}</button>)}</div></div>
        <div className="msec"><span className="mlbl">Tipo</span>
          <div className="cgrid">{TYPES.map(t=><button key={t.id} className={`cchip ${f.type===t.id?'csel':''}`} onClick={()=>s('type',t.id)}>{t.label}</button>)}</div></div>
        <div className="msec"><span className="mlbl">Asignado a (opcional)</span>
          <input className="minp" value={f.assignee} onChange={e=>s('assignee',e.target.value)} placeholder="Nombre del responsable"/></div>
        <div className="msec"><span className="mlbl">Fecha límite (opcional)</span>
          <input className="minp" type="date" value={f.dueDate} onChange={e=>s('dueDate',e.target.value)}/></div>
        <div className="macts">
          <button className="mcancel" onClick={onClose}>Cancelar</button>
          <button className="msave" onClick={save} disabled={busy||!f.title.trim()}>
            {busy ? (paso || 'Guardando...') : (fotos.length ? `Crear con ${fotos.length} foto${fotos.length!==1?'s':''}` : 'Crear Tarea')}
          </button>
        </div>
      </div>
    </div>
  );
}

/* TASK DETAIL MODAL */
function TaskDetailModal({ task, onClose, onUpdated }) {
  const { authFetch, user } = useAuth();
  const [t, setT] = useState(task);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [editTitle, setEditTitle] = useState(null); // null = no editando; string = valor en edición
  const [lightbox, setLightbox] = useState(null);
  const [photoUploading, setPhotoUploading] = useState(null); // 'start' | 'complete' | null
  const [uploadProg, setUploadProg] = useState('');               // "3 de 8" mientras sube varias
  const [notePhoto, setNotePhoto] = useState(null); // base64 photo attached to note
  const [notePhotoUploading, setNotePhotoUploading] = useState(false);

  const upd = async updates => {
    setBusy(true);
    const r = await authFetch(`/tasks/${t.id}`,{method:'PATCH',body:JSON.stringify(updates)});
    if (r.ok) setT(await r.json());
    setBusy(false);
  };

  const addNote = async () => {
    if (!note.trim() && !notePhoto) return;
    setBusy(true);
    let photoUrl = null;
    if (notePhoto) {
      setNotePhotoUploading(true);
      const r = await authFetch(`/tasks/${t.id}/photo?type=note_${Date.now()}`,{method:'POST',body:JSON.stringify({data:notePhoto})});
      if (r.ok) { const d = await r.json(); photoUrl = notePhoto; } // use base64 as fallback
      setNotePhotoUploading(false);
    }
    const noteText = [note.trim(), photoUrl?`[foto adjunta]`:null].filter(Boolean).join(' ');
    const r = await authFetch(`/tasks/${t.id}/notes`,{method:'POST',body:JSON.stringify({note:noteText,user:user.displayName||user.username,photo:photoUrl})});
    if (r.ok) {
      const updated = await r.json();
      // Inject photo into last history entry locally if backend doesn't support it
      if (photoUrl && updated.history) {
        updated.history[updated.history.length-1].photo = notePhoto;
      }
      setT(updated);
      setNote('');
      setNotePhoto(null);
    }
    setBusy(false);
  };

  const del = async () => {
    if (!confirm('Eliminar esta tarea?')) return;
    await authFetch(`/tasks/${t.id}`,{method:'DELETE'});
    onUpdated();
  };

  const pc = pColor(t.priority);

  const statusColors = {pendiente:['#8b7355','rgba(139,115,85,.12)','rgba(139,115,85,.3)'],en_proceso:['var(--gold)','rgba(201,150,58,.12)','rgba(201,150,58,.3)'],completado:['var(--done)','rgba(45,110,78,.1)','rgba(45,110,78,.3)']};
  const [sc,sbg,sborder] = statusColors[t.status]||statusColors.pendiente;

  return (
    <div className="dm-overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="dm-sheet">
        <div className="dm-handle"/>

        {/* HERO */}
        <div className="dm-hero">
          <div className="dm-hero-top">
            <div className="dm-crumb">
              <span style={{color:'var(--gold)'}}>{uname(t.unitId)}</span>
              <span className="dm-crumb-sep">›</span>
              <span>{t.level}</span>
              {t.category&&<><span className="dm-crumb-sep">›</span><span style={{textTransform:'capitalize'}}>{t.category}</span></>}
            </div>
            <button className="dm-close" onClick={onClose}><Ic d={D.x} sz={13}/></button>
          </div>
          {editTitle===null?(
            <div className="dm-title" onClick={()=>setEditTitle(t.title)} style={{cursor:'pointer'}} title="Tocar para editar el título">
              {t.title} <span style={{fontSize:12,color:'var(--muted)'}}>✎</span>
            </div>
          ):(
            <div style={{display:'flex',gap:6,alignItems:'center',marginBottom:4}}>
              <input className="minp" value={editTitle} onChange={e=>setEditTitle(e.target.value)} autoFocus
                onKeyDown={e=>{if(e.key==='Enter'&&editTitle.trim()){upd({title:editTitle.trim()});setEditTitle(null);}if(e.key==='Escape')setEditTitle(null);}}
                style={{flex:1,fontSize:14,fontWeight:700}}/>
              <button onClick={()=>{if(editTitle.trim()){upd({title:editTitle.trim()});setEditTitle(null);}}} disabled={busy||!editTitle.trim()}
                style={{background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:8,padding:'8px 12px',fontSize:11,fontWeight:800,cursor:'pointer',flexShrink:0}}>✓</button>
              <button onClick={()=>setEditTitle(null)}
                style={{background:'var(--bg)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:8,padding:'8px 10px',fontSize:11,fontWeight:700,cursor:'pointer',flexShrink:0}}>×</button>
            </div>
          )}
          {t.description&&<div className="dm-desc">{t.description}</div>}
          <div className="dm-badges">
            <div className="dm-badge" style={{color:sc,background:sbg,borderColor:sborder}}>
              {t.status==='completado'?'✓ ':t.status==='en_proceso'?'⟳ ':'○ '}{STATS.find(s=>s.id===t.status)?.label}
            </div>
            <div className="dm-badge" style={{color:pc,background:`${pc}14`,borderColor:`${pc}40`}}>
              {PRIOS.find(p=>p.id===t.priority)?.label}
            </div>
            {t.assignee&&<div className="dm-badge" style={{color:'rgba(255,255,255,.5)',background:'rgba(255,255,255,.06)',borderColor:'rgba(255,255,255,.1)'}}>
              👤 {t.assignee}
            </div>}
            {t.dueDate&&<div className="dm-badge" style={{color:'rgba(255,255,255,.4)',background:'rgba(255,255,255,.05)',borderColor:'rgba(255,255,255,.08)'}}>
              📅 {t.dueDate}
            </div>}
          </div>
        </div>

        {/* BODY */}
        <div className="dm-body">

          {/* ESTADO */}
          <div className="dm-section">
            <div className="dm-section-title">Estado</div>
            <div className="dm-chips">
              {STATS.map(s=><button key={s.id} className={`dm-chip ${t.status===s.id?'dm-sel':''}`} onClick={()=>upd({status:s.id})}>{s.label}</button>)}
            </div>
          </div>

          {/* PRIORIDAD */}
          <div className="dm-section">
            <div className="dm-section-title">Prioridad</div>
            <div className="dm-chips">
              {PRIOS.map(p=><button key={p.id} className={`dm-chip ${t.priority===p.id?'dm-sel':''}`} onClick={()=>upd({priority:p.id})}>{p.label}</button>)}
            </div>
          </div>

          {/* HISTORIAL */}
          <div className="dm-section">
            <div className="dm-section-title">Historial</div>
            <div className="dm-timeline">
              {(t.history||[]).map((h,i)=>(
                <div key={i} className="dm-titem">
                  <div className="dm-tdot"><Ic d={D.check} sz={12} col="var(--gold)" sw={2.5}/></div>
                  <div className="dm-ttext">
                    <div className="dm-taction">{(h.action||'').replace(' [foto adjunta]','')}</div>
                    {h.photo&&<img src={h.photo} onClick={()=>setLightbox(h.photo)} style={{width:'100%',maxHeight:140,objectFit:'cover',borderRadius:8,marginTop:5,cursor:'zoom-in'}}/>}
                    <div className="dm-tmeta">
                      <span className="dm-tdate">{h.date}</span>
                      <span className="dm-tuser">{h.user}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {notePhoto&&(
              <div style={{position:'relative',marginBottom:6}}>
                <img src={notePhoto} style={{width:'100%',maxHeight:120,objectFit:'cover',borderRadius:8}}/>
                <button onClick={()=>setNotePhoto(null)} style={{position:'absolute',top:4,right:4,background:'rgba(0,0,0,.6)',border:'none',color:'#fff',width:22,height:22,borderRadius:'50%',fontSize:12,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>×</button>
              </div>
            )}
            <div className="dm-note-wrap">
              <input className="dm-note-inp" value={note} onChange={e=>setNote(e.target.value)} placeholder="Agregar nota..." onKeyDown={e=>e.key==='Enter'&&addNote()}/>
              <label style={{display:'flex',alignItems:'center',justifyContent:'center',width:34,height:34,cursor:'pointer',color:'var(--muted)',flexShrink:0}}>
                <span style={{fontSize:16}}>&#128247;</span>
                <input type="file" accept="image/*" style={{display:'none'}} onChange={async e=>{
                  const file=e.target.files[0]; if(!file) return;
                  const data = await compressImage(file);
                  if (data) setNotePhoto(data);
                }}/>
              </label>
              <button className="dm-note-btn" onClick={addNote} disabled={(!note.trim()&&!notePhoto)||busy}>
                {busy?<div className="spinner" style={{width:12,height:12,borderWidth:2,margin:0}}/>:<Ic d={D.send} sz={13}/>}
              </button>
            </div>
          </div>

          {/* FOTOS */}
          <div className="dm-section">
            <div className="dm-section-title">Fotos</div>
            {[['start','📷','Inicio'],['complete','✓','Final']].map(([type,icon,lbl])=>{
              const uploading  = photoUploading===type;
              const arrField   = type==='start' ? 'photosStart' : 'photosComplete';
              const photos     = (t[arrField] && t[arrField].length > 0)
                ? t[arrField]
                : (type==='start' ? (t.photoStart ? [t.photoStart] : []) : (t.photoComplete ? [t.photoComplete] : []));

              // Varias fotos a la vez: se suben de a una, EN FILA. El servidor lee la
              // lista de fotos de la tarea, le agrega la nueva y la guarda; si dos
              // subidas corrieran juntas, la segunda pisaría a la primera y una foto
              // se perdería sin ningún aviso.
              const uploadPhotos = async files => {
                if (photoUploading || !files.length) return;
                setPhotoUploading(type);
                let fallidas = 0;
                try {
                  for (let i = 0; i < files.length; i++) {
                    setUploadProg(files.length > 1 ? `${i+1} de ${files.length}` : '');
                    try {
                      const data = await compressImage(files[i]);
                      if (!data) { fallidas++; continue; }
                      const r = await authFetch(`/tasks/${t.id}/photo?type=${type}`,{method:'POST',body:JSON.stringify({data})});
                      if (r.ok) setT(await r.json());
                      else fallidas++;
                    } catch { fallidas++; }
                  }
                } finally {
                  setPhotoUploading(null);
                  setUploadProg('');
                }
                if (fallidas) alert(`${fallidas} de ${files.length} foto${files.length!==1?'s':''} no se pudieron subir. Probá agregarlas de nuevo.`);
              };

              const deletePhoto = async (idx) => {
                const newArr = photos.filter((_,i)=>i!==idx);
                const patch = {
                  [arrField]: newArr,
                  ...(type==='start'    ? {photoStart:    newArr[0]||null} : {}),
                  ...(type==='complete' ? {photoComplete: newArr[0]||null} : {}),
                };
                const r = await authFetch(`/tasks/${t.id}`,{method:'PATCH',body:JSON.stringify(patch)});
                if (r.ok) setT(await r.json());
                else setT(prev=>({...prev,...patch}));
              };

              return (
                <div key={type} style={{marginBottom:14}}>
                  <div style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:1,fontWeight:800,marginBottom:7,display:'flex',alignItems:'center',gap:6}}>
                    {icon} {lbl}
                    {photos.length>0&&<span style={{fontWeight:400,letterSpacing:0}}>· {photos.length} foto{photos.length!==1?'s':''}</span>}
                  </div>
                  {photos.length>0&&(
                    <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:6,marginBottom:7}}>
                      {photos.map((src,idx)=>(
                        <div key={idx} style={{position:'relative',borderRadius:10,overflow:'hidden',border:'1px solid var(--border)',background:'var(--surface)'}}>
                          <img src={src} onClick={()=>setLightbox(src)}
                            style={{width:'100%',aspectRatio:'1',objectFit:'cover',display:'block',cursor:'zoom-in'}}/>
                          <button onClick={e=>{e.stopPropagation();deletePhoto(idx);}}
                            style={{position:'absolute',top:4,right:4,width:22,height:22,borderRadius:'50%',
                              background:'rgba(184,50,50,.9)',border:'none',color:'#fff',fontSize:15,
                              display:'flex',alignItems:'center',justifyContent:'center',
                              cursor:'pointer',fontWeight:700,lineHeight:1,zIndex:10}}>×</button>
                        </div>
                      ))}
                    </div>
                  )}
                  <label style={{display:'flex',alignItems:'center',justifyContent:'center',gap:6,padding:'9px',
                    borderRadius:10,border:'1.5px dashed var(--border)',cursor:uploading?'default':'pointer',
                    background:'transparent',opacity:uploading?0.5:1}}>
                    {uploading
                      ? <><div className="spinner" style={{width:14,height:14,borderWidth:2,margin:0}}/><span style={{fontSize:11,color:'var(--muted)'}}>Subiendo{uploadProg?` ${uploadProg}`:''}...</span></>
                      : <><span style={{fontSize:18,opacity:.4,lineHeight:1}}>+</span><span style={{fontSize:11,color:'var(--muted)',fontWeight:600}}>Agregar fotos</span></>
                    }
                    <input type="file" accept="image/*" multiple style={{display:'none'}} disabled={!!uploading}
                      onChange={e=>{ const fs=[...e.target.files]; e.target.value=''; if(fs.length) uploadPhotos(fs); }}/>
                  </label>
                </div>
              );
            })}
          </div>

          {/* DELETE */}
          <button className="dm-del" onClick={del}>
            <Ic d={D.trash} sz={13} col="var(--urgent)"/> Eliminar esta tarea
          </button>

        </div>
      </div>

      {lightbox&&(
        <div onClick={()=>setLightbox(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,.93)',zIndex:200,display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <img src={lightbox} style={{maxWidth:'100%',maxHeight:'90vh',borderRadius:12,objectFit:'contain'}}/>
          <button onClick={()=>setLightbox(null)} style={{position:'absolute',top:16,right:16,background:'rgba(255,255,255,.1)',border:'1px solid rgba(255,255,255,.15)',color:'#fff',width:36,height:36,borderRadius:50,fontSize:20,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>×</button>
        </div>
      )}
    </div>
  );
}

/* BIO REGISTER BUTTON */
function BioRegisterBtn() {
  const { registerBiometric, hasBiometric } = useAuth();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(hasBiometric());

  const reg = async () => {
    setBusy(true);
    try {
      await registerBiometric();
      setDone(true);
      alert('¡Huella registrada! La próxima vez podés ingresar sin contraseña.');
    } catch(e) {
      alert('Error: ' + (e.message||'No se pudo registrar la huella'));
    }
    setBusy(false);
  };

  if (!window.PublicKeyCredential) return null;

  return (
    <button
      className="hbtn"
      onClick={reg}
      disabled={busy}
      title={done ? 'Huella registrada' : 'Registrar huella dactilar'}
      style={done ? {color:'var(--done)',borderColor:'rgba(45,110,78,.3)'} : {}}
    >
      {busy ? <div className="spinner" style={{width:12,height:12,borderWidth:2,margin:0}}/> : <span style={{fontSize:14}}>{done?'🔒':'☝'}</span>}
    </button>
  );
}

/* TASKS SCREEN */
function TasksScreen({ isDark, onThemeToggle }) {
  const { user, authFetch, logout, tasks:allTasks, tasksFetching, fetchTasks, reloadTasks, setTasks } = useAuth();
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

  useEffect(() => { fetchTasks(); }, []);

  const load = useCallback(() => { reloadTasks(); }, [reloadTasks]);

  const filtered = tasks.filter(t => {
    if (t.status === 'completado') return false;
    if (statusF !== 'all' && t.status !== statusF) return false;
    if (prioF   !== 'all' && t.priority !== prioF)  return false;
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

    const blob = new Blob([html], {type:'text/html'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `archivo-tareas-${monthLabel.replace(/\s/g,'-')}.html`;
    a.click();
    setArchiveBusy(false);
    setShowArchivePicker(false);
  };

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      <div className="tasks-hd">
        <div className="tasks-topbar">
          <div style={{display:'flex',alignItems:'center',gap:8}}>
            <img src="customcolor_text-logoname_transparent_background.png" alt="Porta Al Sole" className="tasks-logo"
              onError={e=>{e.target.style.display='none';document.querySelector('.tasks-logo-fb').style.display='block'}}/>
            <div className="tasks-logo-fb">Porta Al Sole</div>
          </div>
          <div className="tasks-user">
            <span>{user.displayName||user.username}</span>
            {isAdmin&&<button className="hbtn hbtn-g" onClick={exportCSV}><Ic d={D.dl} sz={14}/></button>}
            {isAdmin&&<button className="hbtn hbtn-g" title="Archivo mensual con fotos" onClick={()=>setShowArchivePicker(true)} style={{fontSize:13}}>📦</button>}
            <button className="hbtn hbtn-g" title="Estadísticas de mantenimiento" onClick={()=>setShowStats(true)} style={{fontSize:13}}>📊</button>
            <button className="hbtn" onClick={onThemeToggle} title="Cambiar tema" style={{fontSize:15}}>{isDark?'☀':'🌙'}</button>
            <button className="hbtn" onClick={logout}><Ic d={D.logout} sz={14}/></button>
          </div>
        </div>
        <div className="stats-row">
          {[
            {lbl:'Urgente',  val:counts.urgente,    cls:'sc-u'},
            {lbl:'Pendiente',val:counts.pendiente,  cls:'sc-p'},
            {lbl:'Proceso',  val:counts.en_proceso, cls:'sc-e'},
            {lbl:'Listas',   val:counts.completado, cls:'sc-d'},
          ].map(s=>(
            <div key={s.lbl} className={`scell ${s.cls}`}>
              <div className="snum">{s.val}</div>
              <div className="slbl">{s.lbl}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="page">
        <div className="search-bar">
          <div className="search-wrap">
            <Ic d={D.search} sz={15} col="var(--muted)"/>
            <input className="sinput" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar tareas, unidades, asignados..."/>
            {search&&<button className="sclear" onClick={()=>setSearch('')}><Ic d={D.x} sz={13}/></button>}
          </div>
        </div>

        <div className="filters">
          <div className="frow">
            <span className="flbl">Estado</span>
            {[['all','Todos'],['pendiente','Pend.'],['en_proceso','Proceso']].map(([id,lbl])=>(
              <button key={id} className={`fchip ${statusF===id?'on':''}`} onClick={()=>setStatusF(id)}>{lbl}</button>
            ))}
            <div className="fsep"/>
            <span className="flbl">Prior.</span>
            {[['all','·'],['urgente','U'],['normal','N'],['programado','P']].map(([id,lbl])=>(
              <button key={id} className={`fchip ${prioF===id?(id==='all'?'on':id==='urgente'?'on-u':id==='normal'?'on-n':'on-p'):''}`} onClick={()=>setPrioF(id)}>{lbl}</button>
            ))}
          </div>
          {assignees.length>0&&<div className="frow" style={{marginTop:4}}>
            <span className="flbl">&#128100;</span>
            <select value={assigneeF} onChange={e=>setAssigneeF(e.target.value)}
              style={{background:'var(--surface)',border:'1.5px solid',borderColor:assigneeF!=='all'?'var(--gold)':'var(--border)',borderRadius:8,padding:'4px 10px',fontSize:11,fontWeight:700,color:assigneeF!=='all'?'var(--gold)':'var(--muted)',cursor:'pointer',outline:'none'}}>
              <option value="all">Todos</option>
              {assignees.map(a=><option key={a} value={a}>{a}</option>)}
            </select>
          </div>}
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

        <div className="rcount">{filtered.length} tarea{filtered.length!==1?'s':''} activa{filtered.length!==1?'s':''}</div>

        {loading ? <div className="spinner"/> : filtered.length===0 ? (
          search ? (
            <div className="empty">
              <div className="empty-icon"><Ic d={D.check} sz={22} col="var(--done)"/></div>
              <div className="empty-t">Sin resultados</div>
              <div className="empty-s">{`No hay tareas que coincidan con "${search}"`}</div>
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
          <div className="tlist">
            {filtered.map(task=>{
              const pc = pColor(task.priority);
              const od = task.dueDate&&new Date(task.dueDate)<new Date()&&task.status!=='completado';
              return (
                <div key={task.id} className={`tcard ${task.status==='completado'?'tdone':''}`}>
                  <div className="tbar" style={{background:pc}}/>
                  <div className="tbody" onClick={()=>setSel(task)}>
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:4}}>
                      <div className="tcrumb">
                        <span className="tcrumb-u" style={{color:pc}}>{uname(task.unitId)}</span>
                        <span className="tchev">›</span>
                        <span>{task.level}</span>
                        {task.category&&<><span className="tchev">›</span><span style={{textTransform:'capitalize'}}>{task.category}</span></>}
                      </div>
                      <span className="tprio" style={{color:pc}}>{PRIOS.find(p=>p.id===task.priority)?.label}</span>
                    </div>
                    <div className={`ttitle ${task.status==='completado'?'struck':''}`}>{task.title}</div>
                    {task.description&&<div className="tdesc">{task.description}</div>}
                    <div className="tmeta">
                      {task.assignee&&<span className="mchip">👤 {task.assignee}</span>}
                      {od&&<span className="mchip mchip-od">⚠ Vencida</span>}
                      {task.dueDate&&!od&&<span className="mchip">📅 {task.dueDate}</span>}
                      {task.photoStart&&<span className="mchip mchip-ph">📷</span>}
                      <span style={{flex:1}}/>
                      <span className={`sbadge sb-${task.status}`}>{STATS.find(s=>s.id===task.status)?.label}</span>
                    </div>
                  </div>
                  <div className="tactions">
                    <button className="tact" onClick={e=>{e.stopPropagation();toggleDone(task);}}>
                      {task.status==='completado'
                        ? <Ic d={D.undo} sz={13} col="var(--done)"/>
                        : <Ic d={D.check} sz={15} col="var(--done)" sw={2.5}/>}
                    </button>
                    <button className="tact" onClick={e=>{e.stopPropagation();delTask(task);}}>
                      <Ic d={D.trash} sz={13} col="var(--urgent)"/>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Atajo de cámara: abre la cámara y de ahí al formulario con la foto
          ya cargada. Evita que la foto quede ocupando la galería del teléfono. */}
      <label className="fab" style={{right:'auto',left:16,paddingLeft:14,paddingRight:14,cursor:'pointer'}}
        title="Foto rápida">
        <span style={{fontSize:16,lineHeight:1}}>📷</span> Foto
        <input type="file" accept="image/*" capture="environment" style={{display:'none'}}
          onChange={async e=>{
            const file = e.target.files[0]; e.target.value='';
            if (!file) return;
            const data = await compressImage(file, 1200, 0.8);
            if (data) { setFotoInicial(data); setShowNew(true); }
          }}/>
      </label>

      <button className="fab" onClick={()=>{setFotoInicial(null);setShowNew(true);}}>
        <Ic d={D.plus} sz={16}/> Nueva tarea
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
    </div>
  );
}

/* UNITS SCREEN */
function UnitsScreen() {
  const { user, authFetch, tasks:allTasks, fetchTasks, setTasks, reservations, setReservations, saveReservations, setCancellations, saveCancellations, maintTemplates, fetchMaintTemplates, saveMaintTemplate, deleteMaintTemplate } = useAuth();
  const tasks = allTasks || [];
  const loading = allTasks === null;
  const isAdmin = user?.username === 'admin';
  const [tplForm, setTplForm] = useState(null);   // plantilla en edición/creación
  const [tplBusy, setTplBusy] = useState('');
  const [selU,      setSelU]      = useState(UNIT_IDS[0]);
  const [lvl,       setLvl]       = useState('all');
  const [editT,     setEditT]     = useState(null);
  const [search,    setSearch]    = useState('');
  const [showDone,  setShowDone]  = useState(false);
  const [showNew,   setShowNew]   = useState(false);
  const [uTab,      setUTab]      = useState('tasks'); // 'tasks' | 'photos' | 'availability'
  // Accesos (PIN de puerta y wifi). El backend solo los devuelve a quien
  // corresponde: si no hay permiso, responde 404 y la sección no se muestra.
  const [accesos,   setAccesos]   = useState(null);   // null cargando · false sin permiso
  const [accForm,   setAccForm]   = useState(null);
  const [accBusy,   setAccBusy]   = useState(false);
  const [verClaves, setVerClaves] = useState(false);
  const [lightbox,  setLightbox]  = useState(null);

  useEffect(()=>{ fetchTasks(); fetchMaintTemplates(); },[]);

  useEffect(()=>{ (async()=>{
    try {
      const r = await authFetch('/unit-access');
      if (r.status===404 || r.status===403) { setAccesos(false); return; }
      setAccesos(r.ok ? await r.json() : []);
    } catch { setAccesos(false); }
  })(); },[authFetch]);

  const accesoDe = uid => (Array.isArray(accesos)?accesos:[]).find(a=>a.unitId===uid) || null;

  const guardarAcceso = async () => {
    if (!accForm) return;
    setAccBusy(true);
    const r = await authFetch(`/unit-access/${accForm.unitId}`,{method:'PUT',body:JSON.stringify({
      doorPin:  String(accForm.doorPin||''),
      wifiName: String(accForm.wifiName||''),
      wifiPass: String(accForm.wifiPass||''),
      notes:    String(accForm.notes||''),
    })});
    setAccBusy(false);
    if (r.ok) {
      const upd = await r.json();
      setAccesos(prev=>{
        const base = Array.isArray(prev)?prev:[];
        return base.some(a=>a.unitId===upd.unitId)
          ? base.map(a=>a.unitId===upd.unitId?upd:a)
          : [...base, upd];
      });
      setAccForm(null);
    } else alert('No se pudieron guardar los accesos.');
  };
  const reloadTasks = useCallback(()=>{ fetchTasks(true); },[fetchTasks]);

  const getAlert = uid => {
    const ut=tasks.filter(t=>t.unitId===uid&&t.status!=='completado');
    if(ut.some(t=>t.priority==='urgente')) return 'urgent';
    if(ut.length>0) return 'active';
    return 'ok';
  };

  const unidadesBuscadas = search.trim()
    ? UNIT_IDS.filter(uid => uname(uid).toLowerCase().includes(search.toLowerCase()) ||
        tasks.some(t=>t.unitId===uid&&(t.title||'').toLowerCase().includes(search.toLowerCase())))
    : UNIT_IDS;
  // Las unidades vendidas van al final de la lista
  const filteredUnits = [...unidadesBuscadas.filter(u=>!vendidaHoy(u)), ...unidadesBuscadas.filter(u=>vendidaHoy(u))];

  const unitActive = tasks.filter(t=>t.unitId===selU&&t.status!=='completado'&&(lvl==='all'||t.level===lvl));
  const unitDone   = tasks.filter(t=>t.unitId===selU&&t.status==='completado'&&(lvl==='all'||t.level===lvl));

  // Category summary for header
  const catCounts = unitActive.reduce((acc,t)=>{
    const c=t.category||'otro'; acc[c]=(acc[c]||0)+1; return acc;
  },{});

  const toggleDone = task => {
    const ns=task.status==='completado'?'pendiente':'completado';
    setTasks(prev=>(prev||[]).map(t=>t.id===task.id?{...t,status:ns}:t));
    authFetch(`/tasks/${task.id}`,{method:'PATCH',body:JSON.stringify({status:ns})});
  };
  const delTask = task => {
    if(!confirm('Eliminar tarea?')) return;
    setTasks(prev=>(prev||[]).filter(t=>t.id!==task.id));
    authFetch(`/tasks/${task.id}`,{method:'DELETE'});
  };

  // Informe financiero de la unidad: ingresos mes a mes + reservas futuras (para venta/inversores)
  // Investor/buyer-facing revenue report for a single unit (English)
  const exportUnitIncomePDF = async () => {
    const name = uname(selU);
    const today = new Date(); today.setHours(0,0,0,0);
    const todayLbl = new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
    const money = n => '$'+Math.round(n).toLocaleString('en-US');
    const parseInc = v => parseFloat(String(v??'').replace(/[^0-9.\-]/g,''))||0;
    const nightsOf = r => Math.max(1,Math.round((r.checkOut-r.checkIn)/86400000));
    const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

    // Owner blocks generate no revenue: excluded from this investor-facing report.
    const resU = reservations.filter(r=>r.unitId===selU && !r.isOwner);
    if (resU.length===0) { alert('This unit has no reservations on record.'); return; }

    // Sync dialogs first (they keep the click gesture alive)
    const withExpenses = confirm('Include this unit\u2019s EXPENSES in the report?\n\nOK = revenue, expenses and net income\nCancel = revenue only');

    // Open the window BEFORE any await, or the browser blocks it
    const w = window.open('','_blank');
    if (!w) { alert('Your browser blocked the pop-up. Allow pop-ups for this site and try again.'); return; }
    w.document.write('<html><body style="font-family:Georgia,serif;background:#fdf8f0;color:#8b7355;padding:40px;text-align:center">Generating report\u2026</body></html>');

    let expU = [];
    if (withExpenses) {
      try {
        const r = await authFetch('/expenses');
        if (r.ok) {
          const rows = await r.json();
          expU = rows.filter(x=>x.unit_id===selU).map(x=>({
            amount:Number(x.amount)||0,   // si llegara como texto, las sumas concatenarían en vez de sumar
            date:String(x.date).slice(0,10),
            concept:x.concept||'', category:x.category||''
          }));
        }
      } catch(e) {}
    }

    // Clasificar cada gasto en un rubro legible para un inversor (en inglés).
    // El proveedor está al inicio del concepto: "N.V. Elmar · Pago Servicio..."
    const expLine = e => {
      const c = String(e.concept||'').toLowerCase();
      if (/condominio|condominium/.test(c)) return 'Condominium fees';
      if (/elmar|el[ée]ctric|electric/.test(c)) return 'Electricity';
      if (/energiebedrijf|\(web\)|water/.test(c)) return 'Water';
      if (/\bgas\b|gas supply/.test(c)) return 'Gas';
      if (/limpieza|lavander|cleaning|laundry/.test(c)) return 'Cleaning & laundry';
      if (/internet|wifi|cable|setar/.test(c)) return 'Internet & TV';
      return 'Maintenance, repairs & other';
    };
    const LINE_ORDER = ['Condominium fees','Electricity','Water','Gas','Internet & TV','Cleaning & laundry','Maintenance, repairs & other'];
    // Condominio: cuota FIJA mensual, no se toma de los pagos registrados (que llegan con
    // atrasos y distorsionan el mes). Se calcula por meses transcurridos desde el arranque.
    const CONDO_MONTHLY = 673.17;
    const CONDO_START_Y = 2024, CONDO_START_M = 9; // octubre 2024
    const condoMonths = y => {
      if (y < CONDO_START_Y || y > today.getFullYear()) return 0;
      const first = (y===CONDO_START_Y) ? CONDO_START_M : 0;
      let last  = (y===today.getFullYear()) ? today.getMonth() : 11;
      // Unidad vendida: el condominio termina con el mes de la venta (el siguiente lo paga el nuevo dueño)
      const vend = UNIDADES_VENDIDAS[selU];
      if (vend) { const vy = +vend.slice(0,4), vm = +vend.slice(5,7)-1; if (y>vy) return 0; if (y===vy) last = Math.min(last, vm); }
      return Math.max(0, last - first + 1);
    };
    const condoOf = y => condoMonths(y) * CONDO_MONTHLY;
    // El capital del préstamo no es gasto operativo; el condominio se calcula aparte
    const expOp = expU.filter(e=>e.category!=='préstamo' && !esNoOperativa(e) && !esCondoHOA(e));

    // Revenue matrix: month x year (revenue booked to the checkout month)
    const incYears = [...new Set(resU.map(r=>r.checkOut.getFullYear()))];
    const expYears = [...new Set(expOp.map(x=>parseInt(x.date.slice(0,4))))];
    const years = [...new Set([...incYears, ...(withExpenses?expYears:[])])].sort();
    const cell = {};
    resU.forEach(r=>{
      const k = `${r.checkOut.getFullYear()}-${r.checkOut.getMonth()}`;
      if(!cell[k]) cell[k]={inc:0,nights:0,n:0,fut:0,futNights:0};
      const fut = r.checkIn > today; // la estadía todavía no empezó → ingreso no recibido
      if (fut) { cell[k].fut += parseInc(r.income); cell[k].futNights += nightsOf(r); }
      else     { cell[k].inc += parseInc(r.income); cell[k].nights  += nightsOf(r); cell[k].n++; }
    });
    const yearTotal  = y => MONTHS.reduce((s,_,m)=>s+((cell[`${y}-${m}`]||{}).inc||0),0);
    const yearFut    = y => MONTHS.reduce((s,_,m)=>s+((cell[`${y}-${m}`]||{}).fut||0),0);
    const yearNights = y => MONTHS.reduce((s,_,m)=>s+((cell[`${y}-${m}`]||{}).nights||0),0);

    // Expense matrix: line item x year
    const gcell = {}; // `${line}|${y}` → total
    expOp.forEach(x=>{
      const y = parseInt(x.date.slice(0,4));
      const k = `${expLine(x)}|${y}`;
      gcell[k] = (gcell[k]||0) + x.amount;
    });
    // Condominio calculado (cuota fija × meses transcurridos)
    years.forEach(y=>{ const c = condoOf(y); if (c) gcell[`Condominium fees|${y}`] = c; });
    const yearExp = y => LINE_ORDER.reduce((s,l)=>s+(gcell[`${l}|${y}`]||0),0);
    const linesUsed = LINE_ORDER.filter(l=>years.some(y=>gcell[`${l}|${y}`]));

    // Occupancy: nights sold / days elapsed in that year (full year for past years)
    const daysInYear = y => ((y%4===0&&y%100!==0)||y%400===0) ? 366 : 365;
    const vendFin = UNIDADES_VENDIDAS[selU] ? new Date(UNIDADES_VENDIDAS[selU]+'T00:00:00') : null;
    const daysElapsed = y => {
      if (vendFin) {   // unidad vendida: los días cuentan hasta la venta
        if (y > vendFin.getFullYear()) return 0;
        if (y === vendFin.getFullYear()) return Math.round((vendFin - new Date(y,0,1))/86400000) + 1;
      }
      if (y < today.getFullYear()) return daysInYear(y);
      if (y > today.getFullYear()) return 0;
      return Math.round((today - new Date(y,0,1))/86400000) + 1;
    };
    const occOf = y => { const d = daysElapsed(y); return d ? (yearNights(y)/d)*100 : 0; };

    // Current-year KPIs
    const yNow = today.getFullYear();
    const totNow = yearTotal(yNow);
    const nightsNow = yearNights(yNow);
    const adr = nightsNow ? totNow/nightsNow : 0;
    const occNow = occOf(yNow);

    // Forward bookings
    // Forward bookings: estadías que aún no comenzaron (mismo criterio que las celdas verdes)
    const future = resU.filter(r=>r.checkIn>today).sort((a,b)=>a.checkIn-b.checkIn);
    const futTotal = future.reduce((s,r)=>s+parseInc(r.income),0);
    const futNights = future.reduce((s,r)=>s+nightsOf(r),0);
    const fmtD = d => d.toLocaleDateString('en-US',{day:'2-digit',month:'short',year:'numeric'});

    // Cada columna dice qué período cubre (nada de asteriscos ambiguos)
    const subLbl = txt => `<br/><span style="font-size:7.5px;font-weight:400;letter-spacing:.3px;color:#a99a80;text-transform:none">${txt}</span>`;
    const yearLabel = y => {
      if (y > today.getFullYear()) return `${y}${subLbl('Booked')}`;
      if (vendFin && y === vendFin.getFullYear()) return `${y}${subLbl(`Jan\u2013${MONTHS[vendFin.getMonth()]} \u00b7 until sale`)}`;
      if (y === today.getFullYear()) return `${y}${subLbl(`YTD \u00b7 Jan\u2013${MONTHS[today.getMonth()]}`)}`;
      if (y === CONDO_START_Y) return `${y}${subLbl(`${MONTHS[CONDO_START_M]}\u2013Dec \u00b7 partial`)}`;
      return `${y}${subLbl('Full year')}`;
    };

    const th = (txt,align) => `<th style="padding:9px 10px;text-align:${align||'left'};font-size:9px;text-transform:uppercase;letter-spacing:1.2px;color:#8b7355;font-weight:700">${txt}</th>`;

    const GRN = '#2d6e4e';
    const futTag = v => `<div style="font-size:9.5px;font-weight:400;color:${GRN};margin-top:3px;letter-spacing:.2px">+${money(v)} booked</div>`;
    const revCell = (y,m) => {
      const c = cell[`${y}-${m}`];
      if (!c || (!c.inc && !c.fut)) return `<td style="padding:7px 10px;text-align:right;font-size:12px;color:#d5cdbb">\u2014</td>`;
      if (c.inc && c.fut) return `<td style="padding:6px 10px;text-align:right"><div style="font-size:12px;color:#1a1208">${money(c.inc)}</div>${futTag(c.fut)}</td>`;
      if (c.fut) return `<td style="padding:7px 10px;text-align:right;font-size:12px;color:${GRN}">${money(c.fut)}</td>`;
      return `<td style="padding:7px 10px;text-align:right;font-size:12px;color:#1a1208">${money(c.inc)}</td>`;
    };

    const revenueTable = `
      <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ddcb">
        <thead><tr style="background:#f7f1e4;border-bottom:1px solid #e5ddcb">
          ${th('Month')}
          ${years.map(y=>th(yearLabel(y),'right')).join('')}
        </tr></thead>
        <tbody>
          ${MONTHS.map((ml,m)=>`<tr style="border-top:1px solid #f2ecdf">
            <td style="padding:7px 10px;font-size:11px;font-weight:700;color:#8b7355">${ml}</td>
            ${years.map(y=>revCell(y,m)).join('')}
          </tr>`).join('')}
          <tr style="border-top:2px solid #c9963a;background:#fbf6ec">
            <td style="padding:10px;font-size:10px;font-weight:800;color:#c9963a;letter-spacing:.5px">REALIZED NET REVENUE</td>
            ${years.map(y=>`<td style="padding:10px;text-align:right;font-size:14px;font-weight:800;color:#c9963a">${money(yearTotal(y))}</td>`).join('')}
          </tr>
          ${years.some(y=>yearFut(y))?`<tr style="background:#f2f8f4;border-top:1px solid #d8e8de">
            <td style="padding:8px 10px;font-size:10px;font-weight:800;color:${GRN};letter-spacing:.5px">+ CONFIRMED FORWARD BOOKINGS</td>
            ${years.map(y=>`<td style="padding:8px 10px;text-align:right;font-size:12px;font-weight:700;color:${yearFut(y)?GRN:'#d5cdbb'}">${yearFut(y)?'+'+money(yearFut(y)):'\u2014'}</td>`).join('')}
          </tr>`:''}
          <tr style="border-top:1px solid #f2ecdf">
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Nights sold (realized)</td>
            ${years.map(y=>`<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${yearNights(y)||'\u2014'}</td>`).join('')}
          </tr>
          <tr>
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Occupancy</td>
            ${years.map(y=>`<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${occOf(y)?occOf(y).toFixed(0)+'%':'\u2014'}</td>`).join('')}
          </tr>
          <tr>
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Average daily rate</td>
            ${years.map(y=>{const n=yearNights(y);return `<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${n?money(yearTotal(y)/n):'\u2014'}</td>`;}).join('')}
          </tr>
        </tbody>
      </table>
      <div class="note">Revenue is recognized in the month of guest check-out. Column headers state the period covered by each year.
      Figures in <span style="color:${GRN};font-weight:700">green</span> are confirmed bookings that have not yet checked in; they are not included in realized revenue, occupancy or ADR.</div>`;

    const expenseTable = !withExpenses ? '' : `
      <div class="section-title">Operating expenses &amp; net operating income</div>
      <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ddcb">
        <thead><tr style="background:#f7f1e4;border-bottom:1px solid #e5ddcb">
          ${th('Expense line')}
          ${years.map(y=>th(yearLabel(y),'right')).join('')}
        </tr></thead>
        <tbody>
          ${linesUsed.map(l=>`<tr style="border-top:1px solid #f2ecdf">
            <td style="padding:8px 10px;font-size:11px;font-weight:700;color:#5a4a35">${l}</td>
            ${years.map(y=>{const g=gcell[`${l}|${y}`];return `<td style="padding:8px 10px;text-align:right;font-size:12px;color:${g?'#9c3030':'#d5cdbb'}">${g?'('+money(g).slice(1)+')':'\u2014'}</td>`;}).join('')}
          </tr>`).join('')}
          <tr style="border-top:2px solid #9c3030;background:#fbf2f2">
            <td style="padding:10px;font-size:10px;font-weight:800;color:#9c3030;letter-spacing:.5px">TOTAL OPERATING EXPENSES</td>
            ${years.map(y=>`<td style="padding:10px;text-align:right;font-size:14px;font-weight:800;color:#9c3030">(${money(yearExp(y)).slice(1)})</td>`).join('')}
          </tr>
          <tr style="border-top:2px solid #2d6e4e;background:#f2f8f4">
            <td style="padding:11px 10px;font-size:10px;font-weight:800;color:#2d6e4e;letter-spacing:.5px">NET OPERATING INCOME</td>
            ${years.map(y=>{const n=yearTotal(y)-yearExp(y);return `<td style="padding:11px 10px;text-align:right;font-size:15px;font-weight:800;color:${n>=0?'#2d6e4e':'#9c3030'}">${n<0?'('+money(-n).slice(1)+')':money(n)}</td>`;}).join('')}
          </tr>
          <tr>
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Expense ratio</td>
            ${years.map(y=>{const t=yearTotal(y);return `<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${t?((yearExp(y)/t)*100).toFixed(0)+'%':'\u2014'}</td>`;}).join('')}
          </tr>
        </tbody>
      </table>
      <div class="note">Condominium fees are a fixed monthly charge of $${CONDO_MONTHLY.toFixed(2)} per unit, accrued from the first month of operation through the current month. All other expenses are recorded on a cash basis (date of payment). Utilities are billed by the Aruban providers (ELMAR \u2014 electricity, WEB \u2014 water).</div>`;

    const futureTable = future.length===0
      ? '<div class="note" style="font-size:12px">No forward bookings on record.</div>'
      : `<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ddcb">
        <thead><tr style="background:#f7f1e4;border-bottom:1px solid #e5ddcb">
          ${th('Check-in')}${th('Check-out')}${th('Nights','right')}${th('Net revenue','right')}
        </tr></thead>
        <tbody>
          ${future.map(r=>`<tr style="border-top:1px solid #f2ecdf">
            <td style="padding:7px 10px;font-size:11px">${fmtD(r.checkIn)}</td>
            <td style="padding:7px 10px;font-size:11px">${fmtD(r.checkOut)}</td>
            <td style="padding:7px 10px;font-size:11px;text-align:right">${nightsOf(r)}</td>
            <td style="padding:7px 10px;font-size:12px;text-align:right;font-weight:700">${money(parseInc(r.income))}</td>
          </tr>`).join('')}
          <tr style="border-top:2px solid #2d6e4e;background:#f2f8f4">
            <td colspan="2" style="padding:10px;font-size:10px;font-weight:800;color:#2d6e4e;letter-spacing:.5px">CONFIRMED FORWARD BOOKINGS (${future.length})</td>
            <td style="padding:10px;text-align:right;font-size:11px;font-weight:700;color:#2d6e4e">${futNights}</td>
            <td style="padding:10px;text-align:right;font-size:14px;font-weight:800;color:#2d6e4e">${money(futTotal)}</td>
          </tr>
        </tbody>
      </table>
      <div class="note">Guest names withheld for privacy. Bookings are subject to change or cancellation under the applicable booking terms.</div>`;

    const logoUrl = `${window.location.origin}/customcolor_text-logoname_transparent_background.png`;

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
    <title>${name} \u2014 Revenue Report</title>
    <style>
      *{box-sizing:border-box}
      body{font-family:Georgia,'Times New Roman',serif;max-width:820px;margin:0 auto;padding:36px 40px;color:#1a1208;background:#fff}
      .head{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #c9963a;padding-bottom:16px;margin-bottom:22px}
      .head img{width:150px}
      .head-r{text-align:right;font-size:10px;color:#8b7355;line-height:1.7}
      h1{font-size:26px;margin:0 0 2px;letter-spacing:-.4px}
      .sub{font-size:12px;color:#8b7355;margin-bottom:18px}
      .banner{background:#fbf6ec;border:1px solid #e0c98d;border-left:4px solid #c9963a;padding:12px 14px;margin-bottom:22px;font-size:11.5px;line-height:1.6;color:#5a4a35}
      .banner strong{color:#1a1208;letter-spacing:.3px}
      .stats{display:flex;gap:10px;margin-bottom:8px}
      .stat{background:#fbf9f4;border:1px solid #e5ddcb;padding:13px 10px;text-align:center;flex:1}
      .stat-n{font-size:21px;font-weight:800;color:#c9963a;letter-spacing:-.5px}
      .stat-l{font-size:8px;color:#8b7355;text-transform:uppercase;letter-spacing:1px;margin-top:3px;line-height:1.4}
      .section-title{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:2px;color:#c9963a;margin:26px 0 10px;padding-bottom:6px;border-bottom:1px solid #e5ddcb}
      .note{font-size:9px;color:#9a9080;margin-top:6px;font-style:italic;line-height:1.5}
      .foot{margin-top:30px;padding-top:14px;border-top:1px solid #e5ddcb;font-size:8.5px;color:#9a9080;line-height:1.7}
      @media print{body{padding:18px}.stat{-webkit-print-color-adjust:exact;print-color-adjust:exact}
        table,tr,td,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .section-title{page-break-after:avoid}table{page-break-inside:auto}tr{page-break-inside:avoid}}
    </style></head><body>

    <div class="head">
      <img src="${logoUrl}" alt="Porta Al Sole" onerror="this.style.display='none'"/>
      <div class="head-r">
        <div style="font-weight:700;color:#1a1208;font-size:11px;letter-spacing:1px">PORTA AL SOLE CONDOS</div>
        <div>Noord, Aruba</div>
        <div>Report date: ${todayLbl}</div>
      </div>
    </div>

    <h1>${name} \u2014 Revenue &amp; Occupancy Report</h1>
    <div class="sub">Short-term rental performance${years.length?` \u00b7 ${years[0]}\u2013${years[years.length-1]}`:''}${vendFin?` \u00b7 Sold ${vendFin.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})}`:''}</div>

    <div class="banner">
      <strong>NET REVENUE TO OWNER.</strong> All revenue figures in this report are stated <strong>after</strong> sales tax,
      channel fees and the Bocobay management fee have been deducted. Amounts represent the net proceeds actually
      remitted to the owner, not gross booking value. All figures in USD.
      ${vendFin
        ? `<br/><strong>This unit was sold on ${vendFin.toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})}.</strong> The figures cover the period of ownership only; later months belong to the new owner.`
        : `<br/><strong>${yNow} figures are year-to-date</strong> (January through ${new Date().toLocaleDateString('en-US',{month:'long'})} ${yNow}) and do not represent a full year of operation.`}
    </div>

    <div class="stats">
      <div class="stat"><div class="stat-n">${money(totNow)}</div><div class="stat-l">Realized net revenue ${yNow} ${vendFin?'until sale':'YTD'}</div></div>
      <div class="stat"><div class="stat-n">${occNow?occNow.toFixed(0)+'%':'\u2014'}</div><div class="stat-l">Occupancy ${yNow} ${vendFin?'until sale':'YTD'}</div></div>
      <div class="stat"><div class="stat-n">${adr?money(adr):'\u2014'}</div><div class="stat-l">Average daily rate</div></div>
      <div class="stat"><div class="stat-n">${money(futTotal)}</div><div class="stat-l">Confirmed forward bookings</div></div>
    </div>

    <div class="section-title">Net revenue by month</div>
    ${revenueTable}
    <div class="section-title">Forward bookings</div>
    ${futureTable}
    ${expenseTable}
    </body></html>`;

    w.document.open();
    w.document.write(html);
    w.document.close();
    setTimeout(()=>w.print(),900); // give the logo time to load
  };

  // ── Informe de ingresos de TODA la propiedad (inversores / venta) ─────────
  // Mismas reglas que el informe por unidad —ingreso reconocido en el mes de
  // check-out, bloqueos fuera— para que las cifras coincidan: la suma de los
  // informes de cada unidad da el total de este. Lo único distinto es la
  // ocupación: acá se mide desde el primer check-in registrado de cada unidad,
  // así un año en que la propiedad empezó a operar a mitad no se divide entre
  // 365 días.
  const exportPortfolioIncomePDF = async () => {
    const today = new Date(); today.setHours(0,0,0,0);
    const yNow = today.getFullYear();
    const todayLbl = new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
    const money = n => '$'+Math.round(n).toLocaleString('en-US');
    const parseInc = v => parseFloat(String(v??'').replace(/[^0-9.\-]/g,''))||0;
    const nightsOf = r => Math.max(1,Math.round((r.checkOut-r.checkIn)/86400000));
    const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const rentable = UNIT_IDS.filter(id=>!SPECIAL[id]);

    // Los bloqueos (propietario / Bocobay) no generan ingresos: fuera del informe
    const resAll = reservations.filter(r=>!r.isOwner && rentable.includes(r.unitId));
    if (resAll.length===0) { alert('No hay reservas registradas.'); return; }

    // Diálogos síncronos primero: conservan el gesto del clic
    let conGastos = confirm('¿Incluir los GASTOS en el informe?\n\nAbarca todas las unidades y las áreas comunes.\nAceptar = ingresos, gastos e ingreso operativo neto\nCancelar = solo ingresos');
    // El préstamo es un costo financiero: no se mezcla con los gastos operativos y
    // por defecto NO se muestra, porque este informe suele ir a compradores o inversores.
    const conDeuda = conGastos && confirm('¿Mostrar también la DEUDA y las PARTIDAS NO OPERATIVAS?\n\nIncluye las cuotas del préstamo, la construcción, los pagos entre empresas y los costos de venta, con el flujo de caja final.\n\nSolo para uso tuyo, de un socio o del banco.\nNO lo incluyas si el informe es para un comprador o inversor.\n\nAceptar = vista interna completa\nCancelar = solo cifras operativas');

    // Abrir la ventana ANTES de cualquier await, o el navegador la bloquea
    const w = window.open('','_blank');
    if (!w) { alert('El navegador bloqueó la ventana emergente. Permitila para este sitio e intentá de nuevo.'); return; }
    w.document.write('<html><body style="font-family:Georgia,serif;background:#fdf8f0;color:#8b7355;padding:40px;text-align:center">Generando informe\u2026</body></html>');

    let exp = [];
    if (conGastos) {
      try {
        const r = await authFetch('/expenses');
        if (!r.ok) throw new Error('status '+r.status);
        const rows = await r.json();
        exp = rows.map(x=>({
          amount: Number(x.amount)||0,            // puede llegar como texto desde la base
          date: String(x.date||'').slice(0,10),
          concept: x.concept||'', category: x.category||'',
        })).filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date));
      } catch(e) {
        // Un informe sin gastos que parece tenerlos en cero engaña: se avisa.
        conGastos = false;
        alert('No se pudieron cargar los gastos. El informe se genera solo con ingresos.');
      }
    }

    // ── Ingresos: mes de check-out × año, y por unidad ──
    const cell = {};   // `${año}-${mes}` → { inc, nights, fut, futNights, futN }
    const unit = {};   // unidad → { y:{[año]:{inc,nights}}, fut, futNights, futN }
    resAll.forEach(r=>{
      const y = r.checkOut.getFullYear(), m = r.checkOut.getMonth();
      const inc = parseInc(r.income), n = nightsOf(r);
      const fut = r.checkIn > today;      // la estadía todavía no empezó → ingreso no recibido
      const c = cell[`${y}-${m}`] || (cell[`${y}-${m}`] = {inc:0,nights:0,fut:0,futNights:0,futN:0});
      const u = unit[r.unitId] || (unit[r.unitId] = {y:{},fut:0,futNights:0,futN:0});
      if (fut) { c.fut+=inc; c.futNights+=n; c.futN++; u.fut+=inc; u.futNights+=n; u.futN++; }
      else {
        c.inc+=inc; c.nights+=n;
        const a = u.y[y] || (u.y[y] = {inc:0,nights:0}); a.inc+=inc; a.nights+=n;
      }
    });
    const yearTotal  = y => MONTHS.reduce((s,_,m)=>s+((cell[`${y}-${m}`]||{}).inc||0),0);
    const yearFut    = y => MONTHS.reduce((s,_,m)=>s+((cell[`${y}-${m}`]||{}).fut||0),0);
    const yearNights = y => MONTHS.reduce((s,_,m)=>s+((cell[`${y}-${m}`]||{}).nights||0),0);

    // ── Gastos ──
    const expLine = e => {
      const c = String(e.concept||'').toLowerCase();
      if (/condominio|condominium/.test(c)) return 'Condominium fees';
      if (/elmar|el[ée]ctric|electric/.test(c)) return 'Electricity';
      if (/energiebedrijf|\(web\)|water/.test(c)) return 'Water';
      if (/\bgas\b|gas supply/.test(c)) return 'Gas';
      if (/limpieza|lavander|cleaning|laundry/.test(c)) return 'Cleaning & laundry';
      if (/internet|wifi|cable|setar/.test(c)) return 'Internet & TV';
      return 'Maintenance, repairs & other';
    };
    const LINE_ORDER = ['Condominium fees','Electricity','Water','Gas','Internet & TV','Cleaning & laundry','Maintenance, repairs & other'];
    // Condominio: cuota FIJA mensual por unidad (no los pagos registrados, que llegan con atraso)
    const CONDO_MONTHLY = 673.17;
    const CONDO_START_Y = 2024, CONDO_START_M = 9; // octubre 2024
    const condoMonths = y => {
      if (y < CONDO_START_Y || y > yNow) return 0;
      const first = (y===CONDO_START_Y) ? CONDO_START_M : 0;
      const last  = (y===yNow) ? today.getMonth() : 11;
      return Math.max(0, last - first + 1);
    };
    // Cada unidad paga hasta el mes de su venta (el siguiente lo paga el nuevo dueño)
    const condoMonthsU = (u, y) => {
      const n = condoMonths(y); const v = UNIDADES_VENDIDAS[u]; if (!v || n===0) return n;
      const vy = +v.slice(0,4), vm = +v.slice(5,7)-1; if (y>vy) return 0; if (y<vy) return n;
      const first = (y===CONDO_START_Y) ? CONDO_START_M : 0;
      return Math.max(0, Math.min(vm, (y===yNow) ? today.getMonth() : 11) - first + 1);
    };
    const condoOf = y => rentable.reduce((s,u)=>s+condoMonthsU(u,y),0) * CONDO_MONTHLY;
    // El capital del préstamo no es gasto operativo; el condominio se calcula aparte
    const expOp = exp.filter(e=>e.category!=='préstamo' && !esNoOperativa(e) && !esCondoHOA(e));
    // Cuotas del préstamo: costo financiero, aparte de lo operativo
    const prestamos = (conGastos && conDeuda) ? exp.filter(e=>e.category==='préstamo') : [];
    // Construcción, deuda entre empresas y costos de venta: como el préstamo, solo se muestran
    // en la vista interna. En el informe para compradores no aparecen en ningún lado.
    const noOp = (conGastos && conDeuda) ? exp.filter(esNoOperativa) : [];
    const noOpY = (y, tipo) => noOp.filter(e=>yearOf(e)===y && (!tipo || e.category===tipo)).reduce((s,e)=>s+e.amount,0);
    const yearOf = x => parseInt(x.date.slice(0,4));
    const deudaY = y => prestamos.filter(e=>yearOf(e)===y).reduce((s,e)=>s+e.amount,0);

    const incYears = [...new Set(resAll.map(r=>r.checkOut.getFullYear()))];
    const expYears = [...new Set(expOp.map(x=>parseInt(x.date.slice(0,4))))];
    const deudaYears = [...new Set([...prestamos, ...noOp].map(yearOf))];
    const years = [...new Set([...incYears, ...(conGastos?expYears:[]), ...deudaYears])].sort();
    // Un año que solo tiene reservas futuras no tiene gastos que mostrar: la columna sería puro cero
    const yearsGasto = years.filter(y=>y<=yNow);

    const gcell = {};
    expOp.forEach(x=>{ const k=`${expLine(x)}|${parseInt(x.date.slice(0,4))}`; gcell[k]=(gcell[k]||0)+x.amount; });
    years.forEach(y=>{ const c=condoOf(y); if (c) gcell[`Condominium fees|${y}`]=c; });
    const yearExp = y => LINE_ORDER.reduce((s,l)=>s+(gcell[`${l}|${y}`]||0),0);
    const linesUsed = LINE_ORDER.filter(l=>years.some(y=>gcell[`${l}|${y}`]));

    // ── Ocupación: noches vendidas / días en operación de cada unidad ──
    const dia = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const primero = {};   // unidad → fecha de su primer check-in registrado
    resAll.forEach(r=>{ const d = dia(r.checkIn); if (!primero[r.unitId] || d < primero[r.unitId]) primero[r.unitId] = d; });
    const diasOperando = (u, y) => {
      const f = primero[u]; if (!f) return 0;
      const ene = new Date(y,0,1);
      const ini = ene > f ? ene : f;
      let fin = y < yNow ? new Date(y,11,31) : (y === yNow ? today : null);
      const vend = UNIDADES_VENDIDAS[u];   // una unidad vendida cuenta hasta el día de la venta
      if (vend && fin) { const vf = new Date(vend+'T00:00:00'); if (vf < fin) fin = vf; }
      if (!fin || fin < ini) return 0;
      return Math.round((fin - ini)/86400000) + 1;
    };
    const occOf = y => {
      const d = rentable.reduce((s,u)=>s+diasOperando(u,y),0);
      return d ? (yearNights(y)/d)*100 : 0;
    };

    const totNow = yearTotal(yNow), nightsNow = yearNights(yNow);
    const adr = nightsNow ? totNow/nightsNow : 0, occNow = occOf(yNow);
    const future = resAll.filter(r=>r.checkIn>today);
    const futTotal = future.reduce((s,r)=>s+parseInc(r.income),0);
    const futNights = future.reduce((s,r)=>s+nightsOf(r),0);

    // Filas por unidad (año en curso), de mayor a menor ingreso
    const filas = rentable.filter(u=>unit[u]).map(u=>{
      const a = unit[u].y[yNow] || {inc:0,nights:0}, p = unit[u].y[yNow-1] || {inc:0,nights:0};
      const d = diasOperando(u,yNow);
      return { u, prev:p.inc, inc:a.inc, nights:a.nights,
               occ: d ? (a.nights/d)*100 : null, adr: a.nights ? a.inc/a.nights : null, fut:unit[u].fut };
    }).sort((x,y)=>y.inc-x.inc);
    const nUnits = filas.length;

    // Reservas futuras por mes de check-out (cuando se reconoce el ingreso)
    const fwd = {};
    future.forEach(r=>{
      const k = `${r.checkOut.getFullYear()}-${String(r.checkOut.getMonth()+1).padStart(2,'0')}`;
      const f = fwd[k] || (fwd[k] = {n:0,nights:0,inc:0});
      f.n++; f.nights+=nightsOf(r); f.inc+=parseInc(r.income);
    });
    const fwdKeys = Object.keys(fwd).sort();

    // ── Presentación ──
    const GRN = '#2d6e4e';
    const subLbl = txt => `<br/><span style="font-size:7.5px;font-weight:400;letter-spacing:.3px;color:#a99a80;text-transform:none">${txt}</span>`;
    const mesesConIngreso = y => MONTHS.map((_,m)=>m).filter(m=>{ const c=cell[`${y}-${m}`]; return c && (c.inc||c.fut); });
    const yearLabel = y => {
      if (y > yNow) return `${y}${subLbl('Booked')}`;
      if (y === yNow) return `${y}${subLbl(`YTD \u00b7 Jan\u2013${MONTHS[today.getMonth()]}`)}`;
      if (y === years[0]) {
        const ms = mesesConIngreso(y);
        if (ms.length && ms[0] > 0) return `${y}${subLbl(`${MONTHS[ms[0]]}\u2013Dec \u00b7 partial`)}`;
      }
      return `${y}${subLbl('Full year')}`;
    };
    const th = (txt,align) => `<th style="padding:9px 10px;text-align:${align||'left'};font-size:9px;text-transform:uppercase;letter-spacing:1.2px;color:#8b7355;font-weight:700">${txt}</th>`;
    const futTag = v => `<div style="font-size:9.5px;font-weight:400;color:${GRN};margin-top:3px;letter-spacing:.2px">+${money(v)} booked</div>`;
    const revCell = (y,m) => {
      const c = cell[`${y}-${m}`];
      if (!c || (!c.inc && !c.fut)) return `<td style="padding:7px 10px;text-align:right;font-size:12px;color:#d5cdbb">\u2014</td>`;
      if (c.inc && c.fut) return `<td style="padding:6px 10px;text-align:right"><div style="font-size:12px;color:#1a1208">${money(c.inc)}</div>${futTag(c.fut)}</td>`;
      if (c.fut) return `<td style="padding:7px 10px;text-align:right;font-size:12px;color:${GRN}">${money(c.fut)}</td>`;
      return `<td style="padding:7px 10px;text-align:right;font-size:12px;color:#1a1208">${money(c.inc)}</td>`;
    };
    const dash = '<span style="color:#d5cdbb">\u2014</span>';
    const pct = v => v==null ? dash : v.toFixed(0)+'%';

    const revenueTable = `
      <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ddcb">
        <thead><tr style="background:#f7f1e4;border-bottom:1px solid #e5ddcb">
          ${th('Month')}${years.map(y=>th(yearLabel(y),'right')).join('')}
        </tr></thead>
        <tbody>
          ${MONTHS.map((ml,m)=>`<tr style="border-top:1px solid #f2ecdf">
            <td style="padding:7px 10px;font-size:11px;font-weight:700;color:#8b7355">${ml}</td>
            ${years.map(y=>revCell(y,m)).join('')}
          </tr>`).join('')}
          <tr style="border-top:2px solid #c9963a;background:#fbf6ec">
            <td style="padding:10px;font-size:10px;font-weight:800;color:#c9963a;letter-spacing:.5px">REALIZED NET REVENUE</td>
            ${years.map(y=>`<td style="padding:10px;text-align:right;font-size:14px;font-weight:800;color:#c9963a">${money(yearTotal(y))}</td>`).join('')}
          </tr>
          ${years.some(y=>yearFut(y))?`<tr style="background:#f2f8f4;border-top:1px solid #d8e8de">
            <td style="padding:8px 10px;font-size:10px;font-weight:800;color:${GRN};letter-spacing:.5px">+ CONFIRMED FORWARD BOOKINGS</td>
            ${years.map(y=>`<td style="padding:8px 10px;text-align:right;font-size:12px;font-weight:700;color:${yearFut(y)?GRN:'#d5cdbb'}">${yearFut(y)?'+'+money(yearFut(y)):'\u2014'}</td>`).join('')}
          </tr>`:''}
          <tr style="border-top:1px solid #f2ecdf">
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Nights sold (realized)</td>
            ${years.map(y=>`<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${yearNights(y)||'\u2014'}</td>`).join('')}
          </tr>
          <tr>
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Occupancy (all units)</td>
            ${years.map(y=>`<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${occOf(y)?occOf(y).toFixed(0)+'%':'\u2014'}</td>`).join('')}
          </tr>
          <tr>
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Average daily rate</td>
            ${years.map(y=>{const n=yearNights(y);return `<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${n?money(yearTotal(y)/n):'\u2014'}</td>`;}).join('')}
          </tr>
        </tbody>
      </table>
      <div class="note">Revenue is recognized in the month of guest check-out. Column headers state the period covered by each year.
      Figures in <span style="color:${GRN};font-weight:700">green</span> are confirmed bookings that have not yet checked in; they are not included in realized revenue, occupancy or ADR.
      Occupancy is nights sold divided by the days each unit has been in operation, counted from its first recorded booking.</div>`;

    const totPrev = filas.reduce((s,f)=>s+f.prev,0), totFut = filas.reduce((s,f)=>s+f.fut,0);
    const unitTable = `
      <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ddcb">
        <thead><tr style="background:#f7f1e4;border-bottom:1px solid #e5ddcb">
          ${th('Unit')}${th(`${yNow-1}${subLbl('Full year')}`,'right')}${th(`${yNow}${subLbl('YTD')}`,'right')}
          ${th('Nights','right')}${th('Occupancy','right')}${th('ADR','right')}${th('Forward','right')}
        </tr></thead>
        <tbody>
          ${filas.map(f=>`<tr style="border-top:1px solid #f2ecdf">
            <td style="padding:7px 10px;font-size:11px;font-weight:700;color:#5a4a35">${uname(f.u)}</td>
            <td style="padding:7px 10px;text-align:right;font-size:11px;color:#5a4a35">${f.prev?money(f.prev):dash}</td>
            <td style="padding:7px 10px;text-align:right;font-size:12px;font-weight:700;color:#1a1208">${f.inc?money(f.inc):dash}</td>
            <td style="padding:7px 10px;text-align:right;font-size:11px;color:#5a4a35">${f.nights||dash}</td>
            <td style="padding:7px 10px;text-align:right;font-size:11px;color:#5a4a35">${pct(f.occ)}</td>
            <td style="padding:7px 10px;text-align:right;font-size:11px;color:#5a4a35">${f.adr?money(f.adr):dash}</td>
            <td style="padding:7px 10px;text-align:right;font-size:11px;color:${f.fut?GRN:'#d5cdbb'}">${f.fut?money(f.fut):'\u2014'}</td>
          </tr>`).join('')}
          <tr style="border-top:2px solid #c9963a;background:#fbf6ec">
            <td style="padding:10px;font-size:10px;font-weight:800;color:#c9963a;letter-spacing:.5px">ALL UNITS (${nUnits})</td>
            <td style="padding:10px;text-align:right;font-size:12px;font-weight:800;color:#c9963a">${totPrev?money(totPrev):'\u2014'}</td>
            <td style="padding:10px;text-align:right;font-size:13px;font-weight:800;color:#c9963a">${money(totNow)}</td>
            <td style="padding:10px;text-align:right;font-size:11px;font-weight:700;color:#c9963a">${nightsNow||'\u2014'}</td>
            <td style="padding:10px;text-align:right;font-size:11px;font-weight:700;color:#c9963a">${occNow?occNow.toFixed(0)+'%':'\u2014'}</td>
            <td style="padding:10px;text-align:right;font-size:11px;font-weight:700;color:#c9963a">${adr?money(adr):'\u2014'}</td>
            <td style="padding:10px;text-align:right;font-size:11px;font-weight:700;color:${GRN}">${money(totFut)}</td>
          </tr>
        </tbody>
      </table>
      <div class="note">Units are ranked by ${yNow} year-to-date net revenue. ${yNow-1} is shown for the full year, so it is not directly comparable to the year-to-date column.${Object.entries(UNIDADES_VENDIDAS).filter(([u])=>filas.some(f=>f.u===+u)).map(([u,f])=>` ${uname(+u)} was sold on ${new Date(f+'T12:00:00').toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'})}; its figures cover the period of ownership only.`).join('')}</div>`;

    const futureTable = fwdKeys.length===0
      ? '<div class="note" style="font-size:12px">No forward bookings on record.</div>'
      : `<table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ddcb">
        <thead><tr style="background:#f7f1e4;border-bottom:1px solid #e5ddcb">
          ${th('Month of check-out')}${th('Stays','right')}${th('Nights','right')}${th('Net revenue','right')}
        </tr></thead>
        <tbody>
          ${fwdKeys.map(k=>{ const [fy,fm]=k.split('-'); const f=fwd[k];
            return `<tr style="border-top:1px solid #f2ecdf">
              <td style="padding:7px 10px;font-size:11px">${MONTHS[parseInt(fm,10)-1]} ${fy}</td>
              <td style="padding:7px 10px;font-size:11px;text-align:right">${f.n}</td>
              <td style="padding:7px 10px;font-size:11px;text-align:right">${f.nights}</td>
              <td style="padding:7px 10px;font-size:12px;text-align:right;font-weight:700">${money(f.inc)}</td>
            </tr>`; }).join('')}
          <tr style="border-top:2px solid #2d6e4e;background:#f2f8f4">
            <td style="padding:10px;font-size:10px;font-weight:800;color:#2d6e4e;letter-spacing:.5px">CONFIRMED FORWARD BOOKINGS</td>
            <td style="padding:10px;text-align:right;font-size:11px;font-weight:700;color:#2d6e4e">${future.length}</td>
            <td style="padding:10px;text-align:right;font-size:11px;font-weight:700;color:#2d6e4e">${futNights}</td>
            <td style="padding:10px;text-align:right;font-size:14px;font-weight:800;color:#2d6e4e">${money(futTotal)}</td>
          </tr>
        </tbody>
      </table>
      <div class="note">Guest names withheld for privacy. Bookings are subject to change or cancellation under the applicable booking terms.</div>`;

    const expenseTable = !conGastos ? '' : `
      <div class="sec"><div class="section-title">Operating expenses &amp; net operating income</div>
      <table style="width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5ddcb">
        <thead><tr style="background:#f7f1e4;border-bottom:1px solid #e5ddcb">
          ${th('Expense line')}${yearsGasto.map(y=>th(yearLabel(y),'right')).join('')}
        </tr></thead>
        <tbody>
          ${linesUsed.map(l=>`<tr style="border-top:1px solid #f2ecdf">
            <td style="padding:8px 10px;font-size:11px;font-weight:700;color:#5a4a35">${l}</td>
            ${yearsGasto.map(y=>{const g=gcell[`${l}|${y}`];return `<td style="padding:8px 10px;text-align:right;font-size:12px;color:${g?'#9c3030':'#d5cdbb'}">${g?'('+money(g).slice(1)+')':'\u2014'}</td>`;}).join('')}
          </tr>`).join('')}
          <tr style="border-top:2px solid #9c3030;background:#fbf2f2">
            <td style="padding:10px;font-size:10px;font-weight:800;color:#9c3030;letter-spacing:.5px">TOTAL OPERATING EXPENSES</td>
            ${yearsGasto.map(y=>`<td style="padding:10px;text-align:right;font-size:14px;font-weight:800;color:#9c3030">(${money(yearExp(y)).slice(1)})</td>`).join('')}
          </tr>
          <tr style="border-top:2px solid #2d6e4e;background:#f2f8f4">
            <td style="padding:11px 10px;font-size:10px;font-weight:800;color:#2d6e4e;letter-spacing:.5px">NET OPERATING INCOME</td>
            ${yearsGasto.map(y=>{const n=yearTotal(y)-yearExp(y);return `<td style="padding:11px 10px;text-align:right;font-size:15px;font-weight:800;color:${n>=0?'#2d6e4e':'#9c3030'}">${n<0?'('+money(-n).slice(1)+')':money(n)}</td>`;}).join('')}
          </tr>
          <tr>
            <td style="padding:6px 10px;font-size:10px;color:#8b7355">Expense ratio</td>
            ${yearsGasto.map(y=>{const t=yearTotal(y);return `<td style="padding:6px 10px;text-align:right;font-size:11px;color:#5a4a35">${t?((yearExp(y)/t)*100).toFixed(0)+'%':'\u2014'}</td>`;}).join('')}
          </tr>
          ${prestamos.length?`<tr style="border-top:2px solid #8b7355;background:#faf6ee">
            <td style="padding:9px 10px;font-size:10px;font-weight:800;color:#8b7355;letter-spacing:.5px">DEBT SERVICE (LOAN PAYMENTS)</td>
            ${yearsGasto.map(y=>{const d=deudaY(y);return `<td style="padding:9px 10px;text-align:right;font-size:12px;font-weight:700;color:${d?'#9c3030':'#d5cdbb'}">${d?'('+money(d).slice(1)+')':'\u2014'}</td>`;}).join('')}
          </tr>
          <tr style="border-top:2px solid #2d6e4e;background:#f2f8f4">
            <td style="padding:11px 10px;font-size:10px;font-weight:800;color:#2d6e4e;letter-spacing:.5px">CASH FLOW AFTER DEBT SERVICE</td>
            ${yearsGasto.map(y=>{const n=yearTotal(y)-yearExp(y)-deudaY(y);return `<td style="padding:11px 10px;text-align:right;font-size:15px;font-weight:800;color:${n>=0?'#2d6e4e':'#9c3030'}">${n<0?'('+money(-n).slice(1)+')':money(n)}</td>`;}).join('')}
          </tr>`:''}
          ${noOp.length?`${Object.keys(NO_OPERATIVAS).filter(t=>noOp.some(e=>e.category===t)).map(t=>`<tr style="border-top:1px solid #f2ecdf">
            <td style="padding:8px 10px;font-size:10px;font-weight:700;color:#8b7355">${({construccion:'Construction & equipment',deuda_empresas:'Intercompany debt payments',venta:'Sale costs'})[t]}</td>
            ${yearsGasto.map(y=>{const v=noOpY(y,t);return `<td style="padding:8px 10px;text-align:right;font-size:12px;color:${v?'#9c3030':'#d5cdbb'}">${v?'('+money(v).slice(1)+')':'\u2014'}</td>`;}).join('')}
          </tr>`).join('')}
          <tr style="border-top:2px solid #2d6e4e;background:#f2f8f4">
            <td style="padding:11px 10px;font-size:10px;font-weight:800;color:#2d6e4e;letter-spacing:.5px">CASH FLOW AFTER ALL ITEMS</td>
            ${yearsGasto.map(y=>{const n=yearTotal(y)-yearExp(y)-deudaY(y)-noOpY(y);return `<td style="padding:11px 10px;text-align:right;font-size:15px;font-weight:800;color:${n>=0?'#2d6e4e':'#9c3030'}">${n<0?'('+money(-n).slice(1)+')':money(n)}</td>`;}).join('')}
          </tr>`:''}
        </tbody>
      </table>
      <div class="note">Condominium fees are a fixed monthly charge of $${CONDO_MONTHLY.toFixed(2)} per unit for each month the unit was owned (${rentable.length} units in total), accrued from the first month of operation through the current month. All other expenses are recorded on a cash basis (date of payment) and include costs booked to common areas. Utilities are billed by the Aruban providers (ELMAR \u2014 electricity, WEB \u2014 water).${prestamos.length?' Debt service is a financing cost, not an operating cost, so it is shown below net operating income; it comprises the loan installments recorded in the accounting system.':''}${noOp.length?' Non-operating items (construction and equipment, payments between related companies, costs of selling a unit) are shown below cash flow after debt service and are not part of operating income.':''}</div></div>`;

    const logoUrl = `${window.location.origin}/customcolor_text-logoname_transparent_background.png`;
    const rango = years.length ? ` \u00b7 ${years[0]}\u2013${years[years.length-1]}` : '';

    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
    <title>Porta Al Sole \u2014 Portfolio Revenue Report</title>
    <style>
      *{box-sizing:border-box}
      body{font-family:Georgia,'Times New Roman',serif;max-width:820px;margin:0 auto;padding:36px 40px;color:#1a1208;background:#fff}
      .head{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #c9963a;padding-bottom:16px;margin-bottom:22px}
      .head img{width:150px}
      .head-r{text-align:right;font-size:10px;color:#8b7355;line-height:1.7}
      h1{font-size:26px;margin:0 0 2px;letter-spacing:-.4px}
      .sub{font-size:12px;color:#8b7355;margin-bottom:18px}
      .banner{background:#fbf6ec;border:1px solid #e0c98d;border-left:4px solid #c9963a;padding:12px 14px;margin-bottom:22px;font-size:11.5px;line-height:1.6;color:#5a4a35}
      .banner strong{color:#1a1208;letter-spacing:.3px}
      .stats{display:flex;gap:10px;margin-bottom:8px}
      .stat{background:#fbf9f4;border:1px solid #e5ddcb;padding:13px 10px;text-align:center;flex:1}
      .stat-n{font-size:21px;font-weight:800;color:#c9963a;letter-spacing:-.5px}
      .stat-l{font-size:8px;color:#8b7355;text-transform:uppercase;letter-spacing:1px;margin-top:3px;line-height:1.4}
      .section-title{font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:2px;color:#c9963a;margin:26px 0 10px;padding-bottom:6px;border-bottom:1px solid #e5ddcb}
      .note{font-size:9px;color:#9a9080;margin-top:6px;font-style:italic;line-height:1.5}
      /* Todas las tablas de este informe son acotadas (a lo sumo 16 filas): cada sección
         va entera en una página, sin dejar una fila suelta en la siguiente. */
      .sec{page-break-inside:avoid;break-inside:avoid}
      @media print{body{padding:18px}.stat{-webkit-print-color-adjust:exact;print-color-adjust:exact}
        table,tr,td,th{-webkit-print-color-adjust:exact;print-color-adjust:exact}
        .section-title{page-break-after:avoid}tr{page-break-inside:avoid}}
    </style></head><body>

    <div class="head">
      <img src="${logoUrl}" alt="Porta Al Sole" onerror="this.style.display='none'"/>
      <div class="head-r">
        <div style="font-weight:700;color:#1a1208;font-size:11px;letter-spacing:1px">PORTA AL SOLE CONDOS</div>
        <div>Noord, Aruba</div>
        <div>Report date: ${todayLbl}</div>
      </div>
    </div>

    <h1>Portfolio \u2014 Revenue &amp; Occupancy Report</h1>
    <div class="sub">Short-term rental performance \u00b7 ${nUnits} units${rango}</div>

    <div class="banner">
      <strong>NET REVENUE TO OWNER.</strong> All revenue figures in this report are stated <strong>after</strong> sales tax,
      channel fees and the Bocobay management fee have been deducted. Amounts represent the net proceeds actually
      remitted to the owner, not gross booking value. All figures in USD.
      <br/><strong>${yNow} figures are year-to-date</strong> (January through ${new Date().toLocaleDateString('en-US',{month:'long'})} ${yNow}) and do not represent a full year of operation.
    </div>

    <div class="stats">
      <div class="stat"><div class="stat-n">${money(totNow)}</div><div class="stat-l">Realized net revenue ${yNow} YTD</div></div>
      <div class="stat"><div class="stat-n">${occNow?occNow.toFixed(0)+'%':'\u2014'}</div><div class="stat-l">Occupancy ${yNow} YTD</div></div>
      <div class="stat"><div class="stat-n">${adr?money(adr):'\u2014'}</div><div class="stat-l">Average daily rate</div></div>
      <div class="stat"><div class="stat-n">${money(futTotal)}</div><div class="stat-l">Confirmed forward bookings</div></div>
    </div>

    <div class="sec"><div class="section-title">Net revenue by month \u2014 all units</div>
    ${revenueTable}</div>
    <div class="sec"><div class="section-title">Performance by unit \u2014 ${yNow}</div>
    ${unitTable}</div>
    <div class="sec"><div class="section-title">Forward bookings</div>
    ${futureTable}</div>
    ${expenseTable}
    </body></html>`;

    w.document.open();
    w.document.write(html);
    w.document.close();
    setTimeout(()=>w.print(),900); // dar tiempo a que cargue el logo
  };

  const exportUnitPDF = () => {
    const allTasksUnit = tasks.filter(t=>t.unitId===selU);
    const active = allTasksUnit.filter(t=>t.status!=='completado');
    const done   = allTasksUnit.filter(t=>t.status==='completado');
    const name   = uname(selU);
    const today  = new Date().toLocaleDateString('es-VE',{year:'numeric',month:'long',day:'numeric'});

    const pColor = p => p==='urgente'?'#b83232':p==='normal'?'#c9963a':'#2d6e4e';
    const sLabel = s => s==='completado'?'Completado':s==='en_proceso'?'En Proceso':'Pendiente';
    const sColor = s => s==='completado'?'#2d6e4e':s==='en_proceso'?'#2471a3':'#8b7355';

    const taskRow = t => `
      <div style="border:1px solid #e8e0d0;border-radius:8px;padding:12px;margin-bottom:8px;background:#fff">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:6px">
          <div>
            <span style="font-size:10px;font-weight:800;color:${pColor(t.priority)};background:${pColor(t.priority)}18;padding:2px 7px;border-radius:4px;text-transform:uppercase">${t.priority}</span>
            <span style="font-size:10px;color:#999;margin-left:6px">${t.level}${t.category?' · '+t.category:''}</span>
          </div>
          <span style="font-size:10px;font-weight:700;color:${sColor(t.status)};border:1px solid ${sColor(t.status)}40;padding:2px 8px;border-radius:10px">${sLabel(t.status)}</span>
        </div>
        <div style="font-size:14px;font-weight:700;color:#1a1208;margin-bottom:4px">${t.title}</div>
        ${t.description?`<div style="font-size:11px;color:#666;margin-bottom:6px">${t.description}</div>`:''}
        <div style="font-size:10px;color:#999;display:flex;gap:12px">
          ${t.assignee?`<span>👤 ${t.assignee}</span>`:''}
          ${t.dueDate?`<span>📅 ${t.dueDate}</span>`:''}
          ${t.createdAt?`<span>Creada: ${t.createdAt}</span>`:''}
        </div>
        ${t.history?.length>1?`<div style="margin-top:8px;padding-top:8px;border-top:1px solid #f0e8d8">
          <div style="font-size:9px;font-weight:800;color:#999;text-transform:uppercase;letter-spacing:1px;margin-bottom:4px">Historial</div>
          ${t.history.map(h=>`<div style="font-size:10px;color:#666;margin-bottom:2px">${h.date} · <strong>${h.user}</strong> · ${h.action}</div>`).join('')}
        </div>`:''}
      </div>`;

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
    <title>Reporte ${name}</title>
    <style>
      body{font-family:Georgia,serif;max-width:800px;margin:0 auto;padding:32px;color:#1a1208;background:#fdf8f0}
      h1{font-size:28px;color:#1a1208;margin:0 0 4px}
      .sub{font-size:13px;color:#999;margin-bottom:24px}
      .section-title{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:2px;color:#c9963a;margin:20px 0 10px;padding-bottom:6px;border-bottom:2px solid #c9963a40}
      .stats{display:flex;gap:12px;margin-bottom:24px}
      .stat{background:#fff;border:1px solid #e8e0d0;border-radius:8px;padding:12px 16px;text-align:center;flex:1}
      .stat-n{font-size:24px;font-weight:800;color:#c9963a}
      .stat-l{font-size:9px;color:#999;text-transform:uppercase;letter-spacing:1px;margin-top:2px}
      @media print{body{padding:16px}}
    </style></head><body>
    <h1>${name}</h1>
    <div class="sub">Reporte generado el ${today} · Porta Al Sole Condos</div>
    <div class="stats">
      <div class="stat"><div class="stat-n">${allTasksUnit.length}</div><div class="stat-l">Total</div></div>
      <div class="stat"><div class="stat-n" style="color:#b83232">${active.filter(t=>t.priority==='urgente').length}</div><div class="stat-l">Urgentes</div></div>
      <div class="stat"><div class="stat-n" style="color:#c9963a">${active.length}</div><div class="stat-l">Activas</div></div>
      <div class="stat"><div class="stat-n" style="color:#2d6e4e">${done.length}</div><div class="stat-l">Completadas</div></div>
    </div>
    ${active.length>0?`<div class="section-title">Tareas Activas (${active.length})</div>${active.map(taskRow).join('')}`:''}
    ${done.length>0?`<div class="section-title">Completadas (${done.length})</div>${done.map(taskRow).join('')}`:''}
    <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e8e0d0;font-size:10px;color:#ccc;text-align:center">
      Porta Al Sole Condos · Sistema de Mantenimiento
    </div>
    </body></html>`;

    const w = window.open('','_blank');
    w.document.write(html);
    w.document.close();
    setTimeout(()=>w.print(), 500);
  };

  const alertColor = {urgent:'var(--urgent)',active:'var(--gold)',ok:'var(--done)'};
  const LEVEL_COLORS = {N1:['#2d6e4e','rgba(45,110,78,.14)'],N2:['#2471a3','rgba(36,113,163,.14)'],N3:['#c9963a','rgba(201,150,58,.14)']};

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      <div className="header">
        <div className="header-title">Unidades</div>
        <div style={{fontSize:11,color:'rgba(255,255,255,.32)'}}>{UNIT_IDS.filter(id=>!vendidaHoy(id)).length} unidades</div>
      </div>
      <div className="ulayout">

        {/* SIDEBAR */}
        <div className="usidebar" style={{display:'flex',flexDirection:'column'}}>
          {/* Search */}
          <div style={{padding:'8px 8px 6px',borderBottom:'1px solid rgba(255,255,255,.07)',flexShrink:0}}>
            <div style={{display:'flex',alignItems:'center',gap:5,background:'rgba(255,255,255,.05)',borderRadius:7,padding:'5px 8px'}}>
              <Ic d={D.search} sz={11} col="rgba(255,255,255,.3)"/>
              <input value={search} onChange={e=>setSearch(e.target.value)}
                placeholder="Buscar..." style={{flex:1,background:'none',border:'none',fontSize:11,color:'#fff',outline:'none'}}/>
              {search&&<button onClick={()=>setSearch('')} style={{background:'none',border:'none',color:'rgba(255,255,255,.3)',cursor:'pointer',padding:0,fontSize:12}}>×</button>}
            </div>
          </div>
          {/* Unit list - vertical scroll */}
          <div style={{overflowY:'auto',flex:1,scrollbarWidth:'none',msOverflowStyle:'none'}} className="hide-scroll">
            {/* Vista general: resumen de todas las unidades a la vez */}
            <div onClick={()=>{setSelU('ALL');setShowDone(false);}}
              className={`utile ${selU==='ALL'?'usel':''}`}
              style={{position:'relative',borderLeft:`2.5px solid ${selU==='ALL'?'var(--gold)':'transparent'}`,
                borderBottom:'1px solid rgba(255,255,255,.1)'}}>
              <div className="utile-n" style={{fontSize:15,paddingTop:3}}>▦</div>
              <div className="utile-l">General</div>
            </div>

            {filteredUnits.map(uid=>{
              const alert=getAlert(uid);
              const pend=tasks.filter(t=>t.unitId===uid&&t.status!=='completado');
              const done=tasks.filter(t=>t.unitId===uid&&t.status==='completado');
              const total=pend.length+done.length;
              return (
                <div key={uid} onClick={()=>{setSelU(uid);setShowDone(false);setUTab('tasks');}}
                  className={`utile ${selU===uid?'usel':''}`}
                  style={{position:'relative',opacity:vendidaHoy(uid)?.5:1,borderLeft:`2.5px solid ${selU===uid?'var(--gold)':'transparent'}`}}>
                  {/* Alert dot */}
                  <div style={{position:'absolute',top:8,right:8,width:7,height:7,borderRadius:'50%',background:alertColor[alert]}}/>
                  {SPECIAL[uid]
                    ? <div className="utile-n" style={{fontSize:10,paddingTop:2}}>{SPECIAL[uid].split(' ')[0]}</div>
                    : <div className="utile-n">{uid}</div>}
                  <div className="utile-l">{SPECIAL[uid]?'Esp.':'PAS'}</div>
                  {/* Progress bar */}
                  {total>0&&(
                    <div style={{height:2,borderRadius:1,background:'rgba(255,255,255,.08)',overflow:'hidden',marginTop:4}}>
                      <div style={{height:'100%',borderRadius:1,background:alertColor[alert],width:`${Math.round(done.length/total*100)}%`}}/>
                    </div>
                  )}
                  {pend.length>0&&<div style={{fontSize:8,color:'var(--muted)',marginTop:2}}>{pend.length} tarea{pend.length!==1?'s':''}</div>}
                  {(()=>{
                    if(vendidaHoy(uid)) return <div style={{fontSize:7,color:'var(--muted)',fontWeight:800,marginTop:1}}>VENDIDA</div>;
                    const now=new Date();
                    const occ=reservations.some(r=>r.unitId===uid&&r.checkIn<=now&&r.checkOut>=now);
                    const soon=!occ&&reservations.some(r=>r.unitId===uid&&r.checkIn>now&&Math.ceil((r.checkIn-now)/(1000*60*60*24))<=3);
                    if(occ) return <div style={{fontSize:7,color:'var(--urgent)',fontWeight:800,marginTop:1}}>OCUP.</div>;
                    if(soon) return <div style={{fontSize:7,color:'var(--gold)',fontWeight:800,marginTop:1}}>PROX.</div>;
                    return null;
                  })()}
                </div>
              );
            })}
            {filteredUnits.length===0&&<div style={{textAlign:'center',padding:'20px 8px',fontSize:11,color:'var(--muted)'}}>Sin resultados</div>}
          </div>
        </div>

        {/* CONTENT */}
        <div className="ucontent">
          {selU==='ALL'?(()=>{
            const dayMs = 86400000;
            const ms = d => { const x=new Date(d).getTime(); return isFinite(x)?x:null; };
            const fmtD = d => { try { return new Date(d).toLocaleDateString('es',{day:'numeric',month:'short',year:'numeric'}); } catch(e){ return String(d).slice(0,10); } };
            const hace = d => { const t0=ms(d); if(!t0) return 'sin registro'; const n=Math.floor((Date.now()-t0)/dayMs);
              return n<=0?'hoy':n===1?'ayer':n<30?`hace ${n} días`:n<365?`hace ${Math.round(n/30)} meses`:`hace ${(n/365).toFixed(1)} años`; };
            const doneDate = t => {
              const h=(t.history||[]).filter(x=>/completado/i.test(x.action||'')).map(x=>x.date).filter(Boolean).sort();
              return h.length ? h[h.length-1] : t.createdAt;
            };
            const catIco = c => ({electricidad:'⚡','plomería':'🚿',plomeria:'🚿',aires:'❄️',hvac:'❄️',
              pintura:'🎨','cerrajería':'🔑',cerrajeria:'🔑',mantenimiento:'🔧',limpieza:'🧹',
              electrodomesticos:'🔌','carpintería':'🪚',carpinteria:'🪚'})[c] || '🔩';

            const activas   = tasks.filter(t=>t.status!=='completado');
            const urgentes  = activas.filter(t=>t.priority==='urgente');
            const vencidas  = activas.filter(t=>t.dueDate && new Date(t.dueDate) < new Date());

            // Reincidencias en toda la propiedad (mismo criterio que por unidad)
            const VENTANA = 45;
            const raiz = w => w.slice(0,5);
            const norm = x => String(x||'').toLowerCase()
              .normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ')
              .split(/\s+/).filter(w=>w.length>3);
            const GENERICAS = new Set(['para','cambio','cambi','revis','gener','unida','casa','apto','desde',
              'hasta','sobre','todo','todos','limpi','insta','arreg','repar','coloc','nuevo','nueva','princ',
              'segun','prime','cuart','frent','trase','compl','manten']);
            const parecidos = (a,b) => {
              const A=[...new Set(norm(a).map(raiz))], B=[...new Set(norm(b).map(raiz))];
              if(!A.length||!B.length) return false;
              const c=A.filter(w=>B.includes(w));
              if(!c.length) return false;
              return c.filter(w=>!GENERICAS.has(w)).length>=1 || c.length>=2;
            };
            const reincPorUnidad = {};
            UNIT_IDS.filter(u=>!vendidaHoy(u)).forEach(uid=>{
              const ut = tasks.filter(t=>t.unitId===uid);
              const cats = [...new Set(ut.map(t=>t.category||'otro'))];
              const ya = new Set(); let n = 0; let ultima = null;
              cats.forEach(cat=>{
                const d = ut.filter(t=>(t.category||'otro')===cat)
                  .map(t=>({...t,_ini:ms(t.createdAt),_fin:t.status==='completado'?ms(doneDate(t)):null}))
                  .filter(t=>t._ini).sort((a,b)=>a._ini-b._ini);
                for(let j=0;j<d.length;j++){
                  const b=d[j]; if(ya.has(b.id)) continue;
                  for(let i=j-1;i>=0;i--){
                    const a=d[i];
                    if(!a._fin || b._ini<=a._fin) continue;
                    if(Math.round((b._ini-a._fin)/dayMs) > VENTANA) break;
                    if(!parecidos(a.title,b.title)) continue;
                    n++; ya.add(b.id);
                    if(!ultima || b._ini > ultima) ultima = b._ini;
                    break;
                  }
                }
              });
              if (n>0) reincPorUnidad[uid] = { n, ultima };
            });
            const reincList = Object.entries(reincPorUnidad).sort((a,b)=>b[1].n-a[1].n);

            // Categorías en toda la propiedad
            const cats = {};
            tasks.forEach(t=>{ const c=t.category||'otro'; if(!cats[c])cats[c]={n:0,activas:0}; cats[c].n++;
              if(t.status!=='completado') cats[c].activas++; });
            const catList = Object.entries(cats).sort((a,b)=>b[1].n-a[1].n);
            const maxCat = Math.max(1,...catList.map(([,v])=>v.n));

            // Estado por unidad: carga activa y última actividad
            const porUnidad = UNIT_IDS.filter(u=>!vendidaHoy(u)).map(uid=>{
              const ut = tasks.filter(t=>t.unitId===uid);
              const act = ut.filter(t=>t.status!=='completado');
              const fechas = ut.map(t=>ms(t.status==='completado'?doneDate(t):t.createdAt)).filter(Boolean);
              return { uid, total:ut.length, activas:act.length,
                       urgentes:act.filter(t=>t.priority==='urgente').length,
                       ultima: fechas.length?Math.max(...fechas):null,
                       reinc: reincPorUnidad[uid]?.n || 0 };
            });
            const maxAct = Math.max(1,...porUnidad.map(u=>u.activas));
            const sinActividad = porUnidad.filter(u=>!u.ultima || (Date.now()-u.ultima)/dayMs > 60)
              .sort((a,b)=>(a.ultima||0)-(b.ultima||0));

            // Últimas completadas de toda la propiedad
            const recientes = tasks.filter(t=>t.status==='completado')
              .map(t=>({...t,_done:doneDate(t)}))
              .sort((a,b)=>(ms(b._done)||0)-(ms(a._done)||0)).slice(0,12);

            return (
              <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
                <div style={{background:'var(--dark2)',padding:'14px 16px 12px',borderBottom:'1px solid var(--border)',flexShrink:0}}>
                  <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',gap:10}}>
                    <div style={{minWidth:0}}>
                      <div style={{fontFamily:'var(--serif)',fontSize:20,fontWeight:700,color:'#fff',lineHeight:1.1}}>Resumen general</div>
                      <div style={{fontSize:11,color:'rgba(255,255,255,.4)',marginTop:2}}>
                        {UNIT_IDS.filter(id=>!vendidaHoy(id)).length} unidades · {tasks.length} tareas registradas
                      </div>
                    </div>
                    {isAdmin&&<button onClick={exportPortfolioIncomePDF} title="Informe de ingresos de toda la propiedad"
                      style={{background:'rgba(45,110,78,.12)',color:'var(--done)',border:'1px solid rgba(45,110,78,.3)',
                        borderRadius:8,padding:'7px 10px',fontSize:10,fontWeight:800,cursor:'pointer',flexShrink:0}}>💰 PDF</button>}
                  </div>
                  <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:6,marginTop:10}}>
                    {[
                      {n:urgentes.length,  l:'Urgentes',  c:'var(--urgent)'},
                      {n:activas.length,   l:'Activas',   c:'var(--gold)'},
                      {n:vencidas.length,  l:'Vencidas',  c:'#c9963a'},
                      {n:reincList.reduce((s,[,v])=>s+v.n,0), l:'Reincidencias', c:'var(--urgent)'},
                    ].map((k,i)=>(
                      <div key={i} style={{background:'rgba(255,255,255,.06)',border:'1px solid rgba(255,255,255,.08)',borderRadius:10,padding:'8px 6px',textAlign:'center'}}>
                        <div style={{fontSize:18,fontWeight:800,fontFamily:'var(--serif)',color:k.c,lineHeight:1}}>{k.n}</div>
                        <div style={{fontSize:8,color:'rgba(255,255,255,.4)',textTransform:'uppercase',letterSpacing:.4,marginTop:4,fontWeight:700,lineHeight:1.1}}>{k.l}</div>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{flex:1,overflowY:'auto',padding:'14px 14px 30px',display:'flex',flexDirection:'column',gap:16}} className="hide-scroll">

                  {reincList.length>0&&(
                    <div>
                      <div className="dash-section-title" style={{marginBottom:8,color:'var(--urgent)'}}>⚠ Unidades con fallas repetidas</div>
                      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(190px,1fr))',gap:7}}>
                        {reincList.map(([uid,v])=>(
                          <div key={uid} onClick={()=>{setSelU(Number(uid));setUTab('historial');}}
                            style={{display:'flex',alignItems:'center',gap:9,background:'rgba(184,50,50,.07)',
                              border:'1px solid rgba(184,50,50,.25)',borderRadius:10,padding:'9px 11px',cursor:'pointer'}}>
                            <span style={{fontSize:11,fontWeight:800,color:'var(--urgent)',background:'rgba(184,50,50,.12)',padding:'3px 8px',borderRadius:6,flexShrink:0}}>{uname(Number(uid))}</span>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:12,fontWeight:800,color:'var(--urgent)'}}>{v.n} repetida{v.n!==1?'s':''}</div>
                              <div style={{fontSize:9,color:'var(--muted)'}}>última {hace(v.ultima)}</div>
                            </div>
                            <span style={{color:'var(--muted)',fontSize:14}}>›</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="dash-section-title" style={{marginBottom:8}}>Carga por unidad</div>
                    <div style={{display:'flex',flexDirection:'column',gap:5}}>
                      {porUnidad.filter(u=>u.total>0).sort((a,b)=>b.activas-a.activas||b.total-a.total).map(u=>(
                        <div key={u.uid} onClick={()=>{setSelU(u.uid);setUTab('tasks');}}
                          style={{display:'flex',alignItems:'center',gap:9,cursor:'pointer'}}>
                          <div style={{width:74,flexShrink:0}}>
                            <div style={{fontSize:11,fontWeight:700,color:'var(--gold)'}}>{uname(u.uid)}</div>
                            <div style={{fontSize:8.5,color:'var(--muted)'}}>{hace(u.ultima)}</div>
                          </div>
                          <div style={{flex:1,height:7,background:'var(--border)',borderRadius:4,overflow:'hidden',minWidth:20}}>
                            <div style={{height:'100%',width:(u.activas/maxAct*100)+'%',borderRadius:4,
                              background:u.urgentes>0?'var(--urgent)':u.activas>0?'var(--gold)':'transparent'}}/>
                          </div>
                          <div style={{width:78,flexShrink:0,textAlign:'right',fontSize:10,color:'var(--muted)'}}>
                            <strong style={{fontSize:12,color:u.activas>0?'var(--text)':'var(--muted)'}}>{u.activas}</strong> act.
                            {u.urgentes>0&&<span style={{color:'var(--urgent)',fontWeight:800}}> · {u.urgentes}⚠</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="dash-section-title" style={{marginBottom:8}}>Qué falla más en toda la propiedad</div>
                    <div style={{display:'flex',flexDirection:'column',gap:6}}>
                      {catList.map(([c,v])=>(
                        <div key={c} style={{display:'flex',alignItems:'center',gap:9}}>
                          <span style={{fontSize:14,width:20,flexShrink:0,textAlign:'center'}}>{catIco(c)}</span>
                          <div style={{width:96,flexShrink:0,fontSize:11,fontWeight:700,color:'var(--text)',textTransform:'capitalize',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{c}</div>
                          <div style={{flex:1,height:7,background:'var(--border)',borderRadius:4,overflow:'hidden',minWidth:20}}>
                            <div style={{height:'100%',width:(v.n/maxCat*100)+'%',borderRadius:4,background:v.activas>0?'var(--gold)':'rgba(139,115,85,.5)'}}/>
                          </div>
                          <div style={{width:56,flexShrink:0,textAlign:'right'}}>
                            <span style={{fontSize:13,fontWeight:800,color:'var(--text)'}}>{v.n}</span>
                            {v.activas>0&&<span style={{fontSize:9,color:'var(--gold)',fontWeight:700}}> · {v.activas}</span>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {sinActividad.length>0&&(
                    <div>
                      <div className="dash-section-title" style={{marginBottom:8}}>👁 Sin actividad hace más de 60 días</div>
                      <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                        {sinActividad.map(u=>(
                          <div key={u.uid} onClick={()=>{setSelU(u.uid);setUTab('tasks');}}
                            style={{display:'flex',alignItems:'center',gap:7,background:'var(--surface)',border:'1px solid var(--border)',
                              borderRadius:9,padding:'6px 10px',cursor:'pointer'}}>
                            <span style={{fontSize:10,fontWeight:800,color:'var(--gold)'}}>{uname(u.uid)}</span>
                            <span style={{fontSize:9,color:'var(--muted)'}}>{u.ultima?hace(u.ultima):'sin tareas'}</span>
                          </div>
                        ))}
                      </div>
                      <div style={{fontSize:9,color:'var(--muted)',marginTop:6,fontStyle:'italic'}}>Quizás merezcan una inspección.</div>
                    </div>
                  )}

                  {recientes.length>0&&(
                    <div>
                      <div className="dash-section-title" style={{marginBottom:8}}>Últimas completadas</div>
                      <div style={{display:'flex',flexDirection:'column',gap:5}}>
                        {recientes.map(t=>(
                          <div key={t.id} onClick={()=>setEditT(t)}
                            style={{display:'flex',gap:10,alignItems:'center',background:'var(--surface)',
                              border:'1px solid var(--border)',borderRadius:11,padding:'8px 11px',cursor:'pointer'}}>
                            <span style={{fontSize:9,fontWeight:800,color:'var(--gold)',background:'rgba(201,150,58,.1)',
                              padding:'3px 8px',borderRadius:6,flexShrink:0}}>{uname(t.unitId)}</span>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:12,fontWeight:650,color:'var(--text)',lineHeight:1.3,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{t.title}</div>
                              <div style={{fontSize:9.5,color:'var(--muted)',marginTop:2}}>
                                {catIco(t.category)} {t.category||'otro'}{t.assignee?` · ${t.assignee}`:''} · {fmtD(t._done)}
                              </div>
                            </div>
                            <Ic d={D.check} sz={14} col="var(--done)"/>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })():<>
          {/* Unit header */}
          <div style={{background:'var(--dark2)',margin:'-0px',padding:'14px 16px 12px',borderBottom:'1px solid var(--border)',marginBottom:12}}>
            <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',marginBottom:6}}>
              <div style={{flex:1}}>
                <div style={{fontFamily:'var(--serif)',fontSize:20,fontWeight:700,color:'#fff',lineHeight:1.1}}>{uname(selU)}</div>
                <div style={{fontSize:11,color:'rgba(255,255,255,.4)',marginTop:2}}>
                  {unitActive.length>0?`${unitActive.length} tarea${unitActive.length!==1?'s':''} activa${unitActive.length!==1?'s':''}`:'Sin tareas activas'}
                  {unitDone.length>0&&` · ${unitDone.length} completada${unitDone.length!==1?'s':''}`}
                </div>
                {vendidaHoy(selU)&&(
                  <div style={{marginTop:6,fontSize:11,fontWeight:700,color:'var(--gold)',background:'rgba(201,150,58,.12)',border:'1px solid rgba(201,150,58,.3)',borderRadius:8,padding:'6px 10px',lineHeight:1.4}}>
                    🏷️ Vendida el {fechaLarga(UNIDADES_VENDIDAS[selU])}. Desde esa fecha es del nuevo propietario; se conserva el historial hasta entonces.
                  </div>
                )}
                {reservations.length>0&&!vendidaHoy(selU)&&(()=>{
                  const now=new Date();
                  const mStart=new Date(now.getFullYear(),now.getMonth(),1);
                  const mEnd=new Date(now.getFullYear(),now.getMonth()+1,0);
                  const daysInMonth=mEnd.getDate();
                  let occ=0;
                  reservations.filter(r=>r.unitId===selU).forEach(r=>{
                    const s=r.checkIn<mStart?mStart:r.checkIn;
                    const e=r.checkOut>mEnd?mEnd:r.checkOut;
                    if(s<e) occ+=(e-s)/(1000*60*60*24);
                  });
                  const pct=Math.round(occ/daysInMonth*100);
                  const isOccNow=reservations.some(r=>r.unitId===selU&&r.checkIn<=now&&r.checkOut>=now);
                  return (
                    <div style={{marginTop:6,display:'flex',alignItems:'center',gap:8}}>
                      <div style={{flex:1,height:3,borderRadius:2,background:'rgba(255,255,255,.1)',overflow:'hidden'}}>
                        <div style={{height:'100%',borderRadius:2,background:pct>70?'var(--done)':pct>40?'var(--gold)':'var(--urgent)',width:pct+'%'}}/>
                      </div>
                      <div style={{fontSize:10,fontWeight:800,color:'rgba(255,255,255,.5)',whiteSpace:'nowrap'}}>{pct}% mes</div>
                      {isOccNow&&<div style={{fontSize:9,fontWeight:800,color:'var(--urgent)',background:'rgba(184,50,50,.2)',padding:'1px 6px',borderRadius:6}}>OCUPADA</div>}
                    </div>
                  );
                })()}
              </div>
              <div style={{display:'flex',gap:6}}>
                {isAdmin&&<button onClick={exportUnitIncomePDF} title="Informe de ingresos para venta/inversores" style={{background:'rgba(45,110,78,.12)',color:'var(--done)',border:'1px solid rgba(45,110,78,.3)',borderRadius:8,padding:'7px 10px',fontSize:10,fontWeight:800,cursor:'pointer',flexShrink:0}}>💰 PDF</button>}
                {isAdmin&&<button onClick={exportUnitPDF} style={{background:'rgba(201,150,58,.15)',color:'var(--gold)',border:'1px solid rgba(201,150,58,.3)',borderRadius:8,padding:'7px 10px',fontSize:10,fontWeight:800,cursor:'pointer',flexShrink:0}}>PDF</button>}
                {!vendidaHoy(selU)&&<button onClick={()=>setShowNew(true)} style={{background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:8,padding:'7px 11px',fontSize:11,fontWeight:800,cursor:'pointer',display:'flex',alignItems:'center',gap:4,flexShrink:0}}>
                  <span style={{fontSize:14,lineHeight:1}}>+</span> Tarea
                </button>}
              </div>
            </div>
            {/* Accesos: siempre a la vista, es el dato que se busca en el momento */}
            {accesos!==false&&!vendidaHoy(selU)&&(()=>{
              const a = accesoDe(selU);
              const copiar = (txt,lbl) => {
                if (!txt) return;
                try { navigator.clipboard.writeText(txt); } catch(e) {}
              };
              const campo = (lbl, val, secreto) => (
                <div onClick={()=>copiar(val)} title={val?'Tocar para copiar':''}
                  style={{flex:1,minWidth:96,background:'rgba(255,255,255,.06)',border:'1px solid rgba(255,255,255,.1)',
                    borderRadius:9,padding:'6px 10px',cursor:val?'pointer':'default'}}>
                  <div style={{fontSize:8,color:'rgba(255,255,255,.4)',textTransform:'uppercase',letterSpacing:.6,fontWeight:700}}>{lbl}</div>
                  <div style={{fontSize:13,fontWeight:700,color:val?'var(--gold2)':'rgba(255,255,255,.25)',
                    fontFamily:'monospace',letterSpacing:.5,marginTop:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                    {!val ? '—' : (secreto && !verClaves) ? '••••••' : val}
                  </div>
                </div>
              );
              return (
                <div style={{display:'flex',gap:6,alignItems:'stretch',marginBottom:8,flexWrap:'wrap'}}>
                  {campo('PIN puerta', a?.doorPin, true)}
                  {campo('Red wifi', a?.wifiName, false)}
                  {campo('Clave wifi', a?.wifiPass, true)}
                  <div style={{display:'flex',gap:5,alignItems:'center'}}>
                    <button onClick={()=>setVerClaves(v=>!v)} title={verClaves?'Ocultar':'Mostrar'}
                      style={{background:'rgba(255,255,255,.06)',border:'1px solid rgba(255,255,255,.1)',
                        borderRadius:9,color:'rgba(255,255,255,.6)',padding:'7px 10px',fontSize:14,cursor:'pointer'}}>
                      {verClaves?'🙈':'👁'}
                    </button>
                    <button onClick={()=>setAccForm({unitId:selU, doorPin:a?.doorPin||'', wifiName:a?.wifiName||'',
                      wifiPass:a?.wifiPass||'', notes:a?.notes||''})}
                      title="Editar accesos"
                      style={{background:'rgba(201,150,58,.15)',border:'1px solid rgba(201,150,58,.3)',
                        borderRadius:9,color:'var(--gold)',padding:'7px 10px',fontSize:12,fontWeight:800,cursor:'pointer'}}>
                      ✎
                    </button>
                  </div>
                  {a?.notes&&(
                    <div style={{width:'100%',fontSize:10,color:'rgba(255,255,255,.45)',marginTop:1}}>{a.notes}</div>
                  )}
                </div>
              );
            })()}

            {/* Category pills */}
            {Object.keys(catCounts).length>0&&(
              <div style={{display:'flex',gap:5,flexWrap:'wrap'}}>
                {Object.entries(catCounts).map(([cat,n])=>(
                  <div key={cat} style={{fontSize:9,fontWeight:700,color:'rgba(255,255,255,.5)',background:'rgba(255,255,255,.07)',padding:'2px 7px',borderRadius:10,letterSpacing:.3,textTransform:'capitalize'}}>
                    {cat} ({n})
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Tabs: Tareas / Fotos / Disponibilidad */}
          <div style={{display:'flex',borderBottom:'1px solid var(--border)',marginBottom:12}}>
            {[['tasks','Tareas'],['historial','Historial'],['photos','Fotos'],['availability','Reservas'],['preventivo','Preventivo']].map(([id,lbl])=>(
              <button key={id} onClick={()=>setUTab(id)} style={{
                flex:1,padding:'8px 4px',fontSize:12,fontWeight:700,border:'none',background:'none',
                color:uTab===id?'var(--gold)':'var(--muted)',cursor:'pointer',
                borderBottom:uTab===id?'2px solid var(--gold)':'2px solid transparent',
                transition:'all .15s'
              }}>{lbl}</button>
            ))}
          </div>

          {/* Level filters - only in tasks tab */}
          {uTab==='tasks'&&<div style={{display:'flex',gap:5,marginBottom:12,paddingLeft:2,flexWrap:'wrap'}}>
            {[['all','Todos'],['N1','N1'],['N2','N2'],['N3','N3']].map(([id,lbl])=>{
              const [c,bg]=id==='all'?['var(--muted)','transparent']:(LEVEL_COLORS[id]||['var(--muted)','transparent']);
              return (
                <button key={id} style={{padding:'5px 12px',borderRadius:7,fontSize:11,fontWeight:700,border:'1.5px solid',cursor:'pointer',transition:'all .12s',
                  background:lvl===id?bg:'transparent',borderColor:lvl===id?c:'var(--border)',color:lvl===id?c:'var(--muted)'
                }} onClick={()=>setLvl(id)}>{lbl}</button>
              );
            })}
          </div>}

          {uTab==='historial'?(()=>{
            const dayMs = 86400000;
            const unitTasks = tasks.filter(t=>t.unitId===selU);
            if (unitTasks.length===0) return (
              <div className="empty" style={{padding:'28px 0'}}>
                <div style={{fontSize:30,marginBottom:8}}>📋</div>
                <div className="empty-t" style={{fontSize:17}}>Sin historial</div>
                <div className="empty-s">Esta unidad no tiene tareas registradas.</div>
              </div>
            );

            // Fecha de cierre: última entrada del historial que marca completado
            const doneDate = t => {
              const h=(t.history||[]).filter(x=>/completado/i.test(x.action||'')).map(x=>x.date).filter(Boolean).sort();
              return h.length ? h[h.length-1] : t.createdAt;
            };
            const ms = d => { const x=new Date(d).getTime(); return isFinite(x)?x:null; };
            const fmtD = d => { try { return new Date(d).toLocaleDateString('es',{day:'numeric',month:'short',year:'numeric'}); } catch(e){ return String(d).slice(0,10); } };
            const hace = d => { const t0=ms(d); if(!t0) return ''; const n=Math.floor((Date.now()-t0)/dayMs);
              return n<=0?'hoy':n===1?'ayer':n<30?`hace ${n} días`:n<365?`hace ${Math.round(n/30)} meses`:`hace ${(n/365).toFixed(1)} años`; };

            const completadas = unitTasks.filter(t=>t.status==='completado')
              .map(t=>({...t,_done:doneDate(t)}))
              .sort((a,b)=>(ms(b._done)||0)-(ms(a._done)||0));

            // ── 1) Qué categoría falla más ──
            const cats = {};
            unitTasks.forEach(t=>{
              const c = t.category || 'otro';
              if (!cats[c]) cats[c] = { n:0, ultima:null, activas:0 };
              cats[c].n++;
              if (t.status!=='completado') cats[c].activas++;
              const f = t.status==='completado' ? doneDate(t) : t.createdAt;
              if (!cats[c].ultima || (ms(f)||0) > (ms(cats[c].ultima)||0)) cats[c].ultima = f;
            });
            const catList = Object.entries(cats).sort((a,b)=>b[1].n-a[1].n);
            const maxCat = Math.max(1, ...catList.map(([,v])=>v.n));

            // ── 2) Reincidencias ──
            // Misma categoría reabierta poco después de haberse cerrado: no es
            // mantenimiento normal, es una reparación que no resolvió el problema.
            const VENTANA = 45; // días
            // Compartir categoría NO alcanza: "Electricidad" agrupa cambios de
            // bombillo con instalaciones de lámpara, que no son la misma falla.
            // Se exige que los títulos coincidan de verdad.
            const raiz = w => w.slice(0,5); // tolera singular/plural y conjugaciones
            const norm = x => String(x||'').toLowerCase()
              .normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ')
              .split(/\s+/).filter(w=>w.length>3);
            // Verbos y adjetivos que aparecen en cualquier tarea: por sí solos no
            // indican que sea la misma falla.
            const GENERICAS = new Set(['para','cambio','cambi','revis','gener','unida','casa','apto','desde',
              'hasta','sobre','todo','todos','limpi','insta','arreg','repar','coloc','nuevo','nueva','princ',
              'segun','prime','cuart','frent','trase','compl','manten']);
            const parecidos = (a,b) => {
              const A = [...new Set(norm(a).map(raiz))];
              const B = [...new Set(norm(b).map(raiz))];
              if (!A.length || !B.length) return false;
              const comunes = A.filter(w=>B.includes(w));
              if (!comunes.length) return false;
              // Una sola palabra en común alcanza si es específica (persiana,
              // bombillo, tubería); si es genérica, hacen falta dos.
              const especificas = comunes.filter(w=>!GENERICAS.has(w));
              return especificas.length >= 1 || comunes.length >= 2;
            };
            const reinc = [];
            const yaContada = new Set(); // cada tarea reaparece una sola vez
            catList.forEach(([cat])=>{
              const delCat = unitTasks.filter(t=>(t.category||'otro')===cat)
                .map(t=>({...t,_ini:ms(t.createdAt),_fin:t.status==='completado'?ms(doneDate(t)):null}))
                .filter(t=>t._ini).sort((a,b)=>a._ini-b._ini);
              for (let j=0;j<delCat.length;j++){
                const b = delCat[j];
                if (yaContada.has(b.id)) continue;
                // Buscar hacia atrás la anterior más cercana que ya estaba cerrada
                for (let i=j-1;i>=0;i--){
                  const a = delCat[i];
                  if (!a._fin || b._ini <= a._fin) continue;
                  const dias = Math.round((b._ini - a._fin)/dayMs);
                  if (dias > VENTANA) break;
                  if (!parecidos(a.title, b.title)) continue;
                  reinc.push({ cat, dias, a, b });
                  yaContada.add(b.id);
                  break;
                }
              }
            });
            reinc.sort((x,y)=>x.dias-y.dias);

            const catIco = c => ({electricidad:'⚡','plomería':'🚿',plomeria:'🚿',aires:'❄️',hvac:'❄️',
              pintura:'🎨','cerrajería':'🔑',cerrajeria:'🔑',mantenimiento:'🔧',limpieza:'🧹',
              electrodomesticos:'🔌','carpintería':'🪚',carpinteria:'🪚'})[c] || '🔩';

            return (
              <div style={{display:'flex',flexDirection:'column',gap:16,paddingBottom:20}}>

                {/* Reincidencias primero: es la señal que exige acción */}
                {reinc.length>0&&(
                  <div>
                    <div className="dash-section-title" style={{marginBottom:8,color:'var(--urgent)'}}>
                      ⚠ Fallas que volvieron ({reinc.length})
                    </div>
                    <div style={{display:'flex',flexDirection:'column',gap:6}}>
                      {reinc.map((r,i)=>(
                        <div key={i} style={{background:'rgba(184,50,50,.06)',border:'1px solid rgba(184,50,50,.25)',
                          borderRadius:10,padding:'9px 12px'}}>
                          <div style={{display:'flex',alignItems:'center',gap:7,marginBottom:3,flexWrap:'wrap'}}>
                            <span style={{fontSize:13}}>{catIco(r.cat)}</span>
                            <span style={{fontSize:11,fontWeight:800,color:'var(--urgent)',textTransform:'capitalize'}}>{r.cat}</span>
                            <span style={{fontSize:10,fontWeight:700,color:'var(--urgent)',background:'rgba(184,50,50,.12)',padding:'1px 7px',borderRadius:6}}>
                              reabierta a los {r.dias} día{r.dias!==1?'s':''}
                            </span>
                          </div>
                          <div onClick={()=>setEditT(r.a)} style={{fontSize:11,color:'var(--muted)',cursor:'pointer',lineHeight:1.4}}>
                            <span style={{color:'var(--muted)'}}>Se cerró:</span> {r.a.title} <span style={{opacity:.6}}>· {fmtD(doneDate(r.a))}</span>
                          </div>
                          <div onClick={()=>setEditT(r.b)} style={{fontSize:11.5,color:'var(--text)',fontWeight:600,cursor:'pointer',lineHeight:1.4,marginTop:2}}>
                            <span style={{color:'var(--muted)',fontWeight:400}}>Volvió:</span> {r.b.title} <span style={{opacity:.6,fontWeight:400}}>· {fmtD(r.b.createdAt)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div style={{fontSize:9,color:'var(--muted)',marginTop:6,fontStyle:'italic'}}>
                      Tareas con el mismo asunto reabiertas dentro de los {VENTANA} días de haberse cerrado la anterior.
                    </div>
                  </div>
                )}

                {/* Categorías */}
                <div>
                  <div className="dash-section-title" style={{marginBottom:8}}>Qué falla más</div>
                  <div style={{display:'flex',flexDirection:'column',gap:6}}>
                    {catList.map(([c,v])=>(
                      <div key={c} style={{display:'flex',alignItems:'center',gap:9}}>
                        <span style={{fontSize:14,width:20,flexShrink:0,textAlign:'center'}}>{catIco(c)}</span>
                        <div style={{width:96,flexShrink:0,minWidth:0}}>
                          <div style={{fontSize:11,fontWeight:700,color:'var(--text)',textTransform:'capitalize',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{c}</div>
                          <div style={{fontSize:9,color:'var(--muted)'}}>{hace(v.ultima)}</div>
                        </div>
                        <div style={{flex:1,height:7,background:'var(--border)',borderRadius:4,overflow:'hidden',minWidth:20}}>
                          <div style={{height:'100%',width:(v.n/maxCat*100)+'%',borderRadius:4,
                            background:v.activas>0?'var(--gold)':'rgba(139,115,85,.5)'}}/>
                        </div>
                        <div style={{flexShrink:0,textAlign:'right',width:56}}>
                          <span style={{fontSize:13,fontWeight:800,color:'var(--text)'}}>{v.n}</span>
                          {v.activas>0&&<span style={{fontSize:9,color:'var(--gold)',fontWeight:700}}> · {v.activas} act.</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Historial cronológico */}
                <div>
                  <div className="dash-section-title" style={{marginBottom:8}}>
                    Historial · {completadas.length} completada{completadas.length!==1?'s':''}
                  </div>
                  {completadas.length===0?(
                    <div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'10px 0'}}>Todavía no hay tareas completadas.</div>
                  ):(
                    <div style={{display:'flex',flexDirection:'column',gap:5}}>
                      {completadas.map(t=>{
                        const dur = (ms(t._done)&&ms(t.createdAt)) ? Math.round((ms(t._done)-ms(t.createdAt))/dayMs) : null;
                        const foto = t.photoComplete || t.photoStart;
                        return (
                          <div key={t.id} onClick={()=>setEditT(t)}
                            style={{display:'flex',gap:10,alignItems:'center',background:'var(--surface)',
                              border:'1px solid var(--border)',borderRadius:11,padding:'8px 11px',cursor:'pointer'}}>
                            <div style={{width:44,flexShrink:0,textAlign:'center'}}>
                              <div style={{fontSize:10,fontWeight:800,color:'var(--gold)',lineHeight:1.2}}>{fmtD(t._done).split(' ')[0]}</div>
                              <div style={{fontSize:9,color:'var(--muted)',textTransform:'capitalize'}}>{fmtD(t._done).split(' ').slice(1).join(' ').replace('de ','')}</div>
                            </div>
                            <div style={{width:1,alignSelf:'stretch',background:'var(--border)',flexShrink:0}}/>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:12,fontWeight:650,color:'var(--text)',lineHeight:1.3}}>{t.title}</div>
                              <div style={{fontSize:9.5,color:'var(--muted)',marginTop:2,display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}>
                                <span style={{textTransform:'capitalize'}}>{catIco(t.category)} {t.category||'otro'}</span>
                                {t.assignee&&<span>· {t.assignee}</span>}
                                {dur!=null&&dur>=0&&<span>· resuelta en {dur===0?'el día':`${dur} día${dur!==1?'s':''}`}</span>}
                              </div>
                            </div>
                            {foto&&<img src={foto} alt="" loading="lazy"
                              style={{width:36,height:36,borderRadius:8,objectFit:'cover',flexShrink:0,border:'1px solid var(--border)'}}/>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })():uTab==='preventivo'?(()=>{
            if (maintTemplates===null) return (
              <div style={{fontSize:11,color:'var(--muted)',background:'var(--surface)',border:'1px dashed var(--border)',borderRadius:10,padding:'12px'}}>
                El mantenimiento preventivo requiere actualizar el backend (tabla maint_templates + endpoints).
              </div>
            );
            const dayMs=86400000;
            const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
            const hoy = new Date();
            const doneDate = t => {
              const h=(t.history||[]).filter(x=>/completado/i.test(x.action||'')).map(x=>x.date).sort();
              return h.length?h[h.length-1]:t.createdAt;
            };
            // Plantillas que aplican a la unidad seleccionada
            const tpls = (maintTemplates||[]).filter(t=>t.active&&t.unitIds.includes(selU));
            const norm = s => String(s||'').toLowerCase().replace(/\s+/g,' ').trim();
            const estado = tpl => {
              // Última vez que se completó esta plantilla en esta unidad (título normalizado)
              const hechas = tasks.filter(t=>t.unitId===selU&&t.status==='completado'&&norm(t.title)===norm(tpl.title))
                                  .map(t=>new Date(doneDate(t)).getTime()).filter(n=>isFinite(n)).sort((a,b)=>b-a);
              const ultima = hechas[0]||null;
              // ¿Ya hay una tarea abierta?
              const abierta = tasks.find(t=>t.unitId===selU&&t.status!=='completado'&&norm(t.title)===norm(tpl.title));
              const proxima = ultima ? new Date(ultima + tpl.intervalDays*dayMs) : null;
              const diasRest = proxima ? Math.ceil((proxima-hoy)/dayMs) : null;
              return { ultima, abierta, proxima, diasRest, vencida: ultima ? diasRest<=0 : true };
            };
            const crearTarea = async (tpl) => {
              setTplBusy('t'+tpl.id);
              const payload = {
                unitId:selU, level:'N1', category:tpl.category||'mantenimiento',
                title:tpl.title, description:tpl.description||'',
                priority:'programado', type:'preventivo', status:'pendiente',
                assignee:tpl.assignee||'', dueDate:iso(hoy),
              };
              await authFetch('/tasks',{method:'POST',body:JSON.stringify(payload)});
              await reloadTasks();
              setTplBusy('');
            };
            const guardar = async () => {
              if(!tplForm.title.trim()||!tplForm.intervalDays||tplForm.unitIds.length===0){alert('Faltan datos: título, intervalo y al menos una unidad.');return;}
              setTplBusy('save');
              const r = await saveMaintTemplate({...tplForm, intervalDays:Number(tplForm.intervalDays)});
              setTplBusy('');
              if(r.ok){ setTplForm(null); fetchMaintTemplates(); } else alert('No se pudo guardar.');
            };
            const borrar = async (id) => {
              if(!confirm('¿Borrar esta plantilla? Las tareas ya creadas no se tocan.'))return;
              const r = await deleteMaintTemplate(id);
              if(r.ok) fetchMaintTemplates();
            };
            const fmtD = ms => new Date(ms).toLocaleDateString('es',{day:'numeric',month:'short',year:'2-digit'});

            return (
              <div style={{display:'flex',flexDirection:'column',gap:14}}>
                {/* Estado de la unidad seleccionada */}
                <div>
                  <div className="dash-section-title" style={{marginBottom:8}}>🔄 Preventivo · {uname(selU)}</div>
                  {tpls.length===0?(
                    <div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'10px 0'}}>Sin plantillas asignadas a esta unidad</div>
                  ):(
                    <div style={{display:'flex',flexDirection:'column',gap:6}}>
                      {tpls.map(tpl=>{
                        const st = estado(tpl);
                        const col = st.abierta?'var(--muted)':st.vencida?'var(--urgent)':(st.diasRest<=14?'var(--gold)':'var(--done)');
                        const txt = st.abierta?'Tarea abierta'
                          : !st.ultima?'Nunca realizado'
                          : st.vencida?`Vencido hace ${Math.abs(st.diasRest)} días`
                          : `En ${st.diasRest} días`;
                        return (
                          <div key={tpl.id} style={{background:'var(--surface)',border:'1px solid var(--border)',borderLeft:`3px solid ${col}`,borderRadius:10,padding:'9px 12px',display:'flex',alignItems:'center',gap:10}}>
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:12,fontWeight:700,color:'var(--text)'}}>{tpl.title}</div>
                              <div style={{fontSize:9,color:'var(--muted)',marginTop:2}}>
                                cada {tpl.intervalDays} días{tpl.assignee?` · ${tpl.assignee}`:''}
                                {st.ultima?` · última: ${fmtD(st.ultima)}`:''}
                              </div>
                            </div>
                            <span style={{fontSize:9,fontWeight:800,color:col,flexShrink:0,textAlign:'right'}}>{txt}</span>
                            {!st.abierta&&(st.vencida||st.diasRest<=14)&&(
                              <button onClick={()=>crearTarea(tpl)} disabled={!!tplBusy}
                                style={{background:'var(--bg)',color:'var(--gold)',border:'1px solid var(--gold)',borderRadius:7,padding:'4px 9px',fontSize:10,fontWeight:800,cursor:'pointer',flexShrink:0}}>
                                {tplBusy==='t'+tpl.id?'...':'+ Crear'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Administrar plantillas (solo admin) */}
                {isAdmin&&(
                  <div>
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
                      <div className="dash-section-title" style={{marginBottom:0}}>Plantillas</div>
                      <button onClick={()=>setTplForm({title:'',description:'',category:'mantenimiento',intervalDays:90,assignee:'',unitIds:[selU],active:true})}
                        style={{background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:8,padding:'5px 10px',fontSize:10,fontWeight:800,cursor:'pointer'}}>+ Plantilla</button>
                    </div>
                    <div style={{display:'flex',flexDirection:'column',gap:5}}>
                      {(maintTemplates||[]).map(tpl=>(
                        <div key={tpl.id} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'8px 11px',display:'flex',alignItems:'center',gap:9,opacity:tpl.active?1:.5}}>
                          <div style={{flex:1,minWidth:0,cursor:'pointer'}} onClick={()=>setTplForm({...tpl})}>
                            <div style={{fontSize:11,fontWeight:700,color:'var(--text)'}}>{tpl.title} ✎</div>
                            <div style={{fontSize:9,color:'var(--muted)',marginTop:1}}>cada {tpl.intervalDays} días · {tpl.unitIds.length} unidad{tpl.unitIds.length!==1?'es':''}{tpl.assignee?` · ${tpl.assignee}`:''}</div>
                          </div>
                          <button onClick={()=>borrar(tpl.id)} style={{background:'none',border:'none',color:'var(--muted)',cursor:'pointer',fontSize:14,padding:'2px 4px'}}>×</button>
                        </div>
                      ))}
                      {(maintTemplates||[]).length===0&&<div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'8px 0'}}>Sin plantillas. Creá la primera con "+ Plantilla".</div>}
                    </div>
                  </div>
                )}

                {/* Modal de plantilla */}
                {tplForm&&(
                  <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&setTplForm(null)}>
                    <div style={{background:'var(--surface)',borderRadius:14,padding:'18px 16px',maxWidth:400,width:'94%',maxHeight:'85vh',overflowY:'auto'}} className="hide-scroll">
                      <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)',marginBottom:12}}>{tplForm.id?'Editar':'Nueva'} plantilla</div>
                      <div style={{display:'flex',flexDirection:'column',gap:8}}>
                        <input className="minp" value={tplForm.title} onChange={e=>setTplForm(p=>({...p,title:e.target.value}))} placeholder="Título (ej: Cambio de filtros A/C)"/>
                        <textarea className="minp" rows={3} value={tplForm.description} onChange={e=>setTplForm(p=>({...p,description:e.target.value}))} placeholder="Instrucciones / checklist" style={{resize:'vertical',fontFamily:'inherit'}}/>
                        <div style={{display:'flex',gap:8}}>
                          <div style={{flex:1}}>
                            <label style={{fontSize:9,color:'var(--muted)',fontWeight:700,textTransform:'uppercase'}}>Cada (días)</label>
                            <input className="minp" type="number" value={tplForm.intervalDays} onChange={e=>setTplForm(p=>({...p,intervalDays:e.target.value}))}/>
                          </div>
                          <div style={{flex:1}}>
                            <label style={{fontSize:9,color:'var(--muted)',fontWeight:700,textTransform:'uppercase'}}>Categoría</label>
                            <select className="minp msel" value={tplForm.category} onChange={e=>setTplForm(p=>({...p,category:e.target.value}))}>
                              {['mantenimiento','plomería','electricidad','aires','limpieza','pintura','cerrajería'].map(c=><option key={c} value={c}>{c}</option>)}
                            </select>
                          </div>
                        </div>
                        <input className="minp" value={tplForm.assignee} onChange={e=>setTplForm(p=>({...p,assignee:e.target.value}))} placeholder="Asignado a (ej: Toro)"/>
                        <div>
                          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:5}}>
                            <label style={{fontSize:9,color:'var(--muted)',fontWeight:700,textTransform:'uppercase'}}>Unidades ({tplForm.unitIds.length})</label>
                            <div style={{display:'flex',gap:5}}>
                              <button onClick={()=>setTplForm(p=>({...p,unitIds:[...UNIT_IDS]}))} style={{fontSize:9,fontWeight:700,padding:'3px 7px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg)',color:'var(--muted)',cursor:'pointer'}}>Todas</button>
                              <button onClick={()=>setTplForm(p=>({...p,unitIds:[]}))} style={{fontSize:9,fontWeight:700,padding:'3px 7px',borderRadius:6,border:'1px solid var(--border)',background:'var(--bg)',color:'var(--muted)',cursor:'pointer'}}>Ninguna</button>
                            </div>
                          </div>
                          <div style={{display:'flex',flexWrap:'wrap',gap:4}}>
                            {UNIT_IDS.map(uid=>{
                              const on = tplForm.unitIds.includes(uid);
                              return (
                                <button key={uid} onClick={()=>setTplForm(p=>({...p,unitIds:on?p.unitIds.filter(x=>x!==uid):[...p.unitIds,uid]}))}
                                  style={{fontSize:9,fontWeight:800,padding:'4px 8px',borderRadius:6,cursor:'pointer',
                                    border:`1px solid ${on?'var(--gold)':'var(--border)'}`,
                                    background:on?'rgba(201,150,58,.12)':'var(--bg)',
                                    color:on?'var(--gold)':'var(--muted)'}}>{uname(uid)}</button>
                              );
                            })}
                          </div>
                        </div>
                        {tplForm.id&&(
                          <label style={{display:'flex',alignItems:'center',gap:7,fontSize:11,color:'var(--muted)',cursor:'pointer'}}>
                            <input type="checkbox" checked={tplForm.active} onChange={e=>setTplForm(p=>({...p,active:e.target.checked}))} style={{accentColor:'#c9963a'}}/>
                            Plantilla activa
                          </label>
                        )}
                        <div style={{display:'flex',gap:8,marginTop:4}}>
                          <button onClick={()=>setTplForm(null)} style={{flex:1,background:'var(--bg)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:9,padding:'11px',fontWeight:700,fontSize:13,cursor:'pointer'}}>Cancelar</button>
                          <button onClick={guardar} disabled={tplBusy==='save'} style={{flex:2,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:9,padding:'11px',fontWeight:800,fontSize:13,cursor:'pointer'}}>
                            {tplBusy==='save'?'Guardando...':'Guardar'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })():uTab==='availability'?(
            /* AVAILABILITY TAB */
            (()=>{
              const now = new Date();
              const unitRes = reservations.filter(r=>r.unitId===selU).sort((a,b)=>a.checkIn-b.checkIn);
              const current = unitRes.filter(r=>r.checkIn<=now&&r.checkOut>=now);
              const upcoming = unitRes.filter(r=>r.checkIn>now);
              const daysUntil = d => Math.ceil((d-now)/(1000*60*60*24));
              const fmt = d => d.toLocaleDateString('es-VE',{day:'numeric',month:'short',year:'numeric'});
              const urgentTasks = tasks.filter(t=>t.unitId===selU&&t.status!=='completado'&&t.priority==='urgente');

              return (
                <div style={{display:'flex',flexDirection:'column',gap:12}}>
                  {reservations.length===0&&(
                    <div>
                      <div className="empty" style={{padding:'20px 0'}}>
                        <div style={{fontSize:32,marginBottom:8}}>📅</div>
                        <div className="empty-t" style={{fontSize:16}}>Sin datos de reservas</div>
                        <div className="empty-s">Subí el CSV de Hostaway para ver disponibilidad</div>
                      </div>
                      <label style={{display:'flex',alignItems:'center',justifyContent:'center',gap:8,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:10,padding:'11px',fontSize:12,fontWeight:800,cursor:'pointer',width:'100%'}}>
                        <span>&#128196;</span> Subir CSV de Hostaway
                        <input type="file" accept=".csv" style={{display:'none'}} onChange={e=>{
                          const file=e.target.files[0]; if(!file) return;
                          const rd=new FileReader();
                          rd.onload=ev=>{
                            const text=ev.target.result;
                            const res=parseHostawayCSV(text);
                            const canc=parseHostawayCancellationsCSV(text);
                            setReservations(res); saveReservations(res);
                            setCancellations(canc); saveCancellations(canc);
                          };
                          rd.readAsText(file);
                        }}/>
                      </label>
                    </div>
                  )}

                  {reservations.length>0&&(
                    <>
                      {/* Upload new CSV button */}
                      <label style={{display:'flex',alignItems:'center',gap:6,fontSize:10,color:'var(--muted)',cursor:'pointer',justifyContent:'flex-end'}}>
                        <span>&#8635; Actualizar CSV</span>
                        <input type="file" accept=".csv" style={{display:'none'}} onChange={e=>{
                          const file=e.target.files[0]; if(!file) return;
                          const rd=new FileReader();
                          rd.onload=ev=>{
                            const text=ev.target.result;
                            const res=parseHostawayCSV(text);
                            const canc=parseHostawayCancellationsCSV(text);
                            setReservations(res); saveReservations(res);
                            setCancellations(canc); saveCancellations(canc);
                          };
                          rd.readAsText(file);
                        }}/>
                      </label>

                      {/* Urgent task warning */}
                      {urgentTasks.length>0&&upcoming.length>0&&daysUntil(upcoming[0].checkIn)<=3&&(
                        <div style={{background:'rgba(184,50,50,.1)',border:'1.5px solid rgba(184,50,50,.3)',borderRadius:10,padding:'10px 12px',display:'flex',gap:8,alignItems:'center'}}>
                          <span style={{fontSize:18}}>⚠️</span>
                          <div>
                            <div style={{fontSize:12,fontWeight:700,color:'var(--urgent)'}}>Check-in en {daysUntil(upcoming[0].checkIn)} día{daysUntil(upcoming[0].checkIn)!==1?'s':''}</div>
                            <div style={{fontSize:10,color:'var(--muted)'}}>{urgentTasks.length} tarea{urgentTasks.length!==1?'s':''} urgente{urgentTasks.length!==1?'s':''} sin resolver</div>
                          </div>
                        </div>
                      )}

                      {/* Current occupancy */}
                      <div style={{background:current.length>0?'rgba(184,50,50,.08)':'rgba(45,110,78,.08)',border:`1.5px solid ${current.length>0?'rgba(184,50,50,.25)':'rgba(45,110,78,.25)'}`,borderRadius:10,padding:'12px 14px'}}>
                        <div style={{fontSize:11,fontWeight:800,color:current.length>0?'var(--urgent)':'var(--done)',textTransform:'uppercase',letterSpacing:.5,marginBottom:4}}>
                          {current.length>0?'🔴 Ocupada ahora':'🟢 Disponible ahora'}
                        </div>
                        {current.map((r,i)=>(
                          <div key={i}>
                            <div style={{fontSize:13,fontWeight:700,color:'var(--text)'}}>
                              {r.guest}
                              {r.isOwner&&<span style={{fontSize:8.5,fontWeight:800,color:'#8b7355',background:'rgba(139,115,85,.15)',padding:'1px 6px',borderRadius:5,marginLeft:5}}>BLOQUEO</span>}
                            </div>
                            <div style={{fontSize:10,color:'var(--muted)',marginTop:2}}>{fmt(r.checkIn)} → {fmt(r.checkOut)} · {daysUntil(r.checkOut)} días restantes</div>
                          </div>
                        ))}
                      </div>

                      {/* Upcoming */}
                      {upcoming.length>0&&(
                        <div>
                          <div style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:1.5,fontWeight:800,marginBottom:8}}>Próximas reservas</div>
                          <div style={{display:'flex',flexDirection:'column',gap:6}}>
                            {upcoming.slice(0,5).map((r,i)=>{
                              const days = daysUntil(r.checkIn);
                              const urgent = tasks.filter(t=>t.unitId===selU&&t.status!=='completado'&&t.priority==='urgente').length>0&&days<=3;
                              return (
                                <div key={i} style={{background:'var(--surface)',border:`1px solid ${urgent?'rgba(184,50,50,.3)':'var(--border)'}`,borderRadius:10,padding:'10px 12px'}}>
                                  <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',gap:6}}>
                                    <div style={{fontSize:13,fontWeight:700,color:'var(--text)',minWidth:0}}>
                                      {r.guest}
                                      {r.isOwner&&<span style={{fontSize:8.5,fontWeight:800,color:'#8b7355',background:'rgba(139,115,85,.15)',padding:'1px 6px',borderRadius:5,marginLeft:5,whiteSpace:'nowrap'}}>BLOQUEO</span>}
                                    </div>
                                    <div style={{fontSize:10,fontWeight:800,flexShrink:0,color:days<=3?'var(--urgent)':days<=7?'var(--gold)':'var(--done)',background:days<=3?'rgba(184,50,50,.1)':days<=7?'rgba(201,150,58,.1)':'rgba(45,110,78,.1)',padding:'2px 8px',borderRadius:10}}>
                                      {days===0?'Hoy':days===1?'Mañana':`En ${days}d`}
                                    </div>
                                  </div>
                                  <div style={{fontSize:10,color:'var(--muted)',marginTop:3}}>{fmt(r.checkIn)} → {fmt(r.checkOut)}</div>
                                  {r.income&&<div style={{fontSize:10,color:'var(--done)',marginTop:2,fontWeight:600}}>{r.income}</div>}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {current.length===0&&upcoming.length===0&&(
                        <div className="empty" style={{padding:'20px 0'}}>
                          <div style={{fontSize:28,marginBottom:6}}>✅</div>
                          <div className="empty-t" style={{fontSize:16}}>Sin reservas próximas</div>
                          <div className="empty-s">Esta unidad no tiene reservas futuras</div>
                        </div>
                      )}

                      {/* Historical reservations */}
                      {(()=>{
                        const past = unitRes.filter(r=>r.checkOut<now).sort((a,b)=>b.checkOut-a.checkOut);
                        if (past.length===0) return null;
                        return (
                          <div style={{marginTop:8}}>
                            <details>
                              <summary style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:1.5,fontWeight:800,cursor:'pointer',listStyle:'none',display:'flex',alignItems:'center',gap:6,padding:'6px 0'}}>
                                <span style={{flex:1,height:1,background:'var(--border)',display:'inline-block'}}/>
                                <span>Historial ({past.length})</span>
                                <span style={{flex:1,height:1,background:'var(--border)',display:'inline-block'}}/>
                              </summary>
                              <div style={{display:'flex',flexDirection:'column',gap:6,marginTop:8}}>
                                {past.map((r,i)=>{
                                  const nights = Math.round((r.checkOut-r.checkIn)/(1000*60*60*24));
                                  return (
                                    <div key={i} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'10px 12px',opacity:.75}}>
                                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start'}}>
                                        <div style={{fontSize:12,fontWeight:700,color:'var(--text)'}}>{r.guest}</div>
                                        <div style={{fontSize:10,color:'var(--muted)'}}>{nights} noche{nights!==1?'s':''}</div>
                                      </div>
                                      <div style={{fontSize:10,color:'var(--muted)',marginTop:2}}>{fmt(r.checkIn)} → {fmt(r.checkOut)}</div>
                                      {r.income&&<div style={{fontSize:10,color:'var(--done)',marginTop:2,fontWeight:600}}>{r.income}</div>}
                                    </div>
                                  );
                                })}
                              </div>
                            </details>
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              );
            })()
          ):uTab==='photos'?(
            /* PHOTOS GALLERY */
            (()=>{
              const allPhotos = tasks.filter(t=>t.unitId===selU).flatMap(t=>{
                const starts    = t.photosStart?.length    ? t.photosStart    : (t.photoStart    ? [t.photoStart]    : []);
                const completes = t.photosComplete?.length ? t.photosComplete : (t.photoComplete ? [t.photoComplete] : []);
                return [
                  ...starts.map(src=>({src, label:'Inicio', task:t})),
                  ...completes.map(src=>({src, label:'Final', task:t})),
                ];
              });
              return allPhotos.length===0
                ? <div className="empty" style={{padding:'28px 0'}}><div className="empty-icon">📷</div><div className="empty-t" style={{fontSize:18}}>Sin fotos</div><div className="empty-s">No hay fotos en las tareas de esta unidad.</div></div>
                : <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>{allPhotos.map((p,i)=>(
                    <div key={i} style={{borderRadius:10,overflow:'hidden',border:'1px solid var(--border)',cursor:'zoom-in'}} onClick={()=>setLightbox(p)}>
                      <img src={p.src} style={{width:'100%',aspectRatio:'1',objectFit:'cover',display:'block'}}/>
                      <div style={{padding:'5px 7px',background:'var(--surface)'}}>
                        <div style={{fontSize:9,fontWeight:700,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5}}>{p.label}</div>
                        <div style={{fontSize:10,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.task.title}</div>
                      </div>
                    </div>
                  ))}
                </div>;
            })()
          ):loading?<div className="spinner"/>:(
            <>
              {unitActive.length===0&&unitDone.length===0&&(
                <div className="empty" style={{padding:'28px 0'}}>
                  <div className="empty-icon"><Ic d={D.check} sz={20} col="var(--done)"/></div>
                  <div className="empty-t" style={{fontSize:18}}>Sin tareas</div>
                  <div className="empty-s">Esta unidad no tiene tareas.</div>
                </div>
              )}
              <div style={{display:'flex',flexDirection:'column',gap:7}}>
                {unitActive.map(task=>{
                  const pc=pColor(task.priority);
                  return (
                    <div key={task.id} className="tcard">
                      <div className="tbar" style={{background:pc}}/>
                      <div className="tbody" onClick={()=>setEditT(task)}>
                        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:4}}>
                          <div style={{display:'flex',gap:4,alignItems:'center'}}>
                            <span style={{fontSize:9,color:pc,fontWeight:800,background:`${pc}18`,padding:'2px 6px',borderRadius:4}}>{task.level}</span>
                            {task.category&&<span style={{fontSize:9,color:'var(--muted)',textTransform:'capitalize'}}>{task.category}</span>}
                          </div>
                          <span className="tprio" style={{color:pc}}>{PRIOS.find(p=>p.id===task.priority)?.label}</span>
                        </div>
                        <div className="ttitle">{task.title}</div>
                        {task.description&&<div className="tdesc">{task.description}</div>}
                        <div className="tmeta">
                          {task.assignee&&<span className="mchip">👤 {task.assignee}</span>}
                          {task.dueDate&&new Date(task.dueDate)<new Date()&&<span className="mchip mchip-od">⚠ Vencida</span>}
                          <span style={{flex:1}}/>
                          <span className={`sbadge sb-${task.status}`}>{STATS.find(s=>s.id===task.status)?.label}</span>
                        </div>
                      </div>
                      <div className="tactions">
                        <button className="tact" onClick={e=>{e.stopPropagation();toggleDone(task);}}><Ic d={D.check} sz={14} col="var(--done)" sw={2.5}/></button>
                        <button className="tact" onClick={e=>{e.stopPropagation();delTask(task);}}><Ic d={D.trash} sz={13} col="var(--urgent)"/></button>
                      </div>
                    </div>
                  );
                })}

                {/* Completadas colapsables */}
                {unitDone.length>0&&(
                  <button onClick={()=>setShowDone(p=>!p)} style={{display:'flex',alignItems:'center',gap:6,background:'none',border:'none',cursor:'pointer',padding:'8px 2px',color:'var(--muted)'}}>
                    <div style={{flex:1,height:1,background:'var(--border)'}}/>
                    <span style={{fontSize:9,fontWeight:800,textTransform:'uppercase',letterSpacing:1,whiteSpace:'nowrap'}}>
                      {showDone?'▲':'▼'} Completadas ({unitDone.length})
                    </span>
                    <div style={{flex:1,height:1,background:'var(--border)'}}/>
                  </button>
                )}
                {showDone&&unitDone.map(task=>(
                  <div key={task.id} className="tcard tdone">
                    <div className="tbar" style={{background:'var(--done)'}}/>
                    <div className="tbody" onClick={()=>setEditT(task)}>
                      <div style={{fontSize:13,fontWeight:600,textDecoration:'line-through',color:'var(--muted)'}}>{task.title}</div>
                      {task.category&&<div style={{fontSize:10,color:'var(--muted)',marginTop:2,textTransform:'capitalize'}}>{task.level} · {task.category}</div>}
                    </div>
                    <div className="tactions">
                      <button className="tact" onClick={e=>{e.stopPropagation();toggleDone(task);}}><Ic d={D.undo} sz={13} col="var(--muted)"/></button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
          </>}
        </div>
      </div>
      {lightbox&&(
        <div onClick={()=>setLightbox(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,.93)',zIndex:200,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:16}}>
          <img src={lightbox.src} style={{maxWidth:'100%',maxHeight:'80vh',borderRadius:12,objectFit:'contain'}}/>
          <div style={{marginTop:12,textAlign:'center'}}>
            <div style={{fontSize:12,color:'rgba(255,255,255,.7)',fontWeight:600}}>{lightbox.task.title}</div>
            <div style={{fontSize:10,color:'rgba(255,255,255,.4)',marginTop:3}}>{lightbox.label} · {lightbox.task.level} · {lightbox.task.category}</div>
          </div>
          <button onClick={()=>setLightbox(null)} style={{position:'absolute',top:16,right:16,background:'rgba(255,255,255,.1)',border:'1px solid rgba(255,255,255,.15)',color:'#fff',width:36,height:36,borderRadius:50,fontSize:20,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>×</button>
        </div>
      )}
      {accForm&&(
        <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&!accBusy&&setAccForm(null)}>
          <div style={{background:'var(--surface)',borderRadius:14,padding:'18px 16px',maxWidth:360,width:'93%'}}>
            <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)',marginBottom:3}}>Accesos · {uname(accForm.unitId)}</div>
            <div style={{fontSize:10,color:'var(--muted)',marginBottom:13,lineHeight:1.4}}>
              Visible solo para vos y Ricardo.
            </div>
            <div style={{display:'flex',flexDirection:'column',gap:9}}>
              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>PIN de la puerta</div>
                <input className="minp" value={accForm.doorPin} disabled={accBusy} inputMode="numeric"
                  style={{fontFamily:'monospace',fontSize:16,letterSpacing:1}}
                  onChange={e=>setAccForm(p=>({...p,doorPin:e.target.value}))} placeholder="Ej: 4821"/>
              </div>
              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Nombre de la red wifi</div>
                <input className="minp" value={accForm.wifiName} disabled={accBusy} autoCapitalize="none"
                  onChange={e=>setAccForm(p=>({...p,wifiName:e.target.value}))} placeholder="Ej: PortaAlSole_1"/>
              </div>
              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Clave del wifi</div>
                <input className="minp" value={accForm.wifiPass} disabled={accBusy} autoCapitalize="none"
                  style={{fontFamily:'monospace',fontSize:15}}
                  onChange={e=>setAccForm(p=>({...p,wifiPass:e.target.value}))} placeholder="Contraseña"/>
              </div>
              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Notas (opcional)</div>
                <input className="minp" value={accForm.notes} disabled={accBusy}
                  onChange={e=>setAccForm(p=>({...p,notes:e.target.value}))} placeholder="Ej: la llave de repuesto está en recepción"/>
              </div>
              <div style={{display:'flex',gap:8,marginTop:4}}>
                <button onClick={()=>setAccForm(null)} disabled={accBusy}
                  style={{flex:1,background:'var(--bg)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:9,padding:'11px',fontWeight:700,fontSize:13,cursor:'pointer'}}>Cancelar</button>
                <button onClick={guardarAcceso} disabled={accBusy}
                  style={{flex:2,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:9,padding:'11px',fontWeight:800,fontSize:13,cursor:'pointer'}}>
                  {accBusy?'Guardando...':'Guardar'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showNew&&<NewTaskModal onClose={()=>setShowNew(false)} onSaved={()=>{setShowNew(false);reloadTasks();}} defaultUnitId={selU==='ALL'?undefined:selU}/>}
      {editT&&<TaskDetailModal task={editT} onClose={()=>setEditT(null)} onUpdated={()=>{setEditT(null);reloadTasks();}}/>}
    </div>
  );
}

/* MEASUREMENT DETAIL MODAL */
function MeasDetailModal({ meas, type, unit2, measurements, uname, authFetch, onClose, onUpdated }) {
  const [editVal, setEditVal] = useState(String(meas.value));
  const [busy, setBusy] = useState(false);

  const histAll = measurements
    .filter(m=>m.unitId===meas.unitId && m.type===type)
    .sort((a,b)=>a.week.localeCompare(b.week));
  // En luz el valor cargado ya es el consumo del mes; en agua se calcula el
  // delta contra la lectura anterior del medidor.
  const esMensual = type === 'luz';
  const hist = histAll.map((m,idx)=>{
    const prev = idx>0 ? histAll[idx-1] : null;
    const cons = esMensual ? m.value : (prev ? m.value - prev.value : null);
    return { ...m, cons };
  }).reverse();

  const guardar = async () => {
    const v = aNumero(editVal);
    if (isNaN(v)) return;
    setBusy(true);
    const r = await authFetch(`/measurements/${meas.id}`,{method:'PATCH',body:JSON.stringify({value:v})});
    if (r.ok) onUpdated();
    setBusy(false);
  };

  const borrar = async () => {
    if (!confirm(`¿Borrar la medición de ${uname(meas.unitId)} (${meas.value} ${unit2})?`)) return;
    setBusy(true);
    const r = await authFetch(`/measurements/${meas.id}`,{method:'DELETE'});
    if (r.ok || r.status===204) onUpdated();
    setBusy(false);
  };

  return (
    <div className="overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="modal" style={{maxWidth:380}}>
        <div className="mhandle"/>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:4}}>
          <div className="mtitle" style={{marginBottom:0}}>{uname(meas.unitId)}</div>
          <span style={{fontSize:11,color:'var(--muted)',background:'var(--bg)',borderRadius:6,padding:'3px 8px'}}>{type==='agua'?'💧 Agua':'⚡ Luz'}</span>
        </div>
        <div style={{fontSize:11,color:'var(--muted)',marginBottom:14}}>
          {String(meas.week||'').includes('-W')
            ? `Semana ${meas.week.split('-W')[1]} · ${meas.week.split('-W')[0]}`
            : meas.week}
        </div>

        <div style={{marginBottom:8}}>
          <div style={{fontSize:11,fontWeight:600,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5,marginBottom:5}}>{esMensual?`Consumo del mes (${unit2})`:`Lectura (${unit2})`}</div>
          <input className="minp" type="text" inputMode="decimal" value={editVal} onChange={e=>setEditVal(soloDecimal(e.target.value))} style={{fontSize:18,fontWeight:700}}/>
        </div>

        <div style={{display:'flex',gap:8,marginBottom:18}}>
          <button onClick={borrar} disabled={busy} style={{flex:1,background:'var(--urgent-bg)',color:'var(--urgent)',border:'1px solid var(--urgent)',borderRadius:9,padding:'11px',fontWeight:700,fontSize:13,cursor:'pointer'}}>
            Borrar
          </button>
          <button onClick={guardar} disabled={busy||editVal===String(meas.value)} style={{flex:2,background:editVal!==String(meas.value)?'var(--gold)':'var(--border)',color:'#fff',border:'none',borderRadius:9,padding:'11px',fontWeight:700,fontSize:14,cursor:'pointer'}}>
            {busy?'Guardando...':'Guardar cambios'}
          </button>
        </div>

        <div style={{fontSize:11,fontWeight:700,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.6,marginBottom:8}}>Historial de {uname(meas.unitId)}</div>
        <div style={{maxHeight:240,overflowY:'auto',background:'var(--bg)',borderRadius:10,padding:'4px 0'}}>
          {hist.length===0?(
            <div style={{fontSize:12,color:'var(--muted)',textAlign:'center',padding:'16px'}}>Sin historial</div>
          ):hist.map((h,k)=>(
            <div key={h.id} style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'8px 14px',borderBottom:k<hist.length-1?'1px solid var(--border)':'none',background:h.id===meas.id?'rgba(201,150,58,.08)':'transparent'}}>
              <div>
                <div style={{fontSize:12,fontWeight:700,color:'var(--text)'}}>
                  {String(h.week||'').includes('-W') ? `Sem. ${h.week.split('-W')[1]}` : h.week.split('-')[1]}
                </div>
                <div style={{fontSize:10,color:'var(--muted)'}}>{String(h.week||'').split('-')[0]}</div>
              </div>
              <div style={{textAlign:'right'}}>
                <div style={{fontSize:13,fontWeight:700,color:'var(--text)'}}>{h.value} <span style={{fontSize:9,fontWeight:400,color:'var(--muted)'}}>{unit2}</span></div>
                {!esMensual&&h.cons!=null&&(
                  <div style={{fontSize:10,fontWeight:700,color:h.cons<0?'var(--urgent)':h.cons>0?'var(--done)':'var(--muted)'}}>
                    {h.cons>=0?'+':''}{h.cons.toFixed(1)} {unit2}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* RECORDS SCREEN */
function RecordsScreen() {
  const { user, authFetch, measurements:globalM, measFetching, fetchMeasurements, reloadMeasurements, setMeasurements, reservations } = useAuth();
  const isAdmin = user?.username === 'admin';
  const measurements = globalM || [];
  const loading = globalM === null;
  const setM = setMeasurements;
  const [type,      setType]     = useState('agua');
  const [viewMode,  setViewMode] = useState('week'); // 'week' | 'month' | 'year'
  const [offset,    setOffset]   = useState(0);      // weeks/months/years back
  const [showAdd,   setShowAdd]  = useState(false);
  const [showExport, setShowExport] = useState(false); // menú ⋯ (CSV/PDF)
  const [saveAlert, setSaveAlert] = useState(null);
  const [nm, setNm] = useState({unitId:1,type:'agua',value:''});
  const [showScan,  setShowScan]  = useState(false);
  // Carga por unidad: el flujo inverso a la toma rápida. Sirve para cargar de
  // una vez todos los períodos de una misma casa (ej. un año de facturas).
  const [showUnidad, setShowUnidad] = useState(false);
  const [ueUnit,     setUeUnit]     = useState(1);
  const [ueVals,     setUeVals]     = useState({});
  const [ueBusy,     setUeBusy]     = useState('');
  const [scanIdx,   setScanIdx]   = useState(0);
  const [scanVal,   setScanVal]   = useState('');
  const [scanSaved, setScanSaved] = useState(false);
  const [scanDone,  setScanDone]  = useState(false);
  const [scanResults, setScanResults] = useState([]);
  const [showCompare, setShowCompare] = useState(false);
  const [selMeas, setSelMeas] = useState(null); // medición seleccionada para ver/editar
  const scanUnits = UNIT_IDS.filter(id=>id!==100&&id!==101&&!vendidaHoy(id));

  // ── ISO week helpers ──────────────────────────────────────────
  const getISOWeek = (offsetWeeks) => {
    const now = new Date();
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    d.setUTCDate(d.getUTCDate() - offsetWeeks * 7);
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const ys = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const wn = Math.ceil((((d - ys) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(wn).padStart(2,'0')}`;
  };

  const weeksInMonth = (year, month) => {
    const weeks = new Set();
    const d = new Date(year, month, 1);
    while (d.getMonth() === month) {
      weeks.add(getISOWeekFromDate(new Date(d)));
      d.setDate(d.getDate() + 1);
    }
    return [...weeks];
  };

  const getISOWeekFromDate = (date) => {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const ys = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const wn = Math.ceil((((d - ys) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(wn).padStart(2,'0')}`;
  };

  const weekLabelShort = (ws) => {
    const [yr, wn] = ws.split('-W');
    return `Sem. ${wn}`;
  };

  // ── Period navigation ─────────────────────────────────────────
  const now = new Date();

  const currentWeek  = getISOWeek(0);
  const currentMonth = { year: now.getFullYear(), month: now.getMonth() };
  const currentYear  = now.getFullYear();

  const periodLabel = () => {
    const MONTHS = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    if (viewMode === 'week') {
      const ws = getISOWeek(offset);
      return `Semana ${ws.split('-W')[1]} · ${ws.split('-W')[0]}`;
    }
    if (viewMode === 'month') {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    }
    return `${now.getFullYear() - offset}`;
  };

  const periodSub = () => {
    if (viewMode === 'week') return getISOWeek(offset);
    if (viewMode === 'month') {
      if (type === 'luz') {
        const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
        return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      }
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const wks = weeksInMonth(d.getFullYear(), d.getMonth());
      return `${wks.length} semanas`;
    }
    return `${now.getFullYear() - offset}`;
  };

  useEffect(()=>{ fetchMeasurements(); },[]);
  const load = useCallback(()=>{ reloadMeasurements(); },[reloadMeasurements]);

  // ── Derived data by view mode ─────────────────────────────────
  // Noches ocupadas de una unidad dentro de una semana ISO (YYYY-Www)
  // Aruba es UTC-4 fijo (sin horario de verano) y las reservas se guardan a las
  // 04:00 UTC = medianoche local. Restar el desfase y truncar da el día correcto
  // sin importar la zona horaria del navegador.
  const ARUBA_OFFSET_MS = 4 * 3600000;
  const arubaDay = (d) => Math.floor((d.getTime() - ARUBA_OFFSET_MS) / 86400000);

  // Lunes de una semana ISO (YYYY-Www) como índice entero de día
  const weekStartDay = (ws) => {
    const [yr, wn] = ws.split('-W').map(Number);
    const jan4 = new Date(Date.UTC(yr, 0, 4));
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay()||7) - 1) + (wn - 1) * 7);
    return Math.floor(monday.getTime() / 86400000);
  };

  // Noches ocupadas de una unidad en los 7 días que arrancan en startDay.
  // Una noche pertenece al día del check-in y siguientes, nunca al del check-out:
  // una reserva del 24 al 28 son 4 noches (24, 25, 26, 27).
  // Los días se marcan en un Set para que dos reservas solapadas (datos sucios de
  // Hostaway) no cuenten la misma noche dos veces.
  const nightsFromDay = (uid, startDay) => {
    const dias = new Set();
    (reservations||[]).forEach(r=>{
      if (r.unitId !== uid) return;
      const desde = Math.max(startDay,     arubaDay(r.checkIn));
      const hasta = Math.min(startDay + 7, arubaDay(r.checkOut));
      for (let d = desde; d < hasta; d++) dias.add(d);
    });
    return dias.size;
  };

  // Noches que corresponden al CONSUMO de una lectura etiquetada como semana ws.
  // La toma se hace el lunes de ws y se le resta la del lunes de ws-1, así que el
  // consumo cubre los días de la semana ANTERIOR. Contar las noches de ws dejaría
  // el numerador y el denominador desfasados una semana (una unidad recién
  // desocupada aparecería como fuga).
  const nightsForReading = (uid, ws) => nightsFromDay(uid, weekStartDay(ws) - 7);

  // Consumo por noche ocupada. En agua los litros se leen mucho mejor que los m³
  // ("965 L/noche" vs "0.9/noche"), así que van de métrica principal.
  const perNight = (consumo, noches) => (consumo==null || !noches) ? null : consumo/noches;
  const perNightShort = (consumo, noches) => {
    const v = perNight(consumo, noches);
    if (v==null || v < 0) return '';
    return type==='agua'
      ? `${Math.round(v*1000).toLocaleString('es-ES')} L/noche`
      : `${v.toFixed(1)} kWh/noche`;
  };
  const perNightFull = (consumo, noches) => {
    const v = perNight(consumo, noches);
    if (v==null || v < 0) return '';
    return type==='agua'
      ? `${Math.round(v*1000).toLocaleString('es-ES')} L/noche · ${v.toFixed(2)} m³`
      : `${v.toFixed(1)} kWh/noche`;
  };

  const getWeekData = () => {
    const ws = getISOWeek(offset);
    const prevWs = getISOWeek(offset + 1);
    const rows = measurements.filter(m => m.type===type && m.week===ws);
    // Umbral absoluto: por debajo de esto, las variaciones % son ruido
    const MIN_ABS = type==='agua' ? 3 : 60;    // m³ / kWh
    // Consumo mínimo que delata actividad con la unidad vacía
    const MIN_VACIO = type==='agua' ? 2 : 30;

    return rows.map(m => {
      const prev = measurements.find(p=>p.unitId===m.unitId&&p.type===type&&p.week===prevWs);
      const consumption = prev != null ? m.value - prev.value : null;
      const nights = nightsForReading(m.unitId, ws);

      // Historial: consumo por noche ocupada de las últimas semanas de esta unidad
      const hist = [];
      const spark = [];   // consumo semanal crudo (para el mini-gráfico de tendencia)
      for (let k = 1; k <= 12; k++) {
        const wA = getISOWeek(offset + k), wB = getISOWeek(offset + k + 1);
        const a = measurements.find(p=>p.unitId===m.unitId&&p.type===type&&p.week===wA);
        const b = measurements.find(p=>p.unitId===m.unitId&&p.type===type&&p.week===wB);
        if (a && b) {
          const c = a.value - b.value;
          if (c >= 0) spark.push(c);
          const nn = nightsForReading(m.unitId, wA);
          if (c >= 0 && nn > 0) hist.push({ perNight: c / nn });
        }
      }
      spark.reverse(); // viejo → nuevo
      if (consumption != null && consumption >= 0) spark.push(consumption);
      const avgPerNight = hist.length >= 3
        ? hist.reduce((s,h)=>s+h.perNight,0) / hist.length
        : null;

      let alert = null;
      const isSpecial = !!SPECIAL[m.unitId];
      if (consumption != null) {
        if (isSpecial) {
          // Recepción y Áreas Comunes no tienen huéspedes: nunca son "fuga por vacío".
          // Se comparan contra su propio promedio semanal histórico.
          const avgWeek = spark.length >= 4
            ? spark.slice(0,-1).reduce((s,c)=>s+c,0) / (spark.length-1)
            : null;
          if (avgWeek && avgWeek > 0 && consumption >= MIN_ABS) {
            const pct = ((consumption - avgWeek) / avgWeek) * 100;
            if (pct >= 60)       alert = { kind:'alto', direction:'up',   pct:Math.round(pct), text:`${Math.round(pct)}% sobre su promedio semanal` };
            else if (pct <= -60) alert = { kind:'bajo', direction:'down', pct:Math.round(Math.abs(pct)), text:`${Math.round(Math.abs(pct))}% bajo su promedio semanal` };
          }
        } else if (nights === 0 && consumption >= MIN_VACIO) {
          // La alerta más valiosa: gasta sin nadie adentro
          alert = { kind:'vacio', direction:'up', pct:null, text:`Consumo con la unidad vacía · posible fuga` };
        } else if (nights > 0 && avgPerNight && avgPerNight > 0 && consumption >= MIN_ABS) {
          const perNight = consumption / nights;
          const pct = ((perNight - avgPerNight) / avgPerNight) * 100;
          if (pct >= 60)  alert = { kind:'alto', direction:'up',   pct:Math.round(pct), text:`${Math.round(pct)}% sobre su promedio por noche ocupada` };
          else if (pct <= -60) alert = { kind:'bajo', direction:'down', pct:Math.round(Math.abs(pct)), text:`${Math.round(Math.abs(pct))}% bajo su promedio por noche ocupada` };
        }
      }
      return { ...m, consumption, alert, nights, avgPerNight, spark, isSpecial, label: uname(m.unitId), sub: null };
    });
  };

  // ── Per-unit grouped data for month/year views ───────────────
  const getPrevWeekOf = (ws) => {
    // Parse YYYY-Www and subtract 7 days to get previous week string
    const [yr, wn] = ws.split('-W').map(Number);
    // Find the Monday of that ISO week
    const jan4 = new Date(Date.UTC(yr, 0, 4)); // Jan 4 is always in week 1
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay()||7) - 1) + (wn - 1) * 7);
    // Subtract 7 days → previous week Monday
    monday.setUTCDate(monday.getUTCDate() - 7);
    const day = monday.getUTCDay() || 7;
    const thu = new Date(monday); thu.setUTCDate(monday.getUTCDate() + 4 - day);
    const ys = new Date(Date.UTC(thu.getUTCFullYear(), 0, 1));
    const pwn = Math.ceil((((thu - ys) / 86400000) + 1) / 7);
    return `${thu.getUTCFullYear()}-W${String(pwn).padStart(2,'0')}`;
  };

  const getMonthUnits = () => {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const wks = weeksInMonth(d.getFullYear(), d.getMonth());
    return UNIT_IDS.map(uid => {
      const isSpecial = !!SPECIAL[uid];
      const periods = wks.map(ws => {
        const cur  = measurements.find(m=>m.unitId===uid&&m.type===type&&m.week===ws);
        const prevWs = getPrevWeekOf(ws);
        const prev = prevWs ? measurements.find(m=>m.unitId===uid&&m.type===type&&m.week===prevWs) : null;
        const consumption = cur && prev!=null ? cur.value - prev.value : null;
        // Recepción y Áreas Comunes no reciben huéspedes: no se normalizan
        const nights = isSpecial ? null : nightsForReading(uid, ws);
        return { label: weekLabelShort(ws), value: cur?.value??null, consumption, nights };
      }).filter(p => p.value !== null);
      if (!periods.length) return null;
      const total = periods.reduce((s,p)=>p.consumption!=null?s+(p.consumption):s, 0);
      const hasTotal = periods.some(p=>p.consumption!=null);
      // Solo suman las noches de las semanas que aportaron consumo, para que
      // numerador y denominador cubran exactamente el mismo período.
      const nights = isSpecial ? null
        : periods.reduce((s,p)=>p.consumption!=null?s+(p.nights||0):s, 0);
      return { uid, unitLabel: uname(uid), periods, total: hasTotal?total:null, nights, isSpecial };
    }).filter(Boolean);
  };

  const getYearUnits = () => {
    const MONTHS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
    const year = now.getFullYear() - offset;
    return UNIT_IDS.map(uid => {
      const isSpecial = !!SPECIAL[uid];
      const periods = Array.from({length:12},(_,mi)=>{
        const wks = weeksInMonth(year, mi);
        const thisMs = measurements.filter(m=>m.unitId===uid&&m.type===type&&wks.includes(m.week));
        let monthConsumption = null, monthNights = 0;
        thisMs.forEach(m => {
          const prevWk = getPrevWeekOf(m.week);
          const prev = prevWk ? measurements.find(p=>p.unitId===uid&&p.type===type&&p.week===prevWk) : null;
          // Cada semana aporta consumo y noches a la vez: si un mes tuvo 4 lecturas
          // que cubren 28 días, el divisor son esas noches, no los 30 del mes.
          if (prev!=null) {
            monthConsumption = (monthConsumption||0) + (m.value - prev.value);
            if (!isSpecial) monthNights += nightsForReading(uid, m.week);
          }
        });
        return { label: MONTHS[mi], consumption: monthConsumption,
                 nights: isSpecial ? null : monthNights, hasData: thisMs.length > 0 };
      }).filter(p => p.hasData);
      if (!periods.length) return null;
      const total = periods.reduce((s,p)=>p.consumption!=null?s+p.consumption:s, 0);
      const hasTotal = periods.some(p=>p.consumption!=null);
      const nights = isSpecial ? null
        : periods.reduce((s,p)=>p.consumption!=null?s+(p.nights||0):s, 0);
      return { uid, unitLabel: uname(uid), periods, total: hasTotal?total:null, nights, isSpecial };
    }).filter(Boolean);
  };

  // ── Luz: registro mensual ────────────────────────────────────────────
  // El agua se lee del medidor cada lunes y la app calcula el delta. La luz
  // llega en la factura de ELMAR ya como consumo del mes, así que el valor
  // cargado ES el consumo: no hay resta contra el período anterior.
  // La clave distingue los dos formatos: "2026-W36" semanal, "2026-09" mensual.
  const esLuz = type === 'luz';
  const monthKey = (offsetMeses) => {
    const d = new Date(now.getFullYear(), now.getMonth() - offsetMeses, 1);
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  };
  const mesLabel = mk => {
    const M = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    const [y,m] = mk.split('-');
    return `${M[parseInt(m,10)-1]} ${y}`;
  };
  // Noches ocupadas de un mes completo
  const nightsInMonth = (uid, mk) => {
    const [y,m] = mk.split('-').map(Number);
    const desde = Math.floor(Date.UTC(y, m-1, 1)/86400000);
    const hasta = Math.floor(Date.UTC(y, m, 1)/86400000);
    const dias = new Set();
    (reservations||[]).forEach(r=>{
      if (r.unitId !== uid) return;
      const a = Math.max(desde, arubaDay(r.checkIn));
      const b = Math.min(hasta, arubaDay(r.checkOut));
      for (let d=a; d<b; d++) dias.add(d);
    });
    return dias.size;
  };

  const getLuzMes = () => {
    const mk = monthKey(offset);
    const MIN_ABS   = 60;  // kWh: por debajo, los % son ruido
    const MIN_VACIO = 30;
    return measurements.filter(m=>m.type==='luz' && m.week===mk).map(m=>{
      const consumption = m.value;           // el valor cargado ES el consumo
      const isSpecial = !!SPECIAL[m.unitId];
      const nights = isSpecial ? null : nightsInMonth(m.unitId, mk);

      // Historial: consumo por noche de los meses anteriores de esta unidad
      const hist = [], spark = [];
      for (let k=12; k>=1; k--) {
        const mkA = monthKey(offset + k);
        const a = measurements.find(p=>p.unitId===m.unitId&&p.type==='luz'&&p.week===mkA);
        if (!a) continue;
        spark.push(a.value);
        const nn = isSpecial ? 0 : nightsInMonth(m.unitId, mkA);
        if (nn > 0) hist.push(a.value / nn);
      }
      spark.push(consumption);
      const avgPerNight = hist.length >= 3 ? hist.reduce((s,h)=>s+h,0)/hist.length : null;

      let alert = null;
      if (isSpecial) {
        const avgMes = spark.length >= 4 ? spark.slice(0,-1).reduce((s,c)=>s+c,0)/(spark.length-1) : null;
        if (avgMes && avgMes > 0 && consumption >= MIN_ABS) {
          const pct = ((consumption - avgMes)/avgMes)*100;
          if (pct >= 60)       alert = { kind:'alto', direction:'up',   pct:Math.round(pct), text:`${Math.round(pct)}% sobre su promedio mensual` };
          else if (pct <= -60) alert = { kind:'bajo', direction:'down', pct:Math.round(Math.abs(pct)), text:`${Math.round(Math.abs(pct))}% bajo su promedio mensual` };
        }
      } else if (nights === 0 && consumption >= MIN_VACIO) {
        alert = { kind:'vacio', direction:'up', pct:null, text:'Consumo con la unidad vacía todo el mes' };
      } else if (nights > 0 && avgPerNight && avgPerNight > 0 && consumption >= MIN_ABS) {
        const pn = consumption / nights;
        const pct = ((pn - avgPerNight)/avgPerNight)*100;
        if (pct >= 60)       alert = { kind:'alto', direction:'up',   pct:Math.round(pct), text:`${Math.round(pct)}% sobre su promedio por noche ocupada` };
        else if (pct <= -60) alert = { kind:'bajo', direction:'down', pct:Math.round(Math.abs(pct)), text:`${Math.round(Math.abs(pct))}% bajo su promedio por noche ocupada` };
      }
      return { ...m, consumption, alert, nights, avgPerNight, spark, isSpecial,
               label: uname(m.unitId), sub: null };
    });
  };

  const getLuzAno = () => {
    const MESES = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
    const year = now.getFullYear() - offset;
    return UNIT_IDS.map(uid=>{
      const isSpecial = !!SPECIAL[uid];
      const periods = Array.from({length:12},(_,mi)=>{
        const mk = `${year}-${String(mi+1).padStart(2,'0')}`;
        const m = measurements.find(p=>p.unitId===uid&&p.type==='luz'&&p.week===mk);
        return { label: MESES[mi], consumption: m ? m.value : null,
                 nights: (m && !isSpecial) ? nightsInMonth(uid, mk) : null,
                 hasData: !!m };
      }).filter(p=>p.hasData);
      if (!periods.length) return null;
      const total = periods.reduce((s,p)=>s+(p.consumption||0),0);
      const nights = isSpecial ? null : periods.reduce((s,p)=>s+(p.nights||0),0);
      return { uid, unitLabel: uname(uid), periods, total, nights, isSpecial };
    }).filter(Boolean);
  };

  // Períodos de un año para la carga por unidad: 12 meses en luz, las semanas
  // ISO del año en agua.
  const periodosDelAno = (year) => {
    if (esLuz) {
      const M = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
      return Array.from({length:12},(_,i)=>({
        key: `${year}-${String(i+1).padStart(2,'0')}`, label: M[i],
      }));
    }
    const keys = [];
    const d = new Date(Date.UTC(year,0,1));
    while (d.getUTCFullYear() <= year) {
      const k = getISOWeekFromDate(new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      if (k.startsWith(String(year)) && !keys.includes(k)) keys.push(k);
      d.setUTCDate(d.getUTCDate()+7);
      if (d.getUTCFullYear() > year) break;
    }
    return keys.map(k=>({ key:k, label:`Semana ${k.split('-W')[1]}` }));
  };

  const rows = esLuz
    ? (viewMode==='month' ? getLuzMes() : [])
    : (viewMode==='week' ? getWeekData() : []);
  const unitGroups = esLuz
    ? (viewMode==='year' ? getLuzAno() : [])
    : (viewMode==='month' ? getMonthUnits() : viewMode==='year' ? getYearUnits() : []);
  const unit2 = type==='agua'?'m³':'kWh';

  // ── Ranking comparativo: total de consumo por unidad en el período ──
  const compareData = (() => {
    const groups = viewMode==='week'
      ? rows.filter(r=>r.consumption!=null).map(r=>({uid:r.unitId,label:r.label,total:r.consumption}))
      : unitGroups.filter(g=>g.total!=null).map(g=>({uid:g.uid,label:g.unitLabel,total:g.total}));
    return groups.sort((a,b)=>b.total-a.total);
  })();
  const maxCompare = compareData.length ? Math.max(...compareData.map(d=>Math.abs(d.total))) : 0;

  // ── Save ──────────────────────────────────────────────────────
  // Clave del período según el tipo: la luz se registra por mes
  const claveGuardado = nm.type==='luz'
    ? monthKey(viewMode==='month' && type==='luz' ? offset : 0)
    : getISOWeek(viewMode==='week'?offset:0);
  const currentWeekStr = claveGuardado;
  const prevWeekStr    = getISOWeek(viewMode==='week'?offset+1:1);
  const unitN = parseInt(nm.unitId);
  const previewPrev = measurements.find(m=>m.unitId===unitN&&m.type===nm.type&&m.week===prevWeekStr);
  const previewC = nm.value && previewPrev ? aNumero(nm.value) - previewPrev.value : null;

  const getAlertForSave = (unitId, t, allM) => {
    const ws  = getISOWeek(0);
    const pw  = getISOWeek(1);
    const p2w = getISOWeek(2);
    const cur  = allM.find(m=>m.unitId===unitId&&m.type===t&&m.week===ws);
    const prev = allM.find(m=>m.unitId===unitId&&m.type===t&&m.week===pw);
    const p2   = allM.find(m=>m.unitId===unitId&&m.type===t&&m.week===p2w);
    if(!cur||!prev||!p2) return null;
    const cC=cur.value-prev.value, cP=prev.value-p2.value;
    if(cP<=0||cC<0) return null;
    const pct=((cC-cP)/cP)*100;
    if(Math.abs(pct)<20) return null;
    return {pct:Math.round(pct),direction:pct>0?'up':'down'};
  };

  const save = async () => {
    const r = await authFetch('/measurements',{method:'POST',body:JSON.stringify({
      unitId:Number(nm.unitId), type:nm.type, value:aNumero(nm.value), week:currentWeekStr
    })});
    if (r.ok) {
      setShowAdd(false);
      const allM = await authFetch('/measurements').then(r2=>r2.ok?r2.json():[]);
      setM(allM);
      const alert = getAlertForSave(Number(nm.unitId), nm.type, allM);
      if (alert) setSaveAlert({unitId:Number(nm.unitId), type:nm.type, ...alert});
    }
  };

  // ── Downloads (mes completo) ────────────────────────────────
  // Mismo criterio de alerta que la vista Semana: ocupación + promedio
  // histórico por noche; Recepción/Áreas Comunes usan su propio promedio
  // semanal (nunca "posible fuga" por estar vacías, ya que siempre lo están).
  const computeAlertForExport = (m, ws) => {
    const MIN_ABS   = type==='agua' ? 3 : 60;
    const MIN_VACIO = type==='agua' ? 2 : 30;
    const prevWs = getPrevWeekOf(ws);
    const prev = prevWs ? measurements.find(p=>p.unitId===m.unitId&&p.type===type&&p.week===prevWs) : null;
    const consumption = prev!=null ? m.value - prev.value : null;
    const nights = nightsForReading(m.unitId, ws);
    const isSpecial = !!SPECIAL[m.unitId];

    // Cadena de semanas anteriores a ws para reconstruir el historial
    const chain = [ws];
    for (let i=1;i<=13;i++){ const p=getPrevWeekOf(chain[i-1]); if(!p) break; chain.push(p); }

    const hist = [], spark = [];
    for (let k=1;k<=12;k++){
      const wA = chain[k], wB = chain[k+1];
      if (!wA || !wB) break;
      const a = measurements.find(p=>p.unitId===m.unitId&&p.type===type&&p.week===wA);
      const b = measurements.find(p=>p.unitId===m.unitId&&p.type===type&&p.week===wB);
      if (a && b) {
        const c = a.value - b.value;
        if (c >= 0) spark.push(c);
        const nn = nightsForReading(m.unitId, wA);
        if (c >= 0 && nn > 0) hist.push({ perNight: c / nn });
      }
    }
    const avgPerNight = hist.length >= 3 ? hist.reduce((s,h)=>s+h.perNight,0)/hist.length : null;

    let alert = null;
    if (consumption != null) {
      if (isSpecial) {
        const avgWeek = spark.length >= 3 ? spark.reduce((s,c)=>s+c,0)/spark.length : null;
        if (avgWeek && avgWeek > 0 && consumption >= MIN_ABS) {
          const pct = ((consumption - avgWeek) / avgWeek) * 100;
          if (pct >= 60)       alert = { kind:'alto', direction:'up',   pct:Math.round(pct) };
          else if (pct <= -60) alert = { kind:'bajo', direction:'down', pct:Math.round(Math.abs(pct)) };
        }
      } else if (nights === 0 && consumption >= MIN_VACIO) {
        alert = { kind:'vacio', direction:'up', pct:null };
      } else if (nights > 0 && avgPerNight && avgPerNight > 0 && consumption >= MIN_ABS) {
        const perNight = consumption / nights;
        const pct = ((perNight - avgPerNight) / avgPerNight) * 100;
        if (pct >= 60)       alert = { kind:'alto', direction:'up',   pct:Math.round(pct) };
        else if (pct <= -60) alert = { kind:'bajo', direction:'down', pct:Math.round(Math.abs(pct)) };
      }
    }
    return { consumption, alert, nights, isSpecial };
  };

  const getMonthExportData = () => {
    // Always export the current visible month, week by week, all units
    const MONTHS = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    const d = new Date(now.getFullYear(), now.getMonth() - (viewMode==='month'?offset:0), 1);
    const monthLabel = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
    const wks = weeksInMonth(d.getFullYear(), d.getMonth());
    const unit = type==='agua'?'m³':'kWh';

    // Build rows: one per unit per week
    const exportRows = [];

    // La luz se guarda por mes: una fila por unidad, sin recorrer semanas
    if (type === 'luz') {
      const mk = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      for (const m of measurements.filter(x=>x.type==='luz'&&x.week===mk)) {
        const fila = getLuzMes().find(r=>r.unitId===m.unitId);
        exportRows.push({ week: mk, unitLabel: uname(m.unitId), value: m.value,
                          consumption: m.value, alert: fila?.alert || null, unit,
                          nights: fila?.isSpecial ? null : (fila?.nights ?? null),
                          isSpecial: !!SPECIAL[m.unitId] });
      }
      return { monthLabel, exportRows, unit, wks:[mk] };
    }

    for (const ws of wks) {
      const wkMeasurements = measurements.filter(m=>m.type===type&&m.week===ws);
      for (const m of wkMeasurements) {
        const { consumption, alert, nights, isSpecial } = computeAlertForExport(m, ws);
        exportRows.push({ week: ws, unitLabel: uname(m.unitId), value: m.value, consumption,
                          alert, unit, nights: isSpecial?null:nights, isSpecial });
      }
    }
    return { monthLabel, exportRows, unit, wks };
  };

  const alertText = a => !a ? '' : a.kind==='vacio' ? 'Posible fuga' : `${a.direction==='up'?'+':'-'}${a.pct}%`;
  // Severidad visual: rojo = fuga o >150% · ámbar = 60–150% · verde = por debajo
  const alertSeverity = a => !a ? null : (a.kind==='vacio' || (a.kind==='alto' && a.pct>150)) ? 'red' : a.kind==='alto' ? 'amber' : 'low';

  const downloadCSV = () => {
    const { monthLabel, exportRows, unit } = getMonthExportData();
    const perNightUnit = type==='agua' ? 'L/noche' : 'kWh/noche';
    const header = `Semana,Unidad,Lectura (${unit}),Consumo (${unit}),Noches ocupadas,Consumo por noche (${perNightUnit}),Alerta`;
    const body = exportRows.map(r => {
      // Recepción y Áreas Comunes no se normalizan: no reciben huéspedes
      const noches = r.isSpecial ? 'medidor común' : (r.nights!=null ? r.nights : '');
      const v = (!r.isSpecial && r.consumption!=null && r.nights>0 && r.consumption>=0)
        ? (type==='agua' ? Math.round(r.consumption/r.nights*1000) : (r.consumption/r.nights).toFixed(2))
        : '';
      return `"${r.week}","${r.unitLabel}",${r.value},${r.consumption!=null?r.consumption.toFixed(1):''},"${noches}",${v},${alertText(r.alert)}`;
    }).join('\n');
    const csv = `Porta Al Sole - Registros de ${type}\nMes: ${monthLabel}\nTipo: ${type==='agua'?'Agua (m³)':'Luz (kWh)'}\n\n${header}\n${body}`;
    const blob = new Blob(['\ufeff'+csv], {type:'text/csv;charset=utf-8'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `registros-${type}-${monthLabel.replace(/\s/g,'-')}.csv`;
    a.click();
  };

  const downloadPDF = () => {
    const { monthLabel, exportRows, unit, wks } = getMonthExportData();
    const th = (txt, align='left') => `<th style="padding:7px 10px;text-align:${align};font-size:9px;text-transform:uppercase;letter-spacing:1px;color:#8b7355;border-bottom:2px solid #c9963a;white-space:nowrap">${txt}</th>`;
    const perNightUnit = type==='agua' ? 'L/noche' : 'kWh/noche';
    const headers = `${th('Semana')}${th('Unidad')}${th('Lectura',  'right')}${th('Consumo','right')}${th('Noches','right')}${th(perNightUnit,'right')}${th('Alerta','center')}`;

    // Group rows by week for visual separation
    let tableRows = '';
    let lastWeek = '';
    const sevColors = { red:'#b83232', amber:'#a8762a', low:'#2d6e4e' };
    for (const r of exportRows) {
      const weekHeader = r.week !== lastWeek
        ? `<tr><td colspan="7" style="padding:10px 10px 4px;font-size:10px;font-weight:700;color:#c9963a;letter-spacing:1px;text-transform:uppercase;background:#faf5ec;border-bottom:1px solid #e4d9c8">${r.week}</td></tr>`
        : '';
      lastWeek = r.week;
      const cColor = r.consumption!=null ? (r.consumption<0?'#b83232':'#1a1208') : '#8b7355';
      const sev = alertSeverity(r.alert);
      const alertCell = r.alert
        ? `<span style="color:${sevColors[sev]};font-weight:700;font-size:11px">${r.alert.kind==='vacio'?'💧 Posible fuga':`${r.alert.direction==='up'?'▲':'▼'} ${r.alert.pct}%`}</span>`
        : '<span style="color:#ccc">—</span>';
      const nochesCell = r.isSpecial ? 'común'
        : r.nights==null ? '<span style="color:#ccc">—</span>'
        : r.nights===0 ? 'vacía' : String(r.nights);
      const perNightCell = (!r.isSpecial && r.consumption!=null && r.nights>0 && r.consumption>=0)
        ? (type==='agua'
            ? Math.round(r.consumption/r.nights*1000).toLocaleString('es-ES')
            : (r.consumption/r.nights).toFixed(2))
        : '<span style="color:#ccc">—</span>';
      tableRows += `${weekHeader}<tr style="background:#fff">
        <td style="padding:6px 10px;border-bottom:1px solid #f0e8da;font-size:11px;color:#8b7355">${r.week}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #f0e8da;font-weight:600;font-size:12px">${r.unitLabel}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #f0e8da;text-align:right;font-size:12px">${r.value} ${r.unit}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #f0e8da;text-align:right;color:${cColor};font-weight:700;font-size:12px">${r.consumption!=null?(r.consumption>=0?'+':'')+r.consumption.toFixed(1)+' '+r.unit:'Sin ref.'}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #f0e8da;text-align:right;font-size:11px;color:${r.isSpecial?'#8b7355':r.nights===0?'#b83232':'#1a1208'}">${nochesCell}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #f0e8da;text-align:right;font-size:12px;font-weight:600;color:#5a4a35">${perNightCell}</td>
        <td style="padding:6px 10px;border-bottom:1px solid #f0e8da;text-align:center">${alertCell}</td>
      </tr>`;
    }

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
    <title>Registros ${type} - ${monthLabel}</title>
    <style>
      body{font-family:'Georgia',serif;background:#f7f2eb;color:#1a1208;padding:28px;max-width:720px;margin:0 auto}
      .logo{font-size:26px;font-weight:700;color:#c9963a;letter-spacing:-0.5px}
      .sub{font-size:10px;color:#8b7355;letter-spacing:3px;text-transform:uppercase;margin:2px 0 20px}
      .meta{display:flex;align-items:center;gap:12px;margin-bottom:20px}
      .badge{padding:3px 10px;border-radius:4px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px}
      .agua{background:rgba(36,113,163,.1);color:#2471a3}.luz{background:rgba(201,150,58,.1);color:#c9963a}
      .period{font-size:16px;font-weight:600}
      table{width:100%;border-collapse:collapse;border-radius:10px;overflow:hidden;border:1px solid #e4d9c8}
      .footer{margin-top:18px;font-size:10px;color:#8b7355;display:flex;justify-content:space-between}
      @media print{body{background:#fff;padding:12px}@page{margin:1cm}}
    </style></head>
    <body>
    <div class="logo">Porta Al Sole</div>
    <div class="sub">Reporte mensual de registros</div>
    <div class="meta">
      <span class="badge ${type}">${type==='agua'?'💧 Agua':'⚡ Luz'}</span>
      <span class="period">${monthLabel}</span>
      <span style="font-size:11px;color:#8b7355">${exportRows.length} registros · ${wks.length} semanas</span>
    </div>
    <table><thead><tr style="background:#f7f2eb">${headers}</tr></thead><tbody>${tableRows}</tbody></table>
    <div class="footer">
      <span>Porta Al Sole · Sistema de Mantenimiento</span>
      <span>Generado el ${new Date().toLocaleDateString('es-ES',{day:'2-digit',month:'long',year:'numeric'})}</span>
    </div>
    <script>window.onload=()=>window.print()<\/script>
    </body></html>`;

    const blob = new Blob([html], {type:'text/html'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `registros-${type}-${monthLabel.replace(/\s/g,'-')}.html`;
    a.click();
  };

  // ── Render ────────────────────────────────────────────────────
  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      <div className="rhead">
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8,gap:8}}>
          <div className="header-title" style={{minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>Registros</div>
          {/* Tres botones con texto no entran en pantalla angosta: van como
              íconos, con el nombre en el title. flexShrink:0 evita que se
              pisen entre sí cuando falta espacio. */}
          <div style={{display:'flex',gap:6,position:'relative',alignItems:'center',flexShrink:0}}>
            {(()=>{
              const est = {background:'rgba(201,150,58,.15)',border:'1px solid rgba(201,150,58,.3)',
                color:'var(--gold2)',width:32,height:32,borderRadius:8,display:'flex',
                alignItems:'center',justifyContent:'center',padding:0,flexShrink:0,cursor:'pointer'};
              const puedeCargar = viewMode==='week' || (esLuz && viewMode==='month');
              return (
                <>
                  {puedeCargar&&(
                    <button className="hbtn" style={est} title="Toma rápida: recorrer todas las unidades"
                      onClick={()=>{setScanIdx(0);setScanVal('');setScanDone(false);setScanResults([]);setShowScan(true);}}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M13 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V9z"/><polyline points="13 2 13 9 20 9"/></svg>
                    </button>
                  )}
                  <button className="hbtn" style={{...est,fontSize:15}} title="Por casa: cargar un año de una unidad"
                    onClick={()=>{ const a=UNIT_IDS.find(x=>!SPECIAL[x])||1; setUeUnit(a); setUeVals({}); setShowUnidad(true); }}>
                    🏠
                  </button>
                  {puedeCargar&&(
                    <button className="hbtn hbtn-g" style={{...est,background:'var(--gold)',color:'#1a1208',border:'none'}}
                      title="Agregar un registro"
                      onClick={()=>{setNm(p=>({...p,type}));setShowAdd(true);}}>
                      <Ic d={D.plus} sz={15}/>
                    </button>
                  )}
                </>
              );
            })()}
            {isAdmin&&<button className="hbtn" title="Exportar" onClick={()=>setShowExport(v=>!v)}
              style={{width:32,height:32,borderRadius:8,padding:0,display:'flex',alignItems:'center',
                justifyContent:'center',fontSize:17,fontWeight:700,lineHeight:1,flexShrink:0}}>⋯</button>}
            {showExport&&(
              <>
                <div onClick={()=>setShowExport(false)} style={{position:'fixed',inset:0,zIndex:40}}/>
                <div style={{position:'absolute',top:'110%',right:0,zIndex:41,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,boxShadow:'0 6px 22px rgba(0,0,0,.35)',overflow:'hidden',minWidth:170}}>
                  <button onClick={()=>{setShowExport(false);downloadCSV();}} style={{display:'flex',alignItems:'center',gap:9,width:'100%',padding:'10px 14px',background:'none',border:'none',cursor:'pointer',fontSize:12,fontWeight:600,color:'var(--text)',textAlign:'left'}}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
                    Descargar CSV
                  </button>
                  <div style={{height:1,background:'var(--border)'}}/>
                  <button onClick={()=>{setShowExport(false);downloadPDF();}} style={{display:'flex',alignItems:'center',gap:9,width:'100%',padding:'10px 14px',background:'none',border:'none',cursor:'pointer',fontSize:12,fontWeight:600,color:'var(--text)',textAlign:'left'}}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                    Informe PDF
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Type selector */}
        <div className="rtype-row">
          <button className={`rtbtn ${type==='agua'?'rt-agua':''}`} style={{opacity:type==='agua'?1:.45}} onClick={()=>setType('agua')}>💧 Agua</button>
          <button className={`rtbtn ${type==='luz'?'rt-luz':''}`}  style={{opacity:type==='luz'?1:.45}}
            onClick={()=>{ setType('luz'); if(viewMode==='week'){ setViewMode('month'); setOffset(0); } }}>⚡ Luz</button>
        </div>

        {/* View mode selector */}
        <div style={{display:'flex',gap:4,marginBottom:8}}>
          {(esLuz?['month','year']:['week','month','year']).map(m=>(
            <button key={m} onClick={()=>{setViewMode(m);setOffset(0);}} style={{
              flex:1,padding:'5px 4px',borderRadius:7,border:'1.5px solid',fontFamily:'var(--sans)',
              fontSize:11,fontWeight:700,cursor:'pointer',transition:'all .12s',
              background:viewMode===m?'rgba(201,150,58,.18)':'rgba(255,255,255,.04)',
              borderColor:viewMode===m?'rgba(201,150,58,.45)':'rgba(255,255,255,.08)',
              color:viewMode===m?'var(--gold2)':'rgba(255,255,255,.35)',
            }}>
              {m==='week'?'Semana':m==='month'?'Mes':'Año'}
            </button>
          ))}
        </div>

        {/* Period nav */}
        <div className="rweek-row">
          <button className="rwbtn" onClick={()=>setOffset(o=>o+1)}>‹</button>
          <div className="rwlbl">{periodLabel()}</div>
          <button className="rwbtn" onClick={()=>setOffset(o=>Math.max(0,o-1))} disabled={offset===0} style={{opacity:offset===0?.3:1}}>›</button>
        </div>
        <div style={{fontSize:10,color:'rgba(255,255,255,.3)',textAlign:'center',marginTop:2}}>{periodSub()}</div>
        {/* Toggle vista comparativa */}
        <button onClick={()=>setShowCompare(c=>!c)} style={{
          width:'100%',marginTop:8,padding:'6px',borderRadius:7,border:'1.5px solid',
          fontSize:11,fontWeight:700,cursor:'pointer',transition:'all .12s',
          display:'flex',alignItems:'center',justifyContent:'center',gap:6,
          background:showCompare?'rgba(201,150,58,.18)':'rgba(255,255,255,.04)',
          borderColor:showCompare?'rgba(201,150,58,.45)':'rgba(255,255,255,.08)',
          color:showCompare?'var(--gold2)':'rgba(255,255,255,.4)',
        }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>
          {showCompare?'Ver detalle':'Comparar unidades'}
        </button>
      </div>

      {/* Alert banner */}
      {saveAlert&&(
        <div style={{background:saveAlert.direction==='up'?'rgba(184,50,50,.12)':'rgba(45,110,78,.12)',borderBottom:`2px solid ${saveAlert.direction==='up'?'var(--urgent)':'var(--done)'}`,padding:'9px 14px',display:'flex',alignItems:'center',gap:10,flexShrink:0}}>
          <span style={{fontSize:18}}>{saveAlert.direction==='up'?'⚠️':'📉'}</span>
          <div style={{flex:1}}>
            <div style={{fontSize:12,fontWeight:700,color:saveAlert.direction==='up'?'var(--urgent)':'var(--done)'}}>
              {saveAlert.direction==='up'?'Consumo elevado':'Consumo reducido'} — {uname(saveAlert.unitId)}
            </div>
            <div style={{fontSize:11,color:'var(--muted)',marginTop:1}}>
              El consumo de {saveAlert.type} {saveAlert.direction==='up'?'subió':'bajó'} un <strong>{Math.abs(saveAlert.pct)}%</strong> vs semana anterior
            </div>
          </div>
          <button onClick={()=>setSaveAlert(null)} style={{color:'var(--muted)',padding:4,fontSize:16,background:'none',border:'none',cursor:'pointer'}}>×</button>
        </div>
      )}

      <div className="page">
        {loading?<div className="spinner"/>:(

          showCompare ? (
            compareData.length===0 ? (
              <div className="empty">
                <div className="empty-icon"><span style={{fontSize:22}}>📊</span></div>
                <div className="empty-t">Sin datos para comparar</div>
                <div className="empty-s">No hay consumo calculable de {type} en este período.</div>
              </div>
            ) : (
              <div style={{padding:'12px 13px',paddingBottom:80}}>
                <div style={{fontSize:11,color:'var(--muted)',marginBottom:12,textTransform:'uppercase',letterSpacing:.6,fontWeight:700}}>
                  Ranking de consumo · {type==='agua'?'Agua':'Luz'}
                </div>
                {compareData.map((d,i)=>{
                  const pct = maxCompare>0 ? Math.abs(d.total)/maxCompare*100 : 0;
                  const isNeg = d.total<0;
                  return (
                    <div key={d.uid} style={{marginBottom:11}}>
                      <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',marginBottom:3}}>
                        <span style={{fontSize:13,fontWeight:700,color:'var(--text)'}}>
                          <span style={{color:'var(--muted)',fontSize:11,marginRight:6}}>{i+1}.</span>{d.label}
                        </span>
                        <span style={{fontSize:13,fontWeight:700,color:isNeg?'var(--urgent)':'var(--gold)'}}>
                          {d.total>=0?'+':''}{d.total.toFixed(1)} <span style={{fontSize:10,fontWeight:400,color:'var(--muted)'}}>{unit2}</span>
                        </span>
                      </div>
                      <div style={{height:8,background:'var(--border)',borderRadius:4,overflow:'hidden'}}>
                        <div style={{height:'100%',width:pct+'%',borderRadius:4,background:isNeg?'var(--urgent)':'var(--gold)',transition:'width .4s'}}/>
                      </div>
                    </div>
                  );
                })}
                <div style={{fontSize:10,color:'var(--muted)',marginTop:14,textAlign:'center',fontStyle:'italic'}}>
                  Ordenado de mayor a menor consumo en el período seleccionado.
                </div>
              </div>
            )
          ) :

          (viewMode==='week' || (esLuz && viewMode==='month')) ? (
            rows.length===0 ? (
              <div className="empty">
                <div className="empty-icon"><span style={{fontSize:22}}>{type==='agua'?'💧':'⚡'}</span></div>
                <div className="empty-t">Sin registros</div>
                <div className="empty-s">No hay mediciones de {type} para {esLuz?'este mes':'esta semana'}.</div>
              </div>
            ) : (
              <>
                <div style={{display:'flex',padding:'7px 13px 3px',fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.8,fontWeight:700}}>
                  <span style={{minWidth:52,flexShrink:0}}>Unidad</span>
                  <span style={{flex:1,paddingLeft:8}}>Consumo</span>
                  <span style={{textAlign:'right'}}>Lectura</span>
                </div>
                <style>{`@media(min-width:760px){.rweek-grid{display:grid;grid-template-columns:1fr 1fr;gap:0 10px;align-items:start;padding:0 2px;}}`}</style>
                <div className="rweek-grid">
                {rows.map((row,i)=>{
                  // Severidad: rojo = fuga o >150% · ámbar = 60–150% · verde = bajo
                  const sev = row.alert
                    ? (row.alert.kind==='vacio' || (row.alert.kind==='alto' && row.alert.pct>150)) ? 'red'
                    : row.alert.kind==='alto' ? 'amber' : 'low'
                    : null;
                  const sevStyle = sev==='red'   ? {background:'var(--urgent-bg)',        color:'var(--urgent)'}
                                 : sev==='amber' ? {background:'rgba(201,150,58,.16)',    color:'#a8762a'}
                                 :                 {background:'rgba(45,110,78,.10)',     color:'var(--done)'};
                  const sparkMax = row.spark && row.spark.length>1 ? Math.max(...row.spark, 0.1) : 0;
                  return (
                    <div key={i} className="rrec" onClick={()=>setSelMeas(row)} style={{cursor:'pointer'}}>
                      <div className="rrec-row">
                        <div className="rrec-name">{row.label}</div>
                        <div style={{flex:1,minWidth:0,paddingLeft:8,display:'flex',alignItems:'center',flexWrap:'wrap',gap:'2px 8px'}}>
                          {row.consumption!=null?(
                            <>
                              <span style={{fontSize:14,fontWeight:700,color:'var(--text)'}}>
                                {row.consumption>=0?'+':''}{row.consumption.toFixed(1)}{' '}
                                <span style={{fontSize:10,fontWeight:400,color:'var(--muted)'}}>{unit2}</span>
                              </span>
                              <span style={{fontSize:9,color:'var(--muted)'}}>
                                {row.isSpecial ? 'medidor común'
                                  : row.nights===0?(esLuz?'vacía todo el mes':'vacía'):`${row.nights} noche${row.nights!==1?'s':''}`}
                                {!row.isSpecial&&row.nights>0&&row.consumption>0?` · ${perNightShort(row.consumption,row.nights)}`:''}
                              </span>
                              {row.alert&&(
                                <span style={{...sevStyle,display:'inline-flex',alignItems:'center',gap:3,fontSize:9.5,fontWeight:700,padding:'2px 7px',borderRadius:20,whiteSpace:'nowrap'}}>
                                  {row.alert.kind==='vacio'?'💧 posible fuga':`${row.alert.direction==='up'?'▲':'▼'} ${row.alert.pct}%`}
                                </span>
                              )}
                            </>
                          ):(
                            <span style={{fontSize:10,color:'var(--muted)',fontStyle:'italic'}}>sin ref.</span>
                          )}
                        </div>
                        {sparkMax>0&&(
                          <div style={{display:'flex',alignItems:'flex-end',gap:1.5,height:22,marginRight:9,flexShrink:0}} title="Últimas semanas">
                            {row.spark.slice(-9).map((c,k,arr)=>{
                              const last = k===arr.length-1;
                              return <div key={k} style={{width:3.5,borderRadius:1,height:Math.max(2,c/sparkMax*22),
                                background: last ? (sev==='red'?'var(--urgent)':sev==='amber'?'#c9963a':'var(--gold)') : 'rgba(0,0,0,.13)'}}/>;
                            })}
                          </div>
                        )}
                        <div style={{fontSize:12,fontWeight:600,color:'var(--muted)',flexShrink:0,textAlign:'right'}}>{row.value} <span style={{fontSize:9,fontWeight:400}}>{unit2}</span></div>
                      </div>
                    </div>
                  );
                })}
                </div>
              </>
            )
          ) : (
            unitGroups.length===0 ? (
              <div className="empty">
                <div className="empty-icon"><span style={{fontSize:22}}>{type==='agua'?'💧':'⚡'}</span></div>
                <div className="empty-t">Sin registros</div>
                <div className="empty-s">No hay mediciones de {type} para este período.</div>
              </div>
            ) : (
              <div className="rec-grid" style={{padding:'8px 11px',display:'flex',flexDirection:'column',gap:8,paddingBottom:80}}>
                {unitGroups.map((grp,i)=>{
                  const bars   = grp.periods.filter(p=>p.consumption!=null);
                  const maxBar = bars.length ? Math.max(...bars.map(p=>Math.abs(p.consumption)), 0.1) : 0;
                  const avg    = bars.length ? bars.reduce((s,p)=>s+p.consumption,0)/bars.length : null;
                  return (
                  <div key={i} style={{background:'var(--surface)',borderRadius:'var(--radius)',border:'1px solid var(--border)',overflow:'hidden'}}>
                    {/* Unit header */}
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'10px 13px',borderBottom:'1px solid var(--border)',background:'rgba(0,0,0,.02)'}}>
                      <div style={{minWidth:0}}>
                        <div style={{fontSize:13,fontWeight:700,color:'var(--text)'}}>{grp.unitLabel}</div>
                        {avg!=null&&bars.length>1&&(
                          <div style={{fontSize:9.5,color:'var(--muted)',marginTop:1}}>
                            promedio {avg.toFixed(1)} {unit2} · {bars.length} {viewMode==='month'?'semanas':'meses'}
                          </div>
                        )}
                        {grp.isSpecial ? (
                          <div style={{fontSize:9.5,color:'var(--muted)',marginTop:1}}>medidor común</div>
                        ) : grp.nights>0 && grp.total!=null && grp.total>0 ? (
                          <div style={{fontSize:9.5,color:'var(--gold)',marginTop:1,fontWeight:600}}>
                            {perNightFull(grp.total, grp.nights)} · {grp.nights} noche{grp.nights!==1?'s':''}
                          </div>
                        ) : grp.total!=null && grp.nights===0 ? (
                          <div style={{fontSize:9.5,color:'var(--muted)',marginTop:1,fontStyle:'italic'}}>sin ocupación en el período</div>
                        ) : null}
                      </div>
                      <div style={{textAlign:'right',flexShrink:0}}>
                        {grp.total!=null?(
                          <span style={{fontSize:16,fontWeight:700,color:grp.total<0?'var(--urgent)':'var(--text)',fontFamily:'var(--serif)'}}>
                            {grp.total>=0?'+':''}{grp.total.toFixed(1)}{' '}
                            <span style={{fontSize:10,fontWeight:400,color:'var(--muted)',fontFamily:'var(--sans)'}}>{unit2}</span>
                          </span>
                        ):<span style={{fontSize:10,color:'var(--muted)',fontStyle:'italic'}}>sin ref.</span>}
                        <div style={{fontSize:8.5,color:'var(--muted)',textAlign:'right',marginTop:1,textTransform:'uppercase',letterSpacing:.6}}>total</div>
                      </div>
                    </div>
                    {/* Filas de período con barra proporcional inline */}
                    {grp.periods.map((p,j)=>{
                      const w     = p.consumption!=null && maxBar>0 ? Math.max(2, Math.abs(p.consumption)/maxBar*100) : 0;
                      const isMax = p.consumption!=null && Math.abs(p.consumption)===maxBar && bars.length>1;
                      const neg   = p.consumption<0;
                      return (
                        <div key={j} style={{display:'flex',alignItems:'center',gap:9,padding:'7px 13px',borderBottom:j<grp.periods.length-1?'1px solid var(--border)':'none'}}>
                          <div style={{width:46,flexShrink:0}}>
                            <div style={{fontSize:10.5,color:'var(--muted)',fontWeight:600}}>{p.label}</div>
                            {p.nights!=null&&p.consumption!=null&&(
                              <div style={{fontSize:8.5,color:p.nights===0?'var(--urgent)':'var(--muted)',opacity:p.nights===0?.9:.65}}>
                                {p.nights===0?'vacía':`${p.nights} noche${p.nights!==1?'s':''}`}
                              </div>
                            )}
                          </div>
                          <div style={{flex:1,minWidth:24,height:7,background:'var(--border)',borderRadius:4,overflow:'hidden'}}>
                            {p.consumption!=null&&(
                              <div style={{height:'100%',width:w+'%',borderRadius:4,transition:'width .35s',
                                background: neg ? 'var(--urgent)' : 'var(--gold)', opacity: neg?.9:(isMax?1:.42)}}/>
                            )}
                          </div>
                          <div style={{width:64,flexShrink:0,textAlign:'right'}}>
                            {p.consumption!=null?(
                              <span style={{fontSize:12,fontWeight:700,color:neg?'var(--urgent)':'var(--text)'}}>
                                {p.consumption>=0?'+':''}{p.consumption.toFixed(1)}{' '}
                                <span style={{fontSize:9,fontWeight:400,color:'var(--muted)'}}>{unit2}</span>
                              </span>
                            ):(
                              <span style={{fontSize:9.5,color:'var(--muted)',fontStyle:'italic'}}>sin ref.</span>
                            )}
                          </div>
                          {viewMode==='month'&&(
                            <div style={{width:52,flexShrink:0,fontSize:11,fontWeight:600,color:'var(--muted)',textAlign:'right',whiteSpace:'nowrap'}}>
                              {p.value!=null?<>{p.value} <span style={{fontSize:8.5,fontWeight:400}}>{unit2}</span></>:''}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  );
                })}
              </div>
            )
          )
        )}
      </div>

      {/* ── Modal detalle de medición ── */}
      {selMeas&&<MeasDetailModal
        meas={selMeas}
        type={type}
        unit2={unit2}
        measurements={measurements}
        uname={uname}
        authFetch={authFetch}
        onClose={()=>setSelMeas(null)}
        onUpdated={async()=>{ const allM=await authFetch('/measurements').then(r=>r.ok?r.json():null); if(allM)setM(allM); setSelMeas(null); }}
      />}

      {/* Add modal */}
      {showAdd&&(
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&setShowAdd(false)}>
          <div className="modal">
            <div className="mhandle"/>
            <div className="mtitle">Nuevo Registro</div>
            <div className="msec"><span className="mlbl">Tipo</span>
              <div className="cgrid">
                {['agua','luz'].map(t=><button key={t} className={`cchip ${nm.type===t?'csel':''}`} onClick={()=>setNm(p=>({...p,type:t}))}>{t==='agua'?'💧 Agua':'⚡ Luz'}</button>)}
              </div></div>
            <div className="msec"><span className="mlbl">Unidad</span>
              <select className="minp msel" value={nm.unitId} onChange={e=>setNm(p=>({...p,unitId:e.target.value}))}>
                {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
              </select></div>
            <div className="msec">
              <span className="mlbl">
                {nm.type==='agua' ? 'Lectura actual (m³)' : 'Consumo del mes (kWh)'}
              </span>
              <input className="minp" type="text" inputMode="decimal" value={nm.value} onChange={e=>setNm(p=>({...p,value:soloDecimal(e.target.value)}))} placeholder="0.00"/>
              {nm.type==='luz'&&(
                <div style={{fontSize:10,color:'var(--muted)',marginTop:4,lineHeight:1.4}}>
                  El consumo que figura en la factura de ELMAR, no la lectura del medidor.
                </div>
              )}
            </div>
            {nm.type==='agua'&&nm.value&&(
              <div style={{borderRadius:9,marginBottom:12}}>
                {previewPrev?(
                  <div style={{background:'var(--gold-dim)',border:'1px solid var(--border2)',borderRadius:9,padding:'10px 13px'}}>
                    <div style={{fontSize:9,color:'var(--gold)',textTransform:'uppercase',letterSpacing:1,fontWeight:700,marginBottom:6}}>Consumo calculado</div>
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                      <div>
                        <div style={{fontSize:11,color:'var(--muted)'}}>Semana anterior: <strong style={{color:'var(--text)'}}>{previewPrev.value} {nm.type==='agua'?'m³':'kWh'}</strong></div>
                        <div style={{fontSize:11,color:'var(--muted)',marginTop:2}}>Semana actual: <strong style={{color:'var(--text)'}}>{nm.value} {nm.type==='agua'?'m³':'kWh'}</strong></div>
                      </div>
                      <div style={{textAlign:'right'}}>
                        <div style={{fontSize:22,fontWeight:700,color:previewC>=0?'var(--dark)':'var(--urgent)',fontFamily:'var(--serif)'}}>
                          {previewC>=0?'+':''}{previewC!=null?previewC.toFixed(1):'—'}
                        </div>
                        <div style={{fontSize:10,color:'var(--muted)'}}>{nm.type==='agua'?'m³':'kWh'} consumidos</div>
                      </div>
                    </div>
                  </div>
                ):(
                  <div style={{background:'rgba(0,0,0,.04)',borderRadius:9,padding:'9px 13px',fontSize:11,color:'var(--muted)'}}>
                    ℹ️ No hay lectura de la semana anterior para calcular consumo.
                  </div>
                )}
              </div>
            )}
            <div style={{fontSize:11,color:'var(--muted)',background:'var(--gold-dim)',borderRadius:8,padding:'8px 12px',marginBottom:4}}>
              📅 Se registrará para: <strong>{nm.type==='luz'?mesLabel(claveGuardado):claveGuardado}</strong>
            </div>
            <div className="macts">
              <button className="mcancel" onClick={()=>setShowAdd(false)}>Cancelar</button>
              <button className="msave" onClick={save} disabled={!nm.value}>Guardar</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Carga por casa: todos los períodos de una unidad ── */}
      {showUnidad&&(()=>{
        const year = now.getFullYear() - (viewMode==='year' ? offset : 0);
        const periodos = periodosDelAno(year);
        const guardado = k => measurements.find(m=>m.unitId===ueUnit&&m.type===type&&m.week===k);
        const valorDe = k => ueVals[k] !== undefined ? ueVals[k] : (guardado(k)?.value ?? '');
        const cambiados = periodos.filter(p=>{
          const v = ueVals[p.key];
          if (v === undefined || v === '') return false;
          return aNumero(v) !== (guardado(p.key)?.value ?? null);
        });

        const guardarTodo = async () => {
          if (cambiados.length===0) return;
          let n = 0;
          for (const p of cambiados) {
            setUeBusy(`Guardando ${++n} de ${cambiados.length}...`);
            await authFetch('/measurements',{method:'POST',body:JSON.stringify({
              unitId: ueUnit, type, value: aNumero(ueVals[p.key]), week: p.key
            })});
          }
          const allM = await authFetch('/measurements').then(r=>r.ok?r.json():null);
          if (allM) setM(allM);
          setUeBusy('');
          setUeVals({});
          setShowUnidad(false);
        };

        return (
          <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&!ueBusy&&setShowUnidad(false)}>
            <div style={{background:'var(--surface)',borderRadius:14,padding:'16px',maxWidth:400,width:'94%',
              maxHeight:'88vh',display:'flex',flexDirection:'column'}}>
              <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)',marginBottom:3}}>
                {esLuz?'⚡ Luz':'💧 Agua'} · {year}
              </div>
              <div style={{fontSize:10.5,color:'var(--muted)',marginBottom:11,lineHeight:1.4}}>
                {esLuz
                  ? 'Consumo de cada mes según la factura de ELMAR.'
                  : 'Lectura del medidor en cada semana.'}
              </div>

              <select className="minp msel" value={ueUnit} disabled={!!ueBusy}
                onChange={e=>{ setUeUnit(Number(e.target.value)); setUeVals({}); }}
                style={{marginBottom:10}}>
                {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
              </select>

              <div style={{flex:1,overflowY:'auto',display:'flex',flexDirection:'column',gap:5}} className="hide-scroll">
                {periodos.map(p=>{
                  const ya = guardado(p.key);
                  const editado = ueVals[p.key] !== undefined && String(ueVals[p.key]) !== String(ya?.value ?? '');
                  return (
                    <div key={p.key} style={{display:'flex',alignItems:'center',gap:9,
                      background:editado?'rgba(201,150,58,.09)':'var(--bg)',
                      border:`1px solid ${editado?'var(--gold)':'var(--border)'}`,
                      borderRadius:9,padding:'6px 10px'}}>
                      <div style={{width:82,flexShrink:0}}>
                        <div style={{fontSize:11.5,fontWeight:700,color:'var(--text)'}}>{p.label}</div>
                        {ya&&<div style={{fontSize:8.5,color:'var(--done)'}}>ya cargado</div>}
                      </div>
                      <input type="text" inputMode="decimal" disabled={!!ueBusy}
                        value={valorDe(p.key)}
                        onChange={e=>setUeVals(v=>({...v,[p.key]:soloDecimal(e.target.value)}))}
                        placeholder="—"
                        style={{flex:1,minWidth:0,background:'var(--surface)',border:'1px solid var(--border)',
                          borderRadius:7,padding:'7px 9px',fontSize:14,fontWeight:700,color:'var(--text)',
                          outline:'none',textAlign:'right',fontFamily:'monospace'}}/>
                      <span style={{fontSize:10,color:'var(--muted)',width:26,flexShrink:0}}>{unit2}</span>
                    </div>
                  );
                })}
              </div>

              <div style={{display:'flex',gap:8,marginTop:12}}>
                <button onClick={()=>!ueBusy&&setShowUnidad(false)} disabled={!!ueBusy}
                  style={{flex:1,background:'var(--bg)',color:'var(--muted)',border:'1px solid var(--border)',
                    borderRadius:9,padding:'11px',fontWeight:700,fontSize:13,cursor:'pointer'}}>Cerrar</button>
                <button onClick={guardarTodo} disabled={!!ueBusy||cambiados.length===0}
                  style={{flex:2,background:cambiados.length?'var(--gold)':'var(--border)',color:'#1a1208',
                    border:'none',borderRadius:9,padding:'11px',fontWeight:800,fontSize:13,
                    cursor:cambiados.length?'pointer':'default'}}>
                  {ueBusy || (cambiados.length ? `Guardar ${cambiados.length}` : 'Sin cambios')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Scan Modal ─────────────────────────────────────────── */}
      {showScan&&(()=>{
        // La toma rápida sirve para los dos: agua por semana, luz por mes
        const currentWk = esLuz ? monthKey(offset) : getISOWeek(0);
        const prevKey   = esLuz ? monthKey(offset+1) : getISOWeek(1);
        const uid = scanUnits[scanIdx];
        const unitName = uid ? uname(uid) : '';
        const prevM = uid ? measurements.find(m=>m.unitId===uid&&m.type===type&&m.week===prevKey) : null;
        const uni   = esLuz ? 'kWh' : 'm³';

        const saveScan = async () => {
          if (!scanVal || !uid) return;
          setScanSaved(true);
          const r = await authFetch('/measurements',{method:'POST',body:JSON.stringify({
            unitId:uid, type, value:aNumero(scanVal), week:currentWk
          })});
          if (r.ok) {
            const allM = await authFetch('/measurements').then(r2=>r2.ok?r2.json():[]);
            setM(allM);
            setScanResults(prev=>[...prev,{uid,name:unitName,value:aNumero(scanVal)}]);
            setScanVal('');
            setScanSaved(false);
            if (scanIdx + 1 >= scanUnits.length) {
              setScanDone(true);
            } else {
              setScanIdx(i=>i+1);
            }
          } else {
            setScanSaved(false);
          }
        };

        const skip = () => {
          setScanVal('');
          if (scanIdx + 1 >= scanUnits.length) setScanDone(true);
          else setScanIdx(i=>i+1);
        };

        return (
          <div className="overlay" onClick={e=>e.target===e.currentTarget&&setShowScan(false)}>
            <div className="modal" style={{maxWidth:360}}>
              <div className="mhandle"/>
              {scanDone ? (
                <div style={{textAlign:'center',padding:'8px 0 12px'}}>
                  <div style={{fontSize:36,marginBottom:8}}>✅</div>
                  <div style={{fontSize:17,fontWeight:700,fontFamily:'var(--serif)',marginBottom:4}}>Toma completada</div>
                  <div style={{fontSize:12,color:'var(--muted)',marginBottom:16}}>{scanResults.length} de {scanUnits.length} unidades registradas — {esLuz?mesLabel(currentWk):currentWk}</div>
                  <div style={{background:'var(--bg)',borderRadius:10,padding:'10px 12px',marginBottom:16,maxHeight:220,overflowY:'auto',textAlign:'left'}}>
                    {scanResults.map((r,i)=>(
                      <div key={i} style={{display:'flex',justifyContent:'space-between',padding:'5px 0',borderBottom:'1px solid var(--border)',fontSize:13}}>
                        <span style={{fontWeight:600}}>{r.name}</span>
                        <span style={{color:'var(--gold)'}}>{r.value} {uni}</span>
                      </div>
                    ))}
                  </div>
                  <button onClick={()=>setShowScan(false)} style={{width:'100%',background:'var(--gold)',color:'#fff',border:'none',borderRadius:9,padding:'11px',fontWeight:700,fontSize:14,cursor:'pointer'}}>
                    Cerrar
                  </button>
                </div>
              ) : (
                <>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:4}}>
                    <div style={{fontSize:11,color:'var(--muted)',fontWeight:600}}>
                      {esLuz?`⚡ LUZ — ${mesLabel(currentWk)}`:`💧 AGUA — ${currentWk}`}
                    </div>
                    <div style={{fontSize:11,color:'var(--muted)'}}>{scanIdx+1} / {scanUnits.length}</div>
                  </div>
                  {/* Progress bar */}
                  <div style={{height:4,background:'var(--border)',borderRadius:4,marginBottom:14,overflow:'hidden'}}>
                    <div style={{height:'100%',width:`${((scanIdx)/scanUnits.length)*100}%`,background:'var(--gold)',borderRadius:4,transition:'width .3s'}}/>
                  </div>
                  <div style={{fontSize:24,fontWeight:700,fontFamily:'var(--serif)',marginBottom:2}}>{unitName}</div>
                  {prevM ? (
                    <div style={{fontSize:12,color:'var(--muted)',marginBottom:14}}>{esLuz?'Mes anterior':'Semana anterior'}: <strong>{prevM.value} {uni}</strong></div>
                  ) : (
                    <div style={{fontSize:12,color:'var(--muted)',marginBottom:14}}>Sin registro anterior</div>
                  )}
                  <input
                    autoFocus
                    type="text"
                    inputMode="decimal"
                    className="minp"
                    style={{fontSize:26,textAlign:'center',fontWeight:700,padding:'14px',marginBottom:12}}
                    placeholder="0.00"
                    value={scanVal}
                    onChange={e=>setScanVal(soloDecimal(e.target.value))}
                    onKeyDown={e=>{ if(e.key==='Enter'&&scanVal) saveScan(); }}
                  />
                  <div style={{display:'flex',gap:8}}>
                    <button onClick={skip} style={{flex:1,background:'var(--surface)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:9,padding:'11px',fontWeight:600,fontSize:13,cursor:'pointer'}}>
                      Omitir
                    </button>
                    <button onClick={saveScan} disabled={!scanVal||scanSaved} style={{flex:2,background:scanVal?'var(--gold)':'var(--border)',color:'#fff',border:'none',borderRadius:9,padding:'11px',fontWeight:700,fontSize:14,cursor:scanVal?'pointer':'default',transition:'background .15s'}}>
                      {scanSaved?'Guardando...':'Siguiente →'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}

/* USERS SCREEN */
function UsersScreen() {
  const { authFetch, user } = useAuth();
  const [users,   setUsers]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editU,   setEditU]   = useState(null);

  const load = useCallback(()=>{
    authFetch('/users').then(r=>r.ok?r.json():[]).then(u=>{setUsers(u);setLoading(false);});
  },[authFetch]);
  useEffect(()=>{load();},[load]);

  const del = async u => {
    if(!confirm('Eliminar usuario?')) return;
    await authFetch(`/users/${u.id}`,{method:'DELETE'});
    load();
  };

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      <div className="header">
        <div className="header-title">Usuarios</div>
        <div style={{fontSize:11,color:'rgba(255,255,255,.32)'}}>{users.length} registrados</div>
      </div>
      <div className="page">
        {loading?<div className="spinner"/>:(
          <div className="sec-pad" style={{paddingBottom:84}}>
            {users.map(u=>(
              <div key={u.id} className="uucard">
                <div className="uuav">{u.displayName[0].toUpperCase()}</div>
                <div style={{flex:1}}>
                  <div style={{fontSize:14,fontWeight:700}}>{u.displayName}</div>
                  <div style={{fontSize:11,color:'var(--muted)'}}>@{u.username}</div>
                </div>
                <div style={{display:'flex',gap:6}}>
                  <button className="ibtn" onClick={()=>setEditU(u)}><Ic d={D.edit} sz={13}/></button>
                  {u.username!==user.username&&<button className="ibtn danger" onClick={()=>del(u)}><Ic d={D.trash} sz={13}/></button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <button className="fab" onClick={()=>setShowAdd(true)}><Ic d={D.uplus} sz={16}/> Agregar</button>
      {showAdd&&<UserModal onClose={()=>setShowAdd(false)} onSaved={()=>{setShowAdd(false);load();}}/>}
      {editU&&<UserModal user={editU} onClose={()=>setEditU(null)} onSaved={()=>{setEditU(null);load();}}/>}
    </div>
  );
}

function UserModal({ user, onClose, onSaved }) {
  const { authFetch } = useAuth();
  const [dn, setDn] = useState(user?.displayName||'');
  const [un, setUn] = useState(user?.username||'');
  const [pw, setPw] = useState('');
  const [busy,setBusy]=useState(false);

  const save = async () => {
    setBusy(true);
    if(user){
      const b={};
      if(dn) b.displayName=dn;
      if(pw) b.password=pw;
      await authFetch(`/users/${user.id}`,{method:'PATCH',body:JSON.stringify(b)});
    } else {
      await authFetch('/users',{method:'POST',body:JSON.stringify({username:un,password:pw,displayName:dn})});
    }
    setBusy(false); onSaved();
  };

  return (
    <div className="overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="modal">
        <div className="mhandle"/>
        <div className="mtitle">{user?'Editar Usuario':'Nuevo Usuario'}</div>
        {!user&&(
          <div className="msec"><span className="mlbl">Nombre de usuario</span>
            <input className="minp" value={un} onChange={e=>setUn(e.target.value)} placeholder="usuario" autoCapitalize="none"/></div>
        )}
        <div className="msec"><span className="mlbl">Nombre completo</span>
          <input className="minp" value={dn} onChange={e=>setDn(e.target.value)} placeholder="Nombre visible"/></div>
        <div className="msec"><span className="mlbl">{user?'Nueva contraseña (opcional)':'Contraseña'}</span>
          <input className="minp" type="password" value={pw} onChange={e=>setPw(e.target.value)} placeholder="••••••••"/></div>
        <div className="macts">
          <button className="mcancel" onClick={onClose}>Cancelar</button>
          <button className="msave" onClick={save} disabled={busy||(!user&&(!un||!pw||!dn))}>
            {busy?'Guardando...':user?'Guardar':'Crear'}
          </button>
        </div>
      </div>
    </div>
  );
}

/* WAKE MESSAGE */
function WakeMessage() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSecs(s => s+1), 1000);
    return () => clearInterval(t);
  }, []);
  if (secs < 4) return null;
  return (
    <div style={{fontSize:11,color:'rgba(255,255,255,.3)',textAlign:'center',maxWidth:220,lineHeight:1.6}}>
      {secs < 10 ? 'Conectando con el servidor...' : 'El servidor esta despertando, puede tardar hasta 30 segundos...'}
    </div>
  );
}

/* DASHBOARD SCREEN */
function DashboardScreen({ onNavigate }) {
  const { user, tasks:allTasks, measurements, loadDemoData, reservations, authFetch, reloadTasks } = useAuth();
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
      <div className="dash-hd">
        <div className="dash-greeting">{greeting()}</div>
        <div className="dash-name">{user?.displayName||user?.username} 👋</div>
        <div className="dash-kpis">
          <div className="dash-kpi">
            <div className="dash-kpi-n" style={{color:'var(--urgent)'}}>{urgentes.length}</div>
            <div className="dash-kpi-l">Urgente</div>
          </div>
          <div className="dash-kpi">
            <div className="dash-kpi-n" style={{color:'var(--gold)'}}>{pendientes.length}</div>
            <div className="dash-kpi-l">Pendiente</div>
          </div>
          <div className="dash-kpi">
            <div className="dash-kpi-n" style={{color:'#2471a3'}}>{enProceso.length}</div>
            <div className="dash-kpi-l">Proceso</div>
          </div>
          <div className="dash-kpi">
            <div className="dash-kpi-n" style={{color:'var(--done)'}}>{completadas.length}</div>
            <div className="dash-kpi-l">Listas</div>
          </div>
        </div>
      </div>

      <div className="dash-body">
        <div className="dash-cols">
        <div className="dash-col">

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
          const pendientes = eventos.filter(ev=>!yaExiste(ev));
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


/* RESERVATIONS SCREEN */
function ReservationsScreen() {
  const { user, reservations, setReservations, saveReservations, cancellations, setCancellations, saveCancellations, tasks:allTasks, expenses, fetchExpenses, addExpense, deleteExpense, updateExpense, deleteExpensesRange } = useAuth();
  const tasks = allTasks || [];
  const now = new Date();
  const isAdmin = user?.username === 'admin';
  const [selYear, setSelYear] = useState(now.getFullYear());
  const [selYear2, setSelYear2] = useState(null); // comparison year
  const [selMonth, setSelMonth] = useState(null);
  const [selUnit, setSelUnit] = useState('all');
  const [priceUnit, setPriceUnit] = useState('all'); // unidad para historial de tarifas
  const [showExpForm, setShowExpForm] = useState(false);
  const [expBusy, setExpBusy] = useState(false);
  const [expF, setExpF] = useState({unitId:1,concept:'',amount:'',category:'mantenimiento',date:new Date().toISOString().slice(0,10)});
  const [qbRows, setQbRows] = useState(null);      // filas parseadas del CSV de QuickBooks
  const [qbBusy, setQbBusy] = useState(false);
  const [qbProgress, setQbProgress] = useState('');
  const [qbRate, setQbRate] = useState('1.78');    // tasa AWG → USD
  const [qbReplace, setQbReplace] = useState(true); // reemplazar período al importar (evita duplicados)
  const [qbFrom, setQbFrom] = useState('');         // importar solo desde esta fecha (protege lo ya organizado)
  const [expOpenMonth, setExpOpenMonth] = useState({}); // {'2026-01': true}
  const [expOpenUnit, setExpOpenUnit] = useState({});   // {'2026-01_8': true}
  const [expOpenName, setExpOpenName] = useState({});   // {'2026-01_8_Kooyman': true}
  const [expDelBusy, setExpDelBusy] = useState('');     // texto de progreso al borrar período
  const [qbCompare, setQbCompare] = useState(null);     // {facturado, cobrado} del reporte por fecha
  const [editExp, setEditExp] = useState(null);          // gasto en edición
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'calendar' | 'ingresos'
  const [viewDay, setViewDay] = useState(()=>{ const d=new Date(); d.setHours(0,0,0,0); return d; });
  const addDays = (d, n) => { const r=new Date(d); r.setDate(r.getDate()+n); return r; };
  const fmtDay = d => d.toLocaleDateString('es-ES',{weekday:'short',day:'numeric',month:'short'});
  const isToday = viewDay.toDateString() === (new Date()).toDateString();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth());
  const [incYear, setIncYear] = useState(now.getFullYear());
  const [incMonth, setIncMonth] = useState(null); // null = año completo
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState(null); // {stats, ok, error}
  const [retirar, setRetirar] = useState([]);   // ids de reservas ausentes a quitar
  const [retBusy, setRetBusy] = useState(false);
  // Reservas que estaban guardadas y no vinieron en el CSV: se marcan para
  // quitarlas. No se borran solas porque "ausente" también puede significar
  // que el archivo venía recortado.
  const [quitarSel, setQuitarSel] = useState({});
  const [quitarBusy, setQuitarBusy] = useState(false);
  const rentableUnits = UNIT_IDS.filter(id=>id!==100&&id!==101);   // histórico: incluye las vendidas
  const rentableActivas = rentableUnits.filter(uid=>!vendidaHoy(uid)); // las que son tuyas hoy
  const MONTHS = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
  const MONTHS_FULL = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

  // Parse income string → number
  const parseIncome = str => {
    if (!str) return 0;
    const n = parseFloat(String(str).replace(/[^0-9.-]/g,''));
    return isNaN(n) ? 0 : n;
  };
  const fmtMoney = n => '$'+n.toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:0});
  const fmtMoney2 = n => '$'+n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmtShort = iso => { const [y,m,d]=iso.split('-').map(Number); const MM=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']; return `${d} ${MM[m-1]}`; };

  // Occupied units right now
  const occupiedNow = rentableActivas.filter(uid=>
    reservations.some(r=>r.unitId===uid&&r.checkIn<=now&&r.checkOut>=now)
  );

  // Get occupancy % for a unit in a given month
  const getMonthOcc = (uid, year, month) => {
    const mStart = new Date(year, month, 1);
    const mEnd   = new Date(year, month+1, 0, 23, 59, 59);
    const days   = mEnd.getDate();
    let occ = 0;
    reservations.filter(r=>uid==='all'?true:r.unitId===uid).forEach(r=>{
      const s = r.checkIn < mStart ? mStart : r.checkIn;
      const e = r.checkOut > mEnd  ? mEnd   : r.checkOut;
      if (s < e) occ += (e-s)/(1000*60*60*24);
    });
    // Se divide por los días en que cada unidad fue tuya: una unidad vendida deja de contar desde la venta
    const divisor = uid==='all' ? rentableUnits.reduce((s,u)=>s+diasActivosMes(u,year,month),0) : diasActivosMes(uid,year,month);
    return divisor>0 ? Math.min(100, Math.round(occ/divisor*100)) : 0;
  };

  // Monthly data for selected year
  const monthlyData = MONTHS.map((lbl,i)=>({
    month: i, lbl,
    occ: getMonthOcc(selUnit==='all'?'all':parseInt(selUnit), selYear, i),
    res: reservations.filter(r=>{
      const inMonth = r.checkIn.getFullYear()===selYear&&r.checkIn.getMonth()===i ||
                      r.checkOut.getFullYear()===selYear&&r.checkOut.getMonth()===i ||
                      (r.checkIn<=new Date(selYear,i,1)&&r.checkOut>=new Date(selYear,i+1,0));
      return inMonth && (selUnit==='all'||r.unitId===parseInt(selUnit));
    }).length,
  }));

  // Top units filtered by selected year (or all)
  const unitStats = rentableUnits.map(uid=>{
    const filtered = selYear==='all'
      ? reservations.filter(r=>r.unitId===uid)
      : reservations.filter(r=>r.unitId===uid&&(
          r.checkIn.getFullYear()===selYear || r.checkOut.getFullYear()===selYear ||
          (r.checkIn.getFullYear()<selYear && r.checkOut.getFullYear()>selYear)
        ));
    const nights = filtered.reduce((s,r)=>{
      if (selYear==='all') return s + Math.max(0, Math.round((r.checkOut-r.checkIn)/(1000*60*60*24)));
      const yStart = new Date(selYear,0,1);
      const yEnd   = new Date(selYear,11,31,23,59,59);
      const start  = r.checkIn  < yStart ? yStart : r.checkIn;
      const end    = r.checkOut > yEnd   ? yEnd   : r.checkOut;
      return s + Math.max(0, Math.round((end-start)/(1000*60*60*24)));
    },0);
    return { uid, nights, yearRes:filtered.length };
  }).filter(u=>u.yearRes>0).sort((a,b)=>b.nights-a.nights);

  // Checkins/checkouts this week
  const weekEnd = new Date(now); weekEnd.setDate(now.getDate()+7);
  const thisWeek = reservations.filter(r=>
    (r.checkIn>=now&&r.checkIn<=weekEnd)||(r.checkOut>=now&&r.checkOut<=weekEnd)
  ).sort((a,b)=>a.checkIn-b.checkIn);

  const fmt = d => d.toLocaleDateString('es-VE',{day:'numeric',month:'short'});
  const maxOcc = Math.max(...monthlyData.map(m=>m.occ), 1);

  const years = [...new Set(reservations.map(r=>r.checkIn.getFullYear()))].sort((a,b)=>b-a);
  if (selYear!=='all' && !years.includes(selYear) && years.length>0) setSelYear(years[0]);

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      {/* HEADER - solid block, content scrolls below */}
      <div style={{flexShrink:0,background:'var(--dark2)',borderBottom:'1px solid rgba(201,150,58,.15)'}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'14px 16px 10px'}}>
          <div style={{fontFamily:'var(--serif)',fontSize:22,fontWeight:700,color:'#fff'}}>Reservas</div>
          <label style={{display:'flex',alignItems:'center',gap:5,background:'rgba(201,150,58,.15)',color:'var(--gold)',border:'1px solid rgba(201,150,58,.3)',borderRadius:8,padding:'6px 10px',fontSize:10,fontWeight:800,cursor:'pointer',flexShrink:0}}>
            &#8635; {reservations.length>0?'Actualizar CSV':'Subir CSV'}
            {/* multiple: Hostaway corta la exportación en 1000 filas, así que el
                histórico sale en varios archivos. Se procesan juntos: si se
                subieran de a uno, cada archivo marcaría como ausentes las
                reservas de los otros. */}
            <input type="file" accept=".csv" multiple style={{display:'none'}} onChange={e=>{
              const files=[...e.target.files]; if(!files.length) return;
              const leer = f => new Promise(res=>{ const rd=new FileReader();
                rd.onload=ev=>res(String(ev.target.result||'')); rd.onerror=()=>res(''); rd.readAsText(f); });
              (async () => {
                const textos = (await Promise.all(files.map(leer))).filter(Boolean);
                setImporting(true);
                setImportResult(null);
                try {
                  // Estadísticas sumadas de todos los archivos
                  const stats = textos.map(parseHostawayWithStats).reduce((a,b)=>({
                    totalRows:a.totalRows+b.totalRows, confirmed:a.confirmed+b.confirmed,
                    cancelled:a.cancelled+b.cancelled, ownerBlocks:a.ownerBlocks+b.ownerBlocks,
                    skippedOther:a.skippedOther+b.skippedOther,
                    skippedUnknownUnit:a.skippedUnknownUnit+b.skippedUnknownUnit,
                    skippedBadDate:a.skippedBadDate+b.skippedBadDate, skippedSold:(a.skippedSold||0)+(b.skippedSold||0),
                    unknownUnits:[...new Set([...a.unknownUnits,...b.unknownUnits])],
                  }));

                  // Unir todos los archivos antes de comparar contra la base
                  const dedup = lista => {
                    const vistos = new Set();
                    return lista.filter(r=>{
                      const k = resNum(r) ? `R${resNum(r)}_${r.unitId}`
                                          : `F${r.unitId}_${r.checkIn.getTime()}_${r.checkOut.getTime()}`;
                      if (vistos.has(k)) return false;
                      vistos.add(k); return true;
                    });
                  };
                  const resCsv  = dedup(textos.flatMap(parseHostawayCSV));
                  const cancCsv = dedup(textos.flatMap(parseHostawayCancellationsCSV));
                  const nArchivos = textos.length;

                  // Hostaway exporta máximo 1000 filas: se acumula en vez de
                  // reemplazar, para poder reconstruir el histórico completo.
                  const fusion = mergeReservations(reservations, resCsv, cancCsv);
                  const res = fusion.lista;
                  const mergeStats = fusion.stats;
                  const cancFusion = mergeReservations(cancellations, cancCsv);
                  const canc = cancFusion.lista;

                  // Los fallos de importación no dan error: hay que buscarlos.
                  const anomalias = detectarAnomalias({
                    existentes: reservations, resCsv, cancCsv,
                    listaFinal: res, retiradas: fusion.retiradas,
                  });
                  if (anomalias.graves > 0) {
                    const ok = confirm(
                      `Se detectaron ${anomalias.graves} anomalía(s) grave(s) en este archivo.\n\n` +
                      anomalias.lista.filter(a=>a.nivel==='grave').slice(0,5)
                        .map(a=>`• ${a.tipo}: ${a.detalle}`).join('\n') +
                      `\n\n¿Guardar igual? El detalle completo queda en el resumen.`
                    );
                    if (!ok) { setImporting(false); e.target.value=''; return; }
                  }

                  // Calcular ingresos del año actual del CSV nuevo (snapshot)
                  const calcYearIncome = (rlist, yr) => rlist
                    .filter(r=>r.checkOut.getFullYear()===yr)
                    .reduce((s,r)=>s+parseIncome(r.income),0);
                  const thisYr = new Date().getFullYear();
                  const newTotal = calcYearIncome(res, thisYr);

                  // Desglose por unidad del año actual (para comparación detallada)
                  const calcByUnit = (rlist, yr) => {
                    const map = {};
                    rlist.filter(r=>r.checkOut.getFullYear()===yr).forEach(r=>{
                      map[r.unitId] = (map[r.unitId]||0) + parseIncome(r.income);
                    });
                    return map;
                  };
                  const newByUnit = calcByUnit(res, thisYr);

                  // Reservas por unidad (para ver qué reserva causó cada cambio)
                  const calcResByUnit = (rlist, yr) => {
                    const map = {};
                    rlist.filter(r=>r.checkOut.getFullYear()===yr).forEach(r=>{
                      const uid = r.unitId;
                      if (!map[uid]) map[uid] = [];
                      map[uid].push({
                        g: r.guest,
                        ci: r.checkIn.toISOString().slice(0,10),
                        co: r.checkOut.toISOString().slice(0,10),
                        inc: parseIncome(r.income),
                      });
                    });
                    return map;
                  };
                  const newResByUnit = calcResByUnit(res, thisYr);

                  // Leer snapshot anterior (si existe)
                  let snapshotDiff = null;
                  let unitChanges = null;
                  try {
                    const prev = JSON.parse(localStorage.getItem('pas_income_snapshot'));
                    if (prev && prev.year===thisYr && typeof prev.total==='number') {
                      snapshotDiff = { prevTotal: prev.total, diff: newTotal - prev.total, date: prev.date };
                      // Comparar unidad por unidad con detalle de reservas (si el snapshot tiene resByUnit)
                      if (prev.resByUnit && typeof prev.resByUnit==='object') {
                        const keyOf = r => `${r.g}|${r.ci}|${r.co}`;
                        const allUids = new Set([...Object.keys(prev.resByUnit), ...Object.keys(newResByUnit)]);
                        const changes = [];
                        allUids.forEach(uidStr=>{
                          const uid = Number(uidStr);
                          const beforeList = prev.resByUnit[uidStr] || [];
                          const afterList  = newResByUnit[uidStr] || [];
                          const beforeMap = {}; beforeList.forEach(r=>{ beforeMap[keyOf(r)]=r; });
                          const afterMap  = {}; afterList.forEach(r=>{ afterMap[keyOf(r)]=r; });
                          const resChanges = [];
                          afterList.forEach(r=>{
                            const b = beforeMap[keyOf(r)];
                            if (!b) resChanges.push({ ...r, delta:r.inc, type:'add' });
                            else if (Math.abs(r.inc-b.inc)>=1) resChanges.push({ ...r, delta:r.inc-b.inc, type:'mod' });
                          });
                          beforeList.forEach(r=>{ if(!afterMap[keyOf(r)]) resChanges.push({ ...r, delta:-r.inc, type:'del' }); });
                          const beforeTotal = beforeList.reduce((s,r)=>s+r.inc,0);
                          const afterTotal  = afterList.reduce((s,r)=>s+r.inc,0);
                          const d = afterTotal - beforeTotal;
                          if (Math.abs(d)>=1 || resChanges.length>0) {
                            resChanges.sort((a,b)=>a.ci.localeCompare(b.ci));
                            changes.push({ uid, before:beforeTotal, after:afterTotal, diff:d, res:resChanges });
                          }
                        });
                        changes.sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff));
                        if (changes.length>0) unitChanges = changes;
                      }
                    }
                  } catch(e) {}

                  // Guardar y verificar resultado
                  const r1 = await saveReservations(res);
                  const r2 = await saveCancellations(canc);
                  if (r1.ok && r2.ok) {
                    setReservations(res);
                    setCancellations(canc);
                    // Guardar nuevo snapshot (con desglose y reservas por unidad)
                    localStorage.setItem('pas_income_snapshot', JSON.stringify({
                      year: thisYr, total: newTotal, byUnit: newByUnit, resByUnit: newResByUnit, date: new Date().toLocaleDateString('es-VE')
                    }));
                    setImportResult({ ok:true, stats, mergeStats, anomalias, nArchivos, csvCount:resCsv.length,
                                      imported:res.length, importedCanc:canc.length, snapshotDiff, unitChanges, newTotal });
                  } else {
                    setImportResult({ ok:false, error:(r1.error||r2.error||'Error desconocido') });
                  }
                } catch(err) {
                  setImportResult({ ok:false, error:'No se pudieron leer los archivos. ¿Son CSV de Hostaway?' });
                }
                setQuitarSel({});
                setImporting(false);
                e.target.value=''; // permitir resubir los mismos archivos
              })();
            }}/>
          </label>
        </div>
        {reservations.length>0&&<>
        <div style={{display:'flex',borderBottom:'1px solid rgba(255,255,255,.08)',margin:'0 16px'}}>
          {[['overview','Resumen'],['calendar','Calendario'],...(isAdmin?[['ingresos','Ingresos']]:[]  )].map(([id,lbl])=>(
            <button key={id} onClick={()=>setActiveTab(id)} style={{
              flex:1,padding:'8px 4px',fontSize:11,fontWeight:700,border:'none',background:'none',
              color:activeTab===id?'var(--gold)':'rgba(255,255,255,.35)',cursor:'pointer',
              borderBottom:activeTab===id?'2px solid var(--gold)':'2px solid transparent',
            }}>{lbl}</button>
          ))}
        </div>
        <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:6,padding:'10px 16px 14px'}}>
          {[
            {n:occupiedNow.length+'/'+rentableActivas.length, l:'Ocupadas', c:'var(--urgent)'},
            {n:getMonthOcc('all',now.getFullYear(),now.getMonth())+'%', l:'Este mes', c:'var(--gold)'},
            {n:reservations.filter(r=>r.checkIn>=new Date(now.getFullYear(),0,1)).length, l:''+now.getFullYear(), c:'var(--gold2)'},
            {n:thisWeek.length, l:'Sem. actual', c:'var(--done)'},
          ].map((k,i)=>(
            <div key={i} style={{background:'rgba(255,255,255,.06)',border:'1px solid rgba(255,255,255,.08)',borderRadius:10,padding:'9px 6px',textAlign:'center'}}>
              <div style={{fontSize:18,fontWeight:800,fontFamily:'var(--serif)',color:k.c,lineHeight:1}}>{k.n}</div>
              <div style={{fontSize:8,color:'rgba(255,255,255,.4)',textTransform:'uppercase',letterSpacing:.4,marginTop:4,fontWeight:700,lineHeight:1}}>{k.l}</div>
            </div>
          ))}
        </div>
        </>}
      </div>

      {reservations.length===0?(
        <div className="empty" style={{marginTop:60}}>
          <div style={{fontSize:48,marginBottom:12}}>📅</div>
          <div className="empty-t">Sin datos de reservas</div>
          <div className="empty-s">Subí el CSV exportado de Hostaway para ver el análisis de ocupación</div>
        </div>
      ):activeTab==='calendar'?(
        /* ── CALENDAR VIEW ── */
        <div style={{flex:1,overflowY:'auto',padding:'14px 16px 80px'}} className="hide-scroll">
          {(()=>{
            const daysInMonth = new Date(calYear, calMonth+1, 0).getDate();
            const days = Array.from({length:daysInMonth},(_,i)=>i+1);
            const getResByDay = (uid, day) => {
              const d = new Date(calYear, calMonth, day);
              const next = new Date(calYear, calMonth, day+1);
              return reservations.find(r=>r.unitId===uid&&r.checkIn<next&&r.checkOut>d);
            };
            const sameDay = (d,day) => d.getDate()===day&&d.getMonth()===calMonth&&d.getFullYear()===calYear;
            const getCheckIn  = (uid,day) => reservations.find(r=>r.unitId===uid&&sameDay(r.checkIn,day));
            const getCheckOut = (uid,day) => reservations.find(r=>r.unitId===uid&&sameDay(r.checkOut,day));
            const isCheckIn  = (uid,day) => !!getCheckIn(uid,day);
            const isCheckOut = (uid,day) => !!getCheckOut(uid,day);
            return (
              <div>
                <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:14,background:'var(--dark2)',borderRadius:12,padding:'10px 14px'}}>
                  <button onClick={()=>{ let m=calMonth-1,y=calYear; if(m<0){m=11;y--;} setCalMonth(m);setCalYear(y);}} style={{background:'rgba(255,255,255,.08)',border:'none',color:'rgba(255,255,255,.7)',fontSize:16,cursor:'pointer',padding:'4px 10px',borderRadius:8,fontWeight:700}}>‹</button>
                  <div>
                    <div style={{fontFamily:'var(--serif)',fontSize:18,fontWeight:700,color:'#fff',textAlign:'center',lineHeight:1.1}}>{MONTHS_FULL[calMonth]}</div>
                    <div style={{fontSize:10,color:'rgba(255,255,255,.35)',textAlign:'center',marginTop:2,fontWeight:600}}>{calYear}</div>
                  </div>
                  <button onClick={()=>{ let m=calMonth+1,y=calYear; if(m>11){m=0;y++;} setCalMonth(m);setCalYear(y);}} style={{background:'rgba(255,255,255,.08)',border:'none',color:'rgba(255,255,255,.7)',fontSize:16,cursor:'pointer',padding:'4px 10px',borderRadius:8,fontWeight:700}}>›</button>
                </div>
                <div style={{overflowX:'auto',borderRadius:12,border:'1px solid var(--border)',background:'var(--surface)'}} className="hide-scroll">
                  <table style={{borderCollapse:'separate',borderSpacing:'2px',fontSize:9,width:'100%',padding:'8px'}}>
                    <thead>
                      <tr>
                        <th style={{textAlign:'left',padding:'4px 8px',color:'var(--muted)',fontWeight:800,fontSize:8,letterSpacing:.5,textTransform:'uppercase',position:'sticky',left:0,background:'var(--surface)',zIndex:2,width:52}}>Unidad</th>
                        {days.map(d=>{
                          const isToday=d===now.getDate()&&calMonth===now.getMonth()&&calYear===now.getFullYear();
                          const dow=new Date(calYear,calMonth,d).getDay();
                          const isWknd=dow===0||dow===6;
                          return <th key={d} style={{padding:'2px 1px',textAlign:'center',color:isToday?'var(--gold)':isWknd?'var(--text)':'var(--muted)',fontWeight:isToday?900:isWknd?700:400,fontSize:8,width:18}}>
                            {d}
                          </th>;
                        })}
                      </tr>
                    </thead>
                    <tbody>
                      {rentableUnits.filter(uid=>diasActivosMes(uid,calYear,calMonth)>0).map((uid,ri)=>(
                        <tr key={uid}>
                          <td style={{padding:'2px 8px',fontWeight:800,fontSize:9,color:'var(--gold)',position:'sticky',left:0,background:'var(--surface)',zIndex:1,whiteSpace:'nowrap',letterSpacing:.2}}>{uname(uid)}</td>
                          {days.map(d=>{
                            const res  = getResByDay(uid,d);
                            const cinRes  = getCheckIn(uid,d);
                            const coutRes = getCheckOut(uid,d);
                            const cin  = !!cinRes;
                            const cout = !!coutRes;
                            const both = cin && cout; // mismo día: sale uno, entra otro
                            const isToday=d===now.getDate()&&calMonth===now.getMonth()&&calYear===now.getFullYear();
                            const dow=new Date(calYear,calMonth,d).getDay();
                            const isWknd=dow===0||dow===6;
                            let bg,border='none',title='';
                            const OUT='rgba(184,50,50,.55)', IN='#2d6e4e', BUSY='rgba(45,110,78,.25)';
                            const OWN='rgba(139,115,85,.45)'; // bloqueo del propietario
                            const esOwn = r => r && r.isOwner;
                            if (both)      { bg=`linear-gradient(90deg, ${OUT} 0 50%, ${esOwn(cinRes)?OWN:IN} 50% 100%)`; title=`Sale: ${coutRes.guest} · Entra: ${cinRes.guest}`; }
                            else if (cin)  { bg=esOwn(cinRes)?OWN:IN; title=`${esOwn(cinRes)?'Bloqueo':'Entra'}: ${cinRes.guest}`; }
                            else if (cout) { bg=OUT; title=`Sale: ${coutRes.guest}`; }
                            else if (res)  { bg=esOwn(res)?OWN:BUSY; title=`${esOwn(res)?'Propietario · ':''}${res.guest}`; }
                            else           { bg=isWknd?'rgba(201,150,58,.06)':'transparent'; }
                            if (isToday)   { border='1.5px solid var(--gold)'; }
                            return (
                              <td key={d} title={title} style={{padding:'1px'}}>
                                <div style={{
                                  height:18,
                                  borderRadius: cin||cout?4:2,
                                  background:bg,
                                  border,
                                  display:'flex',alignItems:'center',justifyContent:'center',
                                  transition:'opacity .1s',
                                  cursor:res?'pointer':'default',
                                }}>
                                  {both&&<span style={{fontSize:6,color:'#fff',fontWeight:900}}>⇄</span>}
                                  {!both&&cin&&<span style={{fontSize:6,color:'#fff',fontWeight:900,letterSpacing:.3}}>IN</span>}
                                  {!both&&cout&&<span style={{fontSize:6,color:'rgba(255,255,255,.85)',fontWeight:900,letterSpacing:.3}}>OUT</span>}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{display:'flex',gap:14,marginTop:10,flexWrap:'wrap',padding:'0 2px'}}>
                  {[['#2d6e4e','Check-in'],['rgba(45,110,78,.25)','Ocupada'],['rgba(184,50,50,.55)','Check-out'],['linear-gradient(90deg, rgba(184,50,50,.55) 0 50%, #2d6e4e 50% 100%)','Sale/Entra'],['rgba(139,115,85,.45)','Propietario'],['transparent','Libre']].map(([c,l])=>(
                    <div key={l} style={{display:'flex',alignItems:'center',gap:6}}>
                      <div style={{width:16,height:12,borderRadius:3,background:c,border:'1px solid var(--border)'}}/>
                      <span style={{fontSize:10,color:'var(--muted)',fontWeight:600}}>{l}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
      ):activeTab==='ingresos'&&isAdmin?(
        /* ── INGRESOS VIEW ── */
        <div style={{flex:1,overflowY:'auto',padding:'14px 16px 80px',display:'flex',flexDirection:'column',gap:16}} className="hide-scroll">
          {(()=>{
            const allYears = [...new Set(reservations.map(r=>r.checkOut.getFullYear()))].sort((a,b)=>b-a);

            // Filter reservations by selected year (and optionally month) — based on checkOut
            // Los bloqueos de propietario no generan ingresos: quedan fuera de
            // totales, conteos y tarifa promedio (sí cuentan para ocupación).
            const resPago = reservations.filter(r=>!r.isOwner);
            const filtered = resPago.filter(r=>{
              if (r.checkOut.getFullYear()!==incYear) return false;
              if (incMonth!==null && r.checkOut.getMonth()!==incMonth) return false;
              return true;
            });

            const totalIncome = filtered.reduce((s,r)=>s+parseIncome(r.income),0);

            // Monthly breakdown for selected year — based on checkOut
            const monthlyIncome = MONTHS.map((lbl,i)=>{
              const mRes = resPago.filter(r=>r.checkOut.getFullYear()===incYear&&r.checkOut.getMonth()===i);
              const total = mRes.reduce((s,r)=>s+parseIncome(r.income),0);
              return {lbl, total, count:mRes.length, month:i};
            });
            const maxMonthly = Math.max(...monthlyIncome.map(m=>m.total),1);

            // Per-unit breakdown
            const byUnit = rentableUnits.map(uid=>{
              const uRes = filtered.filter(r=>r.unitId===uid);
              const total = uRes.reduce((s,r)=>s+parseIncome(r.income),0);
              return {uid, total, count:uRes.length};
            }).filter(u=>u.count>0).sort((a,b)=>b.total-a.total);
            const maxUnit = byUnit.length>0 ? byUnit[0].total : 1;

            // Year comparison: previous year — based on checkOut
            const prevYear = incYear-1;
            const prevTotal = resPago.filter(r=>r.checkOut.getFullYear()===prevYear)
              .reduce((s,r)=>s+parseIncome(r.income),0);
            const diffPct = prevTotal>0 ? Math.round((totalIncome-prevTotal)/prevTotal*100) : null;

            return (
              <>
                {/* Year selector */}
                <div style={{display:'flex',gap:6,alignItems:'center',flexWrap:'wrap'}}>
                  {allYears.map(y=>(
                    <button key={y} onClick={()=>{setIncYear(y);setIncMonth(null);}} style={{
                      padding:'5px 13px',borderRadius:8,fontSize:12,fontWeight:700,border:'1.5px solid',cursor:'pointer',
                      background:incYear===y?'rgba(201,150,58,.15)':'transparent',
                      borderColor:incYear===y?'var(--gold)':'var(--border)',
                      color:incYear===y?'var(--gold)':'var(--muted)',
                    }}>{y}</button>
                  ))}
                </div>

                <div className="ing-grid">
                <div className="ing-left">

                {/* KPI Cards */}
                <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:8}}>
                  <div style={{background:'var(--dark2)',border:'1px solid rgba(201,150,58,.2)',borderRadius:14,padding:'14px 16px',gridColumn:'1/-1'}}>
                    <div style={{fontSize:9,color:'rgba(201,150,58,.6)',textTransform:'uppercase',letterSpacing:2,fontWeight:800,marginBottom:4}}>
                      {incMonth!==null?MONTHS_FULL[incMonth]+' '+incYear:'Total '+incYear}
                    </div>
                    <div style={{fontFamily:'var(--serif)',fontSize:36,fontWeight:700,color:'var(--gold)',lineHeight:1}}>{fmtMoney(totalIncome)}</div>
                    <div style={{display:'flex',alignItems:'center',gap:8,marginTop:6}}>
                      <span style={{fontSize:11,color:'rgba(255,255,255,.35)'}}>{filtered.length} reservas</span>
                      {diffPct!==null&&incMonth===null&&(
                        <span style={{fontSize:11,fontWeight:700,color:diffPct>=0?'var(--done)':'var(--urgent)',background:diffPct>=0?'rgba(45,110,78,.15)':'rgba(184,50,50,.12)',padding:'1px 8px',borderRadius:6}}>
                          {diffPct>=0?'▲':'▼'} {Math.abs(diffPct)}% vs {prevYear}
                        </span>
                      )}
                    </div>
                  </div>
                  {(()=>{
                    const totalNights = filtered.reduce((s,r)=>s+Math.max(0,Math.round((r.checkOut-r.checkIn)/(1000*60*60*24))),0);

                    // Ocupación del mes seleccionado
                    let mejorMesKpi;
                    if (incMonth===null) {
                      mejorMesKpi = {l:'Mejor mes', v:(()=>{const best=monthlyIncome.reduce((a,b)=>b.total>a.total?b:a,monthlyIncome[0]);return best&&best.total>0?MONTHS[best.month]:'—';})(), c:'var(--done)'};
                    } else {
                      // Calcular % de ocupación del mes
                      const mStart = new Date(incYear, incMonth, 1);
                      const mEnd   = new Date(incYear, incMonth+1, 0);
                      const daysInMonth = mEnd.getDate();
                      let occDays = 0;
                      rentableUnits.forEach(uid=>{
                        reservations.filter(r=>r.unitId===uid).forEach(r=>{
                          const s = r.checkIn < mStart ? mStart : r.checkIn;
                          const e = r.checkOut > mEnd ? mEnd : r.checkOut;
                          if (s < e) occDays += (e-s)/(1000*60*60*24);
                        });
                      });
                      const dispUnidadDias = rentableUnits.reduce((s,u)=>s+diasActivosMes(u,incYear,incMonth),0);
                      const occRate = dispUnidadDias>0 ? Math.round(occDays / dispUnidadDias * 100) : 0;
                      mejorMesKpi = {l:'Ocupación', v:occRate+'%', c:'var(--done)'};
                    }

                    return [
                      {l:'Promedio/reserva', v:filtered.length>0?fmtMoney(Math.round(totalIncome/filtered.length)):'—', c:'var(--gold2)'},
                      {l:'Promedio/noche',   v:totalNights>0?fmtMoney(Math.round(totalIncome/totalNights)):'—',         c:'var(--gold2)'},
                      mejorMesKpi,
                    ];
                  })().map((k,i)=>(
                    <div key={i} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'12px 14px'}}>
                      <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:1.5,fontWeight:800,marginBottom:5}}>{k.l}</div>
                      <div style={{fontFamily:'var(--serif)',fontSize:20,fontWeight:700,color:k.c}}>{k.v}</div>
                    </div>
                  ))}
                </div>

                {/* Monthly bar chart */}
                {incMonth===null&&(
                  <div>
                    <div className="dash-section-title">📈 Ingresos por mes — {incYear}</div>
                    <div style={{display:'flex',gap:3,alignItems:'flex-end',height:110,padding:'0 2px'}}>
                      {monthlyIncome.map((m,i)=>{
                        const isCurrent = i===now.getMonth()&&incYear===now.getFullYear();
                        const barH = maxMonthly>0?Math.round(m.total/maxMonthly*100):0;
                        return (
                          <div key={i} style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:2,cursor:'pointer'}}
                            onClick={()=>setIncMonth(incMonth===i?null:i)}>
                            <div style={{fontSize:6,color:m.total>0?'var(--gold)':'transparent',fontWeight:700,lineHeight:1,whiteSpace:'nowrap'}}>
                              {m.total>0?'$'+Math.round(m.total/1000)+'k':''}
                            </div>
                            <div style={{width:'100%',height:80,display:'flex',alignItems:'flex-end'}}>
                              <div style={{
                                width:'100%',height:barH+'%',minHeight:m.total>0?3:0,
                                background:isCurrent?'var(--gold)':incMonth===i?'var(--gold2)':m.total>0?'rgba(201,150,58,.65)':'var(--border)',
                                borderRadius:'3px 3px 0 0',transition:'height .3s',
                              }}/>
                            </div>
                            <div style={{fontSize:7,color:isCurrent?'var(--gold)':incMonth===i?'var(--gold)':'var(--muted)',fontWeight:isCurrent||incMonth===i?800:400}}>{m.lbl}</div>
                          </div>
                        );
                      })}
                    </div>
                    <div style={{fontSize:9,color:'var(--muted)',textAlign:'center',marginTop:4}}>Toca un mes para ver detalle</div>
                  </div>
                )}

                {/* Month detail panel */}
                {incMonth!==null&&(
                  <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'12px 14px'}}>
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:10}}>
                      <div style={{fontSize:12,fontWeight:800,color:'var(--gold)'}}>{MONTHS_FULL[incMonth]} {incYear}</div>
                      <button onClick={()=>setIncMonth(null)} style={{fontSize:10,color:'var(--muted)',background:'var(--border)',border:'none',borderRadius:6,padding:'3px 9px',cursor:'pointer',fontWeight:700}}>Ver año ↩</button>
                    </div>
                    {/* Comparación vs mismo mes año anterior */}
                    {(()=>{
                      const prevMonthTotal = resPago.filter(r=>r.checkOut.getFullYear()===incYear-1&&r.checkOut.getMonth()===incMonth)
                        .reduce((s,r)=>s+parseIncome(r.income),0);
                      if (prevMonthTotal<=0) return null;
                      const diff = totalIncome - prevMonthTotal;
                      const pct = Math.round(diff/prevMonthTotal*100);
                      const up = diff>=0;
                      return (
                        <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:10,padding:'8px 10px',background:up?'rgba(45,110,78,.08)':'rgba(184,50,50,.06)',borderRadius:9,border:`1px solid ${up?'rgba(45,110,78,.2)':'rgba(184,50,50,.15)'}`}}>
                          <span style={{fontSize:18}}>{up?'📈':'📉'}</span>
                          <div style={{flex:1}}>
                            <div style={{fontSize:12,fontWeight:800,color:up?'var(--done)':'var(--urgent)'}}>
                              {up?'+':''}{fmtMoney(diff)} <span style={{fontSize:11}}>({up?'+':''}{pct}%)</span>
                            </div>
                            <div style={{fontSize:10,color:'var(--muted)'}}>vs {MONTHS[incMonth]} {incYear-1} ({fmtMoney(prevMonthTotal)})</div>
                          </div>
                        </div>
                      );
                    })()}
                    {filtered.length===0
                      ? <div style={{fontSize:11,color:'var(--muted)'}}>Sin ingresos este mes</div>
                      : filtered.sort((a,b)=>a.checkIn-b.checkIn).map((r,i)=>(
                        <div key={i} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'7px 0',borderBottom:i<filtered.length-1?'1px solid var(--border)':'none'}}>
                          <div>
                            <div style={{fontSize:12,fontWeight:700,color:'var(--text)'}}>{uname(r.unitId)} · {r.guest}</div>
                            <div style={{fontSize:10,color:'var(--muted)',marginTop:1}}>
                              {r.checkIn.toLocaleDateString('es-VE',{day:'numeric',month:'short'})} → {r.checkOut.toLocaleDateString('es-VE',{day:'numeric',month:'short'})}
                              {' · '}{Math.round((r.checkOut-r.checkIn)/(1000*60*60*24))} noches
                            </div>
                          </div>
                          <div style={{fontSize:13,fontWeight:800,color:'var(--done)',flexShrink:0,marginLeft:8}}>{r.income||'—'}</div>
                        </div>
                      ))
                    }
                    {/* Month total */}
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'9px 0 0',marginTop:6,borderTop:'1.5px solid var(--border)'}}>
                      <div style={{fontSize:10,fontWeight:800,color:'var(--gold)',textTransform:'uppercase',letterSpacing:.5}}>Total {MONTHS[incMonth]}</div>
                      <div style={{fontFamily:'var(--serif)',fontSize:16,fontWeight:700,color:'var(--gold)'}}>{fmtMoney(totalIncome)}</div>
                    </div>
                  </div>
                )}

                </div>
                <div className="ing-right">

                {/* Per-unit breakdown */}
                {byUnit.length>0&&(
                  <div>
                    <div className="dash-section-title">🏠 Por unidad — {incMonth!==null?MONTHS[incMonth]+' '+incYear:incYear}</div>
                    <div style={{display:'flex',flexDirection:'column',gap:7}}>
                      {byUnit.map((u,i)=>(
                        <div key={u.uid} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'10px 12px'}}>
                          <div style={{display:'flex',alignItems:'center',gap:10,marginBottom:5}}>
                            <div style={{fontSize:10,fontWeight:800,color:'var(--muted)',width:18,textAlign:'right',flexShrink:0}}>{i+1}</div>
                            <div style={{fontSize:12,fontWeight:700,color:'var(--text)',flex:1}}>{uname(u.uid)}</div>
                            <div style={{fontSize:14,fontWeight:800,color:'var(--done)',flexShrink:0}}>{fmtMoney(u.total)}</div>
                          </div>
                          <div style={{display:'flex',alignItems:'center',gap:8}}>
                            <div style={{width:18,flexShrink:0}}/>
                            <div style={{flex:1,height:5,background:'var(--border)',borderRadius:3,overflow:'hidden'}}>
                              <div style={{height:'100%',background:'var(--gold)',borderRadius:3,width:Math.round(u.total/maxUnit*100)+'%',transition:'width .4s'}}/>
                            </div>
                            <div style={{fontSize:9,color:'var(--muted)',flexShrink:0,width:60,textAlign:'right'}}>{u.count} res · {totalIncome>0?Math.round(u.total/totalIncome*100):0}%</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'10px 12px',marginTop:4,background:'rgba(201,150,58,.08)',border:'1.5px solid rgba(201,150,58,.2)',borderRadius:10}}>
                      <div style={{fontSize:11,fontWeight:800,color:'var(--gold)',textTransform:'uppercase',letterSpacing:.5}}>TOTAL {incMonth!==null?MONTHS[incMonth]:incYear}</div>
                      <div style={{fontFamily:'var(--serif)',fontSize:18,fontWeight:700,color:'var(--gold)'}}>{fmtMoney(totalIncome)}</div>
                    </div>
                  </div>
                )}

                </div>
                <div className="ing-left2">

                {/* ── GASTOS ── */}
                <div>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
                    <div className="dash-section-title" style={{marginBottom:0}}>💸 Gastos — {incMonth!==null?MONTHS[incMonth]+' '+incYear:incYear}</div>
                    {expenses!==null&&(
                      <div style={{display:'flex',gap:6}}>
                        <label style={{background:'var(--surface)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:8,padding:'6px 10px',fontSize:11,fontWeight:800,cursor:'pointer'}}>
                          ⬆ QuickBooks
                          <input type="file" accept=".csv" style={{display:'none'}} onChange={e=>{
                            const file=e.target.files[0]; if(!file) return;
                            const rd=new FileReader();
                            rd.onload=ev=>{
                              const parsed = parseQuickBooksCSV(ev.target.result);
                              if (parsed.length===0) { alert('No se encontraron transacciones. ¿Es el reporte "Lista de transacciones por proveedor" de QuickBooks?'); return; }
                              // Marcar duplicados contra gastos ya registrados (comparando en USD, tasa 1.78)
                              const existing = new Set((expenses||[]).map(x=>`${x.date}|${x.amount.toFixed(2)}`));
                              parsed.forEach(r=>{
                                if (existing.has(`${r.date}|${(r.amount/1.78).toFixed(2)}`)) { r.dup=true; r.include=false; }
                              });
                              // Por defecto: importar solo lo posterior al último gasto ya registrado,
                              // así no se tocan los meses que ya revisaste y corregiste a mano.
                              const fechas = (expenses||[]).map(x=>x.date).filter(Boolean).sort();
                              if (fechas.length) {
                                const ult = new Date(fechas[fechas.length-1]+'T12:00:00');
                                ult.setDate(ult.getDate()+1);
                                setQbFrom(ult.toISOString().slice(0,10));
                              } else setQbFrom('');
                              setQbRows(parsed);
                            };
                            rd.readAsText(file);
                            e.target.value='';
                          }}/>
                        </label>
                        <button onClick={()=>setShowExpForm(f=>!f)} style={{background:showExpForm?'var(--border)':'var(--gold)',color:showExpForm?'var(--muted)':'#1a1208',border:'none',borderRadius:8,padding:'6px 12px',fontSize:11,fontWeight:800,cursor:'pointer'}}>
                          {showExpForm?'Cancelar':'+ Gasto'}
                        </button>
                      </div>
                    )}
                  </div>

                  {expenses===null?(
                    <div style={{background:'rgba(201,150,58,.06)',border:'1px dashed rgba(201,150,58,.3)',borderRadius:10,padding:'12px 14px',fontSize:11,color:'var(--muted)',lineHeight:1.5}}>
                      ⚙️ El registro de gastos requiere actualizar el backend (tabla <code>expenses</code> + endpoints). Seguí las instrucciones que acompañan esta versión.
                    </div>
                  ):(()=>{
                    // Filtrar gastos por período seleccionado
                    const filtExp = expenses.filter(e=>{
                      if (!e.date) return false;
                      const [y,m] = e.date.split('-').map(Number);
                      if (y!==incYear) return false;
                      if (incMonth!==null && (m-1)!==incMonth) return false;
                      return true;
                    }).sort((a,b)=>b.date.localeCompare(a.date));
                    const totalExp = filtExp.reduce((s,e)=>s+e.amount,0);
                    const prestamoExp = filtExp.filter(e=>e.category==='préstamo').reduce((s,e)=>s+e.amount,0);
                    // Construcción, deuda entre empresas y costos de venta no son de operar la
                    // propiedad: salen del neto operativo y se muestran aparte.
                    const noOpPorTipo = {};
                    filtExp.filter(esNoOperativa).forEach(e=>{ noOpPorTipo[e.category]=(noOpPorTipo[e.category]||0)+e.amount; });
                    const noOpExp = Object.values(noOpPorTipo).reduce((s,v)=>s+v,0);
                    const gastosOp = totalExp - prestamoExp - noOpExp;

                    // Ingresos COBRADOS: las reservas se cobran el mes siguiente al checkout,
                    // así que el mes actual (y futuros) del año en curso todavía no se cobraron.
                    const esAnioEnCurso = incYear===now.getFullYear();
                    const mesActual = now.getMonth(); // 0-11
                    const cobradoIncome = (incMonth!==null)
                      // Viendo un mes puntual: cobrado = solo si ese mes ya pasó (es anterior al actual, o año pasado)
                      ? ((esAnioEnCurso && incMonth>=mesActual) ? 0 : totalIncome)
                      // Viendo el año: sumar reservas cuyo checkout cae en meses ya cobrados
                      : (esAnioEnCurso
                          ? resPago.filter(r=>r.checkOut.getFullYear()===incYear && r.checkOut.getMonth()<mesActual)
                              .reduce((s,r)=>s+parseIncome(r.income),0)
                          : totalIncome);
                    const hayPendiente = cobradoIncome !== totalIncome;
                    const neto = cobradoIncome - gastosOp;       // neto OPERATIVO (sin préstamo ni partidas no operativas)
                    const flujo = cobradoIncome - totalExp;      // flujo de caja (con préstamo)

                    const saveExp = async () => {
                      if (!expF.concept.trim() || !expF.amount) return;
                      setExpBusy(true);
                      const r = await addExpense({
                        unitId: Number(expF.unitId),
                        concept: expF.concept.trim(),
                        amount: aNumero(expF.amount),
                        category: expF.category,
                        date: expF.date,
                      });
                      if (r.ok) {
                        await fetchExpenses();
                        setExpF(p=>({...p,concept:'',amount:''}));
                        setShowExpForm(false);
                      } else {
                        alert('No se pudo guardar el gasto. ¿El backend está actualizado?');
                      }
                      setExpBusy(false);
                    };

                    const delExp = async (id) => {
                      if (!confirm('¿Borrar este gasto?')) return;
                      const r = await deleteExpense(id);
                      if (r.ok) fetchExpenses();
                    };

                    const periodLabel = incMonth!==null ? `${MONTHS_FULL[incMonth]} ${incYear}` : `todo el año ${incYear}`;
                    const delPeriod = async () => {
                      if (filtExp.length===0) return;
                      if (!confirm(`Vas a BORRAR los ${filtExp.length} gastos de ${periodLabel}.\n\nUsalo antes de reimportar ese período desde QuickBooks para evitar duplicados.\n\n¿Continuar?`)) return;
                      setExpDelBusy('Borrando período...');
                      const from = incMonth!==null ? `${incYear}-${String(incMonth+1).padStart(2,'0')}-01` : `${incYear}-01-01`;
                      const to   = incMonth!==null ? `${incYear}-${String(incMonth+1).padStart(2,'0')}-31` : `${incYear}-12-31`;
                      const r = await deleteExpensesRange(from, to);
                      if (!r.ok) {
                        // Backend sin el endpoint nuevo → borrar de a uno (lento)
                        let done = 0;
                        for (const e of filtExp) {
                          setExpDelBusy(`Borrando ${++done} de ${filtExp.length}...`);
                          await deleteExpense(e.id);
                        }
                      }
                      await fetchExpenses();
                      setExpDelBusy('');
                    };

                    return (
                      <>
                        {showExpForm&&(
                          <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'12px 14px',marginBottom:10,display:'flex',flexDirection:'column',gap:8}}>
                            <div style={{display:'flex',gap:8}}>
                              <select className="minp msel" style={{flex:1}} value={expF.unitId} onChange={e=>setExpF(p=>({...p,unitId:e.target.value}))}>
                                {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
                              </select>
                              <select className="minp msel" style={{flex:1}} value={expF.category} onChange={e=>setExpF(p=>({...p,category:e.target.value}))}>
                                {EXP_CATS.map(c=><option key={c} value={c}>{EXP_CAT_LABEL[c]||c}</option>)}
                              </select>
                            </div>
                            <input className="minp" value={expF.concept} onChange={e=>setExpF(p=>({...p,concept:e.target.value}))} placeholder="Concepto (ej: repuesto A/C, plomero...)"/>
                            <div style={{display:'flex',gap:8}}>
                              <input className="minp" style={{flex:1}} type="text" inputMode="decimal" value={expF.amount} onChange={e=>setExpF(p=>({...p,amount:soloDecimal(e.target.value)}))} placeholder="Monto $"/>
                              <input className="minp" style={{flex:1}} type="date" value={expF.date} onChange={e=>setExpF(p=>({...p,date:e.target.value}))}/>
                            </div>
                            <button onClick={saveExp} disabled={expBusy||!expF.concept.trim()||!expF.amount} style={{background:expF.concept.trim()&&expF.amount?'var(--gold)':'var(--border)',color:'#1a1208',border:'none',borderRadius:9,padding:'10px',fontSize:13,fontWeight:800,cursor:'pointer'}}>
                              {expBusy?'Guardando...':'Guardar gasto'}
                            </button>
                          </div>
                        )}

                        {/* Resumen ingresos - gastos = neto */}
                        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:8,marginBottom:hayPendiente?4:10}}>
                          <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'10px 8px',textAlign:'center'}}>
                            <div style={{fontSize:15,fontWeight:800,fontFamily:'var(--serif)',color:'var(--done)'}}>{fmtMoney2(cobradoIncome)}</div>
                            <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.4,marginTop:3,fontWeight:700}}>{hayPendiente?'Cobrado':'Ingresos'}</div>
                            {hayPendiente&&<div style={{fontSize:8,color:'var(--muted)',marginTop:2}}>de {fmtMoney(totalIncome)} total</div>}
                          </div>
                          <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'10px 8px',textAlign:'center'}}>
                            <div style={{fontSize:15,fontWeight:800,fontFamily:'var(--serif)',color:'var(--urgent)'}}>−{fmtMoney2(gastosOp)}</div>
                            <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.4,marginTop:3,fontWeight:700}}>Gastos operativos</div>
                          </div>
                          <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'10px 8px',textAlign:'center'}}>
                            <div style={{fontSize:15,fontWeight:800,fontFamily:'var(--serif)',color:neto>=0?'var(--gold)':'var(--urgent)'}}>{fmtMoney2(neto)}</div>
                            <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.4,marginTop:3,fontWeight:700}}>Neto operativo{hayPendiente?' (cobrado)':''}</div>
                          </div>
                        </div>
                        {(prestamoExp!==0||noOpExp!==0)&&(
                          <div style={{display:'flex',alignItems:'center',justifyContent:'center',gap:10,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'8px 12px',marginBottom:noOpExp!==0?2:(hayPendiente?4:10),flexWrap:'wrap'}}>
                            {prestamoExp!==0&&<span style={{fontSize:10,color:'var(--muted)'}}>🏦 Préstamo: <strong style={{color:'var(--urgent)'}}>−{fmtMoney2(prestamoExp)}</strong></span>}
                            {noOpExp!==0&&<span style={{fontSize:10,color:'var(--muted)'}}>🏗️ No operativo: <strong style={{color:'var(--urgent)'}}>−{fmtMoney2(noOpExp)}</strong></span>}
                            <span style={{fontSize:10,color:'var(--muted)'}}>→</span>
                            <span style={{fontSize:10,color:'var(--muted)'}}>Flujo de caja: <strong style={{color:flujo>=0?'var(--done)':'var(--urgent)',fontSize:12}}>{fmtMoney2(flujo)}</strong></span>
                          </div>
                        )}
                        {noOpExp!==0&&(
                          <div style={{fontSize:9,color:'var(--muted)',textAlign:'center',marginBottom:hayPendiente?4:10,lineHeight:1.5}}>
                            {Object.entries(noOpPorTipo).map(([k,v])=>`${NO_OPERATIVAS[k]} ${fmtMoney2(v)}`).join(' · ')}
                          </div>
                        )}
                        {hayPendiente&&(
                          <div style={{fontSize:9,color:'var(--muted)',textAlign:'center',marginBottom:10,fontStyle:'italic'}}>
                            Los ingresos se cobran el mes siguiente al checkout · {incMonth!==null?'este mes aún no cobrado':`meses desde ${MONTHS[mesActual]} aún no cobrados`}
                          </div>
                        )}

                        {/* Botón borrar período (para reimportar sin duplicar) */}
                        {filtExp.length>0&&(
                          <div style={{display:'flex',justifyContent:'flex-end',marginBottom:8}}>
                            <button onClick={delPeriod} disabled={!!expDelBusy}
                              style={{background:expDelBusy?'var(--border)':'rgba(184,50,50,.1)',color:'var(--urgent)',border:'1px solid rgba(184,50,50,.3)',borderRadius:8,padding:'5px 11px',fontSize:10,fontWeight:700,cursor:expDelBusy?'default':'pointer'}}>
                              {expDelBusy || `🗑 Borrar gastos de ${incMonth!==null?MONTHS[incMonth]:incYear} (${filtExp.length})`}
                            </button>
                          </div>
                        )}

                        {filtExp.length===0?(
                          <div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'8px 0'}}>Sin gastos registrados en este período</div>
                        ):(()=>{
                          const MONTHS_FULL2 = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
                          // Agrupar por mes (YYYY-MM) → por unidad
                          const byMonth = {};
                          filtExp.forEach(e=>{
                            const mk = (e.date||'').slice(0,7); // YYYY-MM
                            if (!byMonth[mk]) byMonth[mk] = {};
                            if (!byMonth[mk][e.unitId]) byMonth[mk][e.unitId] = [];
                            byMonth[mk][e.unitId].push(e);
                          });
                          const monthKeys = Object.keys(byMonth).sort((a,b)=>b.localeCompare(a));
                          // Si hay un solo mes (ej: filtrado por mes), abrirlo por defecto
                          const singleMonth = monthKeys.length===1;

                          return (
                            <div style={{display:'flex',flexDirection:'column',gap:6}}>
                              {monthKeys.map(mk=>{
                                const units = byMonth[mk];
                                const monthTotal = Object.values(units).flat().reduce((s,e)=>s+e.amount,0);
                                const [y,m] = mk.split('-');
                                const mLabel = `${MONTHS_FULL2[parseInt(m)-1]} ${y}`;
                                const mOpen = singleMonth || expOpenMonth[mk];
                                const unitKeys = Object.keys(units).sort((a,b)=>
                                  units[b].reduce((s,e)=>s+e.amount,0)-units[a].reduce((s,e)=>s+e.amount,0));

                                return (
                                  <div key={mk} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,overflow:'hidden'}}>
                                    {/* Cabecera del mes */}
                                    <button onClick={()=>setExpOpenMonth(p=>({...p,[mk]:!p[mk]}))}
                                      style={{width:'100%',display:'flex',alignItems:'center',gap:8,padding:'11px 14px',background:'var(--dark2)',border:'none',cursor:'pointer',textAlign:'left'}}>
                                      <span style={{fontSize:11,color:'var(--muted)',transition:'transform .15s',transform:mOpen?'rotate(90deg)':'none'}}>▶</span>
                                      <span style={{flex:1,fontSize:13,fontWeight:800,color:'#fff'}}>{mLabel}</span>
                                      <span style={{fontSize:10,color:'var(--muted)'}}>{Object.values(units).flat().length} gastos</span>
                                      <span style={{fontSize:14,fontWeight:800,color:monthTotal<0?'var(--done)':'var(--gold)',fontFamily:'var(--serif)'}}>{monthTotal<0?'+'+fmtMoney2(-monthTotal):fmtMoney2(monthTotal)}</span>
                                    </button>

                                    {/* Unidades del mes */}
                                    {mOpen&&unitKeys.map(uk=>{
                                      const list = units[uk];
                                      const uTotal = list.reduce((s,e)=>s+e.amount,0);
                                      const ukey = `${mk}_${uk}`;
                                      const uOpen = expOpenUnit[ukey];
                                      return (
                                        <div key={uk} style={{borderTop:'1px solid var(--border)'}}>
                                          <button onClick={()=>setExpOpenUnit(p=>({...p,[ukey]:!p[ukey]}))}
                                            style={{width:'100%',display:'flex',alignItems:'center',gap:8,padding:'8px 14px 8px 24px',background:'none',border:'none',cursor:'pointer',textAlign:'left'}}>
                                            <span style={{fontSize:9,color:'var(--muted)',transition:'transform .15s',transform:uOpen?'rotate(90deg)':'none'}}>▶</span>
                                            <span style={{flex:1,fontSize:12,fontWeight:700,color:'var(--gold)'}}>{uname(parseInt(uk))}</span>
                                            <span style={{fontSize:9,color:'var(--muted)'}}>{list.length}</span>
                                            <span style={{fontSize:12,fontWeight:800,color:uTotal<0?'var(--done)':'var(--text)'}}>{uTotal<0?'+'+fmtMoney2(-uTotal):'−'+fmtMoney2(uTotal)}</span>
                                          </button>
                                          {/* Gastos de la unidad, agrupados por nombre (proveedor) */}
                                          {uOpen&&(()=>{
                                            const nameOf = e => (e.concept||'').split(' · ')[0].replace(/\s*\(dividido.*$/,'').trim()||'(sin nombre)';
                                            const descOf = e => { const parts=(e.concept||'').split(' · '); return parts.slice(1).join(' · '); };
                                            const groups = {};
                                            list.forEach(e=>{ const n=nameOf(e); if(!groups[n])groups[n]=[]; groups[n].push(e); });
                                            const gkeys = Object.keys(groups).sort((a,b)=>
                                              Math.abs(groups[b].reduce((s,e)=>s+e.amount,0))-Math.abs(groups[a].reduce((s,e)=>s+e.amount,0)));
                                            const itemRow = (e, indent, showName) => (
                                              <div key={e.id} style={{display:'flex',alignItems:'center',gap:10,padding:`6px 14px 6px ${indent}px`,borderTop:'1px solid var(--border)',background:'var(--bg)'}}>
                                                <div style={{flex:1,minWidth:0,cursor:'pointer'}} onClick={()=>setEditExp({...e})} title="Tocar para editar">
                                                  <div style={{fontSize:11,fontWeight:600,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{showName?nameOf(e):(descOf(e)||e.date)}</div>
                                                  <div style={{fontSize:9,color:'var(--muted)',marginTop:1,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{showName&&descOf(e)?descOf(e)+' · ':''}{e.date} · {EXP_CAT_LABEL[e.category]||e.category} · ✎</div>
                                                </div>
                                                <div style={{fontSize:12,fontWeight:800,color:e.amount<0?'var(--done)':'var(--urgent)',flexShrink:0,cursor:'pointer'}} onClick={()=>setEditExp({...e})}>{e.amount<0?'+'+fmtMoney2(-e.amount):'−'+fmtMoney2(e.amount)}</div>
                                                <button onClick={()=>delExp(e.id)} style={{background:'none',border:'none',color:'var(--muted)',cursor:'pointer',fontSize:14,padding:'2px 4px',flexShrink:0}}>×</button>
                                              </div>
                                            );
                                            return gkeys.map(gn=>{
                                              const items = groups[gn].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
                                              if (items.length===1) return itemRow(items[0], 40, true);
                                              const gTotal = items.reduce((s,e)=>s+e.amount,0);
                                              const gkey = `${ukey}_${gn}`;
                                              const gOpen = expOpenName[gkey];
                                              return (
                                                <div key={gn}>
                                                  <button onClick={()=>setExpOpenName(p=>({...p,[gkey]:!p[gkey]}))}
                                                    style={{width:'100%',display:'flex',alignItems:'center',gap:8,padding:'7px 14px 7px 36px',background:'var(--bg)',border:'none',borderTop:'1px solid var(--border)',cursor:'pointer',textAlign:'left'}}>
                                                    <span style={{fontSize:8,color:'var(--muted)',transition:'transform .15s',transform:gOpen?'rotate(90deg)':'none'}}>▶</span>
                                                    <span style={{flex:1,fontSize:11,fontWeight:700,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{gn}</span>
                                                    <span style={{fontSize:9,color:'var(--muted)',flexShrink:0}}>×{items.length}</span>
                                                    <span style={{fontSize:12,fontWeight:800,color:gTotal<0?'var(--done)':'var(--urgent)',flexShrink:0}}>{gTotal<0?'+'+fmtMoney2(-gTotal):'−'+fmtMoney2(gTotal)}</span>
                                                  </button>
                                                  {gOpen&&items.map(e=>itemRow(e,52,false))}
                                                </div>
                                              );
                                            });
                                          })()}
                                        </div>
                                      );
                                    })}
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}

                        {/* ── Modal editar gasto ── */}
                        {editExp&&(
                          <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&setEditExp(null)}>
                            <div style={{background:'var(--surface)',borderRadius:14,padding:'18px 16px',maxWidth:360,width:'92%'}}>
                              <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)',marginBottom:12}}>Editar gasto</div>
                              <div style={{display:'flex',flexDirection:'column',gap:8}}>
                                <div style={{display:'flex',gap:8}}>
                                  <select className="minp msel" style={{flex:1}} value={editExp.unitId} onChange={e=>setEditExp(p=>({...p,unitId:Number(e.target.value)}))}>
                                    {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
                                  </select>
                                  <select className="minp msel" style={{flex:1}} value={editExp.category} onChange={e=>setEditExp(p=>({...p,category:e.target.value}))}>
                                    {EXP_CATS.map(c=><option key={c} value={c}>{EXP_CAT_LABEL[c]||c}</option>)}
                                  </select>
                                </div>
                                <input className="minp" value={editExp.concept} onChange={e=>setEditExp(p=>({...p,concept:e.target.value}))} placeholder="Concepto"/>
                                <div style={{display:'flex',gap:8}}>
                                  <input className="minp" style={{flex:1}} type="text" inputMode="decimal" value={editExp.amount} onChange={e=>setEditExp(p=>({...p,amount:soloDecimal(e.target.value)}))} placeholder="Monto $"/>
                                  <input className="minp" style={{flex:1}} type="date" value={editExp.date} onChange={e=>setEditExp(p=>({...p,date:e.target.value}))}/>
                                </div>
                                <div style={{display:'flex',gap:8,marginTop:4}}>
                                  <button onClick={()=>setEditExp(null)} style={{flex:1,background:'var(--bg)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:9,padding:'11px',fontWeight:700,fontSize:13,cursor:'pointer'}}>Cancelar</button>
                                  <button disabled={expBusy||!String(editExp.concept).trim()||editExp.amount===''} onClick={async()=>{
                                    setExpBusy(true);
                                    const r = await updateExpense(editExp.id, {
                                      unitId: Number(editExp.unitId),
                                      concept: String(editExp.concept).trim(),
                                      amount: aNumero(editExp.amount),
                                      category: editExp.category,
                                      date: editExp.date,
                                    });
                                    setExpBusy(false);
                                    if (r.ok) { setEditExp(null); fetchExpenses(); }
                                    else alert('No se pudo guardar. ¿Actualizaste el backend con el endpoint de edición?');
                                  }} style={{flex:2,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:9,padding:'11px',fontWeight:800,fontSize:13,cursor:'pointer'}}>
                                    {expBusy?'Guardando...':'Guardar cambios'}
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* ── Vista previa de importación QuickBooks ── */}
                        {qbRows&&(()=>{
                          const rate = aNumero(qbRate) || 1.78;
                          const conv = (a) => a / rate; // AWG → USD
                          const visibles = qbFrom ? qbRows.filter(r=>r.date>=qbFrom) : qbRows;
                          const ocultas = qbRows.length - visibles.length;
                          const inc = visibles.filter(r=>r.include);
                          const totalInc = conv(inc.reduce((s,r)=>s+r.amount,0));
                          const toggleAll = (v) => setQbRows(rows=>rows.map(r=>(r.dup||(qbFrom&&r.date<qbFrom))?r:{...r,include:v}));
                          const updRow = (row,patch) => setQbRows(rows=>rows.map(r=>r===row?{...r,...patch}:r));

                          const doImport = async () => {
                            setQbBusy(true);
                            // Expandir multi-unidad y convertir AWG → USD
                            const finalList = [];
                            inc.forEach(r=>{
                              const us = r.units.length>1 ? r.units : [r.unit];
                              const amtUsd = conv(r.units.length>1 ? r.amount/r.units.length : r.amount);
                              us.forEach(u=>finalList.push({
                                unitId: u,
                                concept: r.concept.slice(0,200) + (r.units.length>1?` (dividido /${r.units.length})`:''),
                                amount: Math.round(amtUsd*100)/100,
                                category: r.category,
                                date: r.date,
                              }));
                            });

                            // Reemplazar período: borrar los gastos existentes dentro del rango
                            // de fechas del archivo, para que reimportar nunca duplique.
                            if (qbReplace && finalList.length>0) {
                              const dates = finalList.map(x=>x.date).sort();
                              const dMin = dates[0], dMax = dates[dates.length-1];
                              setQbProgress('Limpiando período...');
                              const rr = await deleteExpensesRange(dMin, dMax);
                              if (!rr.ok) {
                                // Backend sin el endpoint nuevo → borrar de a uno (lento)
                                const toDelete = (expenses||[]).filter(x=>x.date>=dMin && x.date<=dMax);
                                let del = 0;
                                for (const x of toDelete) {
                                  setQbProgress(`Limpiando período: ${++del} de ${toDelete.length}...`);
                                  await deleteExpense(x.id);
                                }
                              }
                            }
                            // Intentar carga masiva; si el backend no la tiene, ir de a uno
                            let done = 0, failed = 0;
                            try {
                              setQbProgress(`Importando ${finalList.length} gastos...`);
                              const r = await fetch(`${API}/expenses/bulk`, {
                                method:'POST',
                                headers:{ 'Content-Type':'application/json', Authorization:`Bearer ${localStorage.getItem('ps_token')}` },
                                body: JSON.stringify({ expenses: finalList })
                              });
                              if (r.ok) { done = finalList.length; }
                              else throw new Error('no bulk');
                            } catch {
                              for (let i=0;i<finalList.length;i++) {
                                setQbProgress(`Importando ${i+1} de ${finalList.length}...`);
                                const r = await addExpense(finalList[i]);
                                if (r.ok) done++; else failed++;
                              }
                            }
                            await fetchExpenses();
                            setQbBusy(false);
                            setQbProgress('');
                            setQbRows(null);
                            alert(`Importación completa: ${done} gastos registrados${failed?`, ${failed} fallaron`:''}.`);
                          };

                          return (
                            <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&!qbBusy&&setQbRows(null)}>
                              <div style={{background:'var(--surface)',borderRadius:14,padding:'16px',maxWidth:420,width:'94%',maxHeight:'85vh',display:'flex',flexDirection:'column'}}>
                                <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)',marginBottom:4}}>Importar de QuickBooks</div>
                                <div style={{fontSize:11,color:'var(--muted)',marginBottom:8,lineHeight:1.4}}>
                                  {visibles.length} transacciones · <strong style={{color:'var(--gold)'}}>{inc.length} seleccionadas</strong> ({fmtMoney2(totalInc)} USD).
                                  {ocultas>0&&<> · <span style={{color:'var(--done)'}}>{ocultas} anteriores protegidas</span></>}
                                </div>
                                <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:8,background:'rgba(45,110,78,.07)',border:'1px solid rgba(45,110,78,.25)',borderRadius:9,padding:'8px 10px',flexWrap:'wrap'}}>
                                  <div style={{flex:1,minWidth:150}}>
                                    <div style={{fontSize:11,fontWeight:700,color:'var(--text)'}}>Importar solo desde</div>
                                    <div style={{fontSize:9,color:'var(--muted)',marginTop:1}}>Lo anterior a esta fecha no se toca: conservás tus correcciones.</div>
                                  </div>
                                  <input type="date" value={qbFrom} disabled={qbBusy} onChange={e=>setQbFrom(e.target.value)}
                                    style={{fontSize:11,fontWeight:700,padding:'5px 7px',borderRadius:7,border:'1px solid var(--border)',background:'var(--surface)',color:'var(--done)'}}/>
                                  {qbFrom&&<button onClick={()=>setQbFrom('')} disabled={qbBusy} style={{background:'none',border:'none',color:'var(--muted)',fontSize:10,fontWeight:700,cursor:'pointer',textDecoration:'underline'}}>todo</button>}
                                </div>
                                <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:8,background:'rgba(201,150,58,.07)',border:'1px solid rgba(201,150,58,.2)',borderRadius:9,padding:'7px 10px'}}>
                                  <span style={{fontSize:11,color:'var(--muted)',flex:1}}>Conversión: <strong style={{color:'var(--text)'}}>ƒ (AWG) → $ (USD)</strong></span>
                                  <span style={{fontSize:10,color:'var(--muted)'}}>Tasa</span>
                                  <input type="text" inputMode="decimal" value={qbRate} disabled={qbBusy} onChange={e=>setQbRate(soloDecimal(e.target.value))}
                                    style={{width:58,fontSize:12,fontWeight:700,padding:'4px 6px',borderRadius:7,border:'1px solid var(--border)',background:'var(--surface)',color:'var(--gold)',textAlign:'center'}}/>
                                </div>
                                <label style={{display:'flex',alignItems:'flex-start',gap:8,marginBottom:8,cursor:'pointer',userSelect:'none',background:'var(--bg)',border:'1px solid var(--border)',borderRadius:9,padding:'8px 10px'}}>
                                  <input type="checkbox" checked={qbReplace} disabled={qbBusy} onChange={e=>setQbReplace(e.target.checked)} style={{accentColor:'#c9963a',marginTop:2,flexShrink:0}}/>
                                  <span style={{fontSize:10,color:'var(--muted)',lineHeight:1.4}}>
                                    <strong style={{color:'var(--text)'}}>Reemplazar gastos del período</strong> — borra los gastos ya registrados en el rango de fechas del archivo antes de importar. Garantiza que no haya duplicados. <span style={{color:'var(--urgent)'}}>Ojo: también borra los cargados a mano en ese rango.</span>
                                  </span>
                                </label>
                                <div style={{display:'flex',gap:6,marginBottom:8}}>
                                  <button onClick={()=>toggleAll(true)} style={{flex:1,fontSize:10,fontWeight:700,padding:'5px',borderRadius:7,border:'1px solid var(--border)',background:'var(--bg)',color:'var(--muted)',cursor:'pointer'}}>Marcar todos</button>
                                  <button onClick={()=>toggleAll(false)} style={{flex:1,fontSize:10,fontWeight:700,padding:'5px',borderRadius:7,border:'1px solid var(--border)',background:'var(--bg)',color:'var(--muted)',cursor:'pointer'}}>Desmarcar todos</button>
                                </div>
                                <div style={{flex:1,overflowY:'auto',display:'flex',flexDirection:'column',gap:4}} className="hide-scroll">
                                  {visibles.map((r,i)=>(
                                    <div key={i} style={{display:'flex',gap:8,alignItems:'flex-start',padding:'7px 8px',borderRadius:9,background:r.include?'var(--bg)':'transparent',opacity:r.dup?0.45:r.include?1:0.55,border:'1px solid var(--border)'}}>
                                      <input type="checkbox" checked={r.include} disabled={qbBusy} onChange={e=>updRow(r,{include:e.target.checked})} style={{marginTop:2,accentColor:'#c9963a',flexShrink:0}}/>
                                      <div style={{flex:1,minWidth:0}}>
                                        <div style={{fontSize:11,fontWeight:600,color:'var(--text)',lineHeight:1.3,overflow:'hidden',display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical'}}>{r.concept}</div>
                                        <div style={{fontSize:9,color:'var(--muted)',marginTop:2}}>
                                          {r.date} · {r.vendor.slice(0,26)}{r.dup?' · YA REGISTRADO':''}
                                        </div>
                                        {r.mirror?(
                                          <div style={{fontSize:9,fontWeight:700,color:'var(--muted)',background:'rgba(0,0,0,.05)',border:'1px solid var(--border)',borderRadius:6,padding:'2px 7px',marginTop:3,display:'inline-block'}}>
                                            ⊘ Línea espejo (debe/haber) — excluida automáticamente
                                          </div>
                                        ):r.multiLine?(
                                          <div style={{fontSize:9,fontWeight:700,color:'var(--urgent)',background:'rgba(184,50,50,.08)',border:'1px solid rgba(184,50,50,.2)',borderRadius:6,padding:'2px 7px',marginTop:3,display:'inline-block'}}>
                                            ⚠ Documento con varias líneas — verificá el monto contra el pago real
                                          </div>
                                        ):null}
                                        <div style={{display:'flex',gap:5,marginTop:4,alignItems:'center'}}>
                                          {r.units.length>1?(
                                            <span style={{fontSize:9,fontWeight:700,color:'var(--gold)',background:'rgba(201,150,58,.1)',padding:'2px 7px',borderRadius:6}}>
                                              {r.units.length>3?`÷ ${r.units.length} unidades`:r.units.map(u=>uname(u)).join(' + ')+' (dividido)'}
                                            </span>
                                          ):(
                                            <select value={r.unit} disabled={qbBusy} onChange={e=>updRow(r,{unit:Number(e.target.value)})}
                                              style={{fontSize:9,padding:'2px 4px',borderRadius:6,border:'1px solid var(--border)',background:'var(--surface)',color:r.units.length?'var(--gold)':'var(--muted)',maxWidth:110}}>
                                              {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
                                            </select>
                                          )}
                                          <select value={r.category} disabled={qbBusy} onChange={e=>updRow(r,{category:e.target.value})}
                                            style={{fontSize:9,padding:'2px 4px',borderRadius:6,border:'1px solid var(--border)',background:'var(--surface)',color:'var(--muted)',maxWidth:100}}>
                                            {EXP_CATS.map(c=><option key={c} value={c}>{EXP_CAT_LABEL[c]||c}</option>)}
                                          </select>
                                        </div>
                                      </div>
                                      <div style={{flexShrink:0,textAlign:'right'}}>
                                        <div style={{fontSize:12,fontWeight:800,color:r.amount<0?'var(--done)':'var(--urgent)'}}>{r.amount<0?'+'+fmtMoney2(conv(-r.amount)):'−'+fmtMoney2(conv(r.amount))}</div>
                                        <div style={{fontSize:8,color:'var(--muted)',marginTop:1}}>ƒ{Math.abs(r.amount).toLocaleString('en-US',{minimumFractionDigits:2})}</div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                                <div style={{display:'flex',gap:8,marginTop:12}}>
                                  <button onClick={()=>!qbBusy&&setQbRows(null)} disabled={qbBusy} style={{flex:1,background:'var(--bg)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:9,padding:'11px',fontWeight:700,fontSize:13,cursor:'pointer'}}>Cancelar</button>
                                  <button onClick={doImport} disabled={qbBusy||inc.length===0} style={{flex:2,background:inc.length?'var(--gold)':'var(--border)',color:'#1a1208',border:'none',borderRadius:9,padding:'11px',fontWeight:800,fontSize:13,cursor:'pointer'}}>
                                    {qbBusy?(qbProgress||'Importando...'):`Importar ${inc.length} gastos`}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })()}
                      </>
                    );
                  })()}
                </div>

                {/* ── HISTORIAL DE TARIFAS ── */}
                <div>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
                    <div className="dash-section-title" style={{marginBottom:0}}>💲 Tarifa promedio/noche — {incYear}</div>
                    <select value={priceUnit} onChange={e=>setPriceUnit(e.target.value)}
                      style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:7,padding:'4px 8px',fontSize:11,color:'var(--muted)',outline:'none'}}>
                      <option value="all">Todas</option>
                      {rentableUnits.map(uid=><option key={uid} value={uid}>{unameV(uid)}</option>)}
                    </select>
                  </div>
                  {(()=>{
                    const nightlyByMonth = MONTHS.map((lbl,i)=>{
                      const mRes = resPago.filter(r=>
                        r.checkOut.getFullYear()===incYear && r.checkOut.getMonth()===i &&
                        (priceUnit==='all'||r.unitId===parseInt(priceUnit))
                      );
                      const nights = mRes.reduce((s,r)=>s+Math.max(1,Math.round((r.checkOut-r.checkIn)/(1000*60*60*24))),0);
                      const inc = mRes.reduce((s,r)=>s+parseIncome(r.income),0);
                      return { lbl, avg: nights>0 ? inc/nights : null, nights };
                    });
                    const withData = nightlyByMonth.filter(m=>m.avg!==null);
                    if (withData.length===0) return <div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'8px 0'}}>Sin datos de tarifas para este período</div>;
                    const maxAvg = Math.max(...withData.map(m=>m.avg));
                    const yearAvg = withData.reduce((s,m)=>s+m.avg*m.nights,0)/withData.reduce((s,m)=>s+m.nights,0);
                    return (
                      <>
                        <div style={{display:'flex',gap:3,alignItems:'flex-end',height:100,padding:'0 2px'}}>
                          {nightlyByMonth.map((m,i)=>{
                            const isCurrent = i===now.getMonth()&&incYear===now.getFullYear();
                            const barH = m.avg!==null?Math.round(m.avg/maxAvg*100):0;
                            return (
                              <div key={i} style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:2}}>
                                <div style={{fontSize:6,color:m.avg!==null?'var(--gold)':'transparent',fontWeight:700,lineHeight:1,whiteSpace:'nowrap'}}>
                                  {m.avg!==null?'$'+Math.round(m.avg):''}
                                </div>
                                <div style={{width:'100%',height:70,display:'flex',alignItems:'flex-end'}}>
                                  <div style={{
                                    width:'100%',height:barH+'%',minHeight:m.avg!==null?3:0,
                                    background:isCurrent?'var(--gold)':m.avg!==null?'rgba(45,110,78,.6)':'var(--border)',
                                    borderRadius:'3px 3px 0 0',
                                  }}/>
                                </div>
                                <div style={{fontSize:7,color:isCurrent?'var(--gold)':'var(--muted)',fontWeight:isCurrent?800:400}}>{m.lbl}</div>
                              </div>
                            );
                          })}
                        </div>
                        <div style={{fontSize:10,color:'var(--muted)',textAlign:'center',marginTop:6}}>
                          Promedio del año: <strong style={{color:'var(--gold)'}}>{'$'+Math.round(yearAvg)}/noche</strong>
                          {priceUnit!=='all'&&' · '+uname(parseInt(priceUnit))}
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* ── COMPARAR CON QUICKBOOKS ── */}
                <div>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
                    <div className="dash-section-title" style={{marginBottom:0}}>🔍 Verificar vs QuickBooks</div>
                    <label style={{background:'var(--surface)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:8,padding:'5px 10px',fontSize:10,fontWeight:800,cursor:'pointer'}}>
                      ⬆ Transacciones por fecha
                      <input type="file" accept=".csv" style={{display:'none'}} onChange={e=>{
                        const file=e.target.files[0]; if(!file) return;
                        const rd=new FileReader();
                        rd.onload=ev=>{
                          const r = parseQBIncomeCSV(ev.target.result);
                          if (r.nFact===0 && r.nPago===0) { alert('No se encontraron facturas ni pagos. ¿Es el reporte "Lista de transacciones por fecha" de QuickBooks?'); return; }
                          setQbCompare(r);
                        };
                        rd.readAsText(file);
                        e.target.value='';
                      }}/>
                    </label>
                  </div>
                  {!qbCompare?(
                    <div style={{fontSize:10,color:'var(--muted)',lineHeight:1.5,background:'var(--surface)',border:'1px dashed var(--border)',borderRadius:10,padding:'10px 12px'}}>
                      Subí el reporte <strong>"Lista de transacciones por fecha"</strong> de QuickBooks para comparar mes a mes lo que estima Hostaway contra lo realmente facturado y cobrado. No se guarda nada — es solo una verificación.
                    </div>
                  ):(()=>{
                    const rate = aNumero(qbRate) || 1.78;
                    const rows = MONTHS.map((lbl,i)=>{
                      const ym = `${incYear}-${String(i+1).padStart(2,'0')}`;
                      const hostaway = monthlyIncome[i]?.total || 0;
                      const fact = (qbCompare.facturado[ym]||0)/rate;
                      const cobr = (qbCompare.cobrado[ym]||0)/rate;
                      return { lbl, hostaway, fact, cobr };
                    }).filter(r=>r.hostaway>0||r.fact>0||r.cobr>0);
                    if (rows.length===0) return <div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'8px 0'}}>Sin datos de {incYear} en el reporte subido</div>;
                    const tot = rows.reduce((a,r)=>({hostaway:a.hostaway+r.hostaway,fact:a.fact+r.fact,cobr:a.cobr+r.cobr}),{hostaway:0,fact:0,cobr:0});
                    const cell = {padding:'6px 4px',fontSize:10,textAlign:'right',whiteSpace:'nowrap'};
                    const diffCol = (d,base) => Math.abs(d)<1?'var(--muted)':(Math.abs(d)/(base||1)<0.03?'var(--muted)':(d<0?'var(--urgent)':'var(--done)'));
                    return (
                      <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'10px 12px',overflowX:'auto'}} className="hide-scroll">
                        <table style={{width:'100%',borderCollapse:'collapse'}}>
                          <thead>
                            <tr style={{borderBottom:'1.5px solid var(--border)'}}>
                              <th style={{...cell,textAlign:'left',color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:.5,fontSize:8}}>Mes</th>
                              <th style={{...cell,color:'var(--muted)',fontWeight:800,fontSize:8,textTransform:'uppercase'}}>Hostaway</th>
                              <th style={{...cell,color:'var(--muted)',fontWeight:800,fontSize:8,textTransform:'uppercase'}}>Facturado</th>
                              <th style={{...cell,color:'var(--muted)',fontWeight:800,fontSize:8,textTransform:'uppercase'}}>Cobrado</th>
                              <th style={{...cell,color:'var(--muted)',fontWeight:800,fontSize:8,textTransform:'uppercase'}}>Δ Fact−Host</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((r,i)=>{
                              const d = r.fact - r.hostaway;
                              return (
                                <tr key={i} style={{borderBottom:i<rows.length-1?'1px solid var(--border)':'none'}}>
                                  <td style={{...cell,textAlign:'left',fontWeight:700,color:'var(--text)'}}>{r.lbl}</td>
                                  <td style={cell}>{r.hostaway?fmtMoney(r.hostaway):'—'}</td>
                                  <td style={cell}>{r.fact?fmtMoney(Math.round(r.fact)):'—'}</td>
                                  <td style={cell}>{r.cobr?fmtMoney(Math.round(r.cobr)):'—'}</td>
                                  <td style={{...cell,fontWeight:700,color:r.fact?diffCol(d,r.hostaway):'var(--muted)'}}>{r.fact?(d>=0?'+':'')+fmtMoney(Math.round(d)):'—'}</td>
                                </tr>
                              );
                            })}
                            <tr style={{borderTop:'1.5px solid var(--border)'}}>
                              <td style={{...cell,textAlign:'left',fontWeight:800,color:'var(--gold)'}}>TOTAL</td>
                              <td style={{...cell,fontWeight:800,color:'var(--gold)'}}>{fmtMoney(tot.hostaway)}</td>
                              <td style={{...cell,fontWeight:800,color:'var(--gold)'}}>{fmtMoney(Math.round(tot.fact))}</td>
                              <td style={{...cell,fontWeight:800,color:'var(--gold)'}}>{fmtMoney(Math.round(tot.cobr))}</td>
                              <td style={{...cell,fontWeight:800,color:diffCol(tot.fact-tot.hostaway,tot.hostaway)}}>{(tot.fact-tot.hostaway>=0?'+':'')+fmtMoney(Math.round(tot.fact-tot.hostaway))}</td>
                            </tr>
                          </tbody>
                        </table>
                        <div style={{fontSize:9,color:'var(--muted)',marginTop:8,lineHeight:1.5,fontStyle:'italic'}}>
                          Hostaway: estimado por checkout · Facturado: facturas emitidas ese mes (÷{rate}) · Cobrado: pagos recibidos ese mes (÷{rate}). El cobrado de un mes suele corresponder al hospedaje del mes anterior.
                        </div>
                      </div>
                    );
                  })()}
                </div>

                </div>
                </div>

              </>
            );
          })()}
        </div>
      ):(
        <div style={{flex:1,overflowY:'auto',padding:'14px 16px 80px',display:'flex',flexDirection:'column',gap:16}} className="hide-scroll">

          {/* MONTHLY PDF REPORT */}
          {isAdmin&&<div style={{display:'flex',gap:8,alignItems:'center'}}>
            <div style={{flex:1}}>
              <div style={{fontSize:12,fontWeight:700,color:'var(--text)'}}>Reporte mensual</div>
              <div style={{fontSize:10,color:'var(--muted)',marginTop:2}}>PDF completo de ocupación, reservas y mantenimiento</div>
            </div>
            <button onClick={()=>{
              const y = typeof selYear==='number'?selYear:now.getFullYear();
              const m = selMonth!==null?selMonth:now.getMonth();
              const mStart = new Date(y,m,1);
              const mEnd   = new Date(y,m+1,0);
              const mRes   = reservations.filter(r=>r.checkIn<=mEnd&&r.checkOut>=mStart).sort((a,b)=>a.checkIn-b.checkIn);
              const mCanc  = cancellations.filter(r=>r.checkIn.getMonth()===m&&r.checkIn.getFullYear()===y);
              const mTasks = (tasks||[]).filter(t=>new Date(t.createdAt)>=mStart&&new Date(t.createdAt)<=mEnd);
              const occ    = getMonthOcc('all',y,m);
              const fmt    = d=>d.toLocaleDateString('es-VE',{day:'numeric',month:'short',year:'numeric'});
              const cancelRate = mRes.length+mCanc.length>0?Math.round(mCanc.length/(mRes.length+mCanc.length)*100):0;
              const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Reporte ${MONTHS_FULL[m]} ${y}</title>
              <style>body{font-family:Georgia,serif;max-width:800px;margin:0 auto;padding:32px;color:#1a1208;background:#fdf8f0}
              h1{font-size:28px;margin:0 0 4px}h2{font-size:16px;color:#c9963a;border-bottom:2px solid #c9963a40;padding-bottom:6px;margin:24px 0 12px}
              .sub{font-size:13px;color:#999;margin-bottom:24px}.stats{display:flex;gap:12px;margin-bottom:8px}
              .stat{background:#fff;border:1px solid #e8e0d0;border-radius:8px;padding:12px 16px;text-align:center;flex:1}
              .stat-n{font-size:24px;font-weight:800;color:#c9963a}.stat-l{font-size:9px;color:#999;text-transform:uppercase;letter-spacing:1px;margin-top:2px}
              table{width:100%;border-collapse:collapse;font-size:12px}td,th{padding:7px 10px;border-bottom:1px solid #e8e0d0;text-align:left}th{background:#f5ede0;font-weight:700;font-size:11px}
              .tag{display:inline-block;padding:2px 8px;border-radius:10px;font-size:10px;font-weight:700}
              @media print{body{padding:16px}}</style></head><body>
              <h1>Reporte ${MONTHS_FULL[m]} ${y}</h1>
              <div class="sub">Porta Al Sole Condos · Generado el ${fmt(now)}</div>
              <h2>Resumen de ocupación</h2>
              <div class="stats">
                <div class="stat"><div class="stat-n">${occ}%</div><div class="stat-l">Ocupación</div></div>
                <div class="stat"><div class="stat-n">${mRes.length}</div><div class="stat-l">Reservas</div></div>
                <div class="stat"><div class="stat-n">${mCanc.length}</div><div class="stat-l">Cancelaciones</div></div>
                <div class="stat"><div class="stat-n" style="color:${cancelRate>20?'#b83232':'#2d6e4e'}">${cancelRate}%</div><div class="stat-l">Tasa cancel.</div></div>
              </div>
              <h2>Reservas del mes (${mRes.length})</h2>
              <table><tr><th>Unidad</th><th>Huésped</th><th>Check-in</th><th>Check-out</th><th>Noches</th><th>Ingreso</th></tr>
              ${mRes.map(r=>`<tr><td>${uname(r.unitId)}</td><td>${r.guest}</td><td>${fmt(r.checkIn)}</td><td>${fmt(r.checkOut)}</td><td>${Math.round((r.checkOut-r.checkIn)/(1000*60*60*24))}</td><td>${r.income||'—'}</td></tr>`).join('')}
              </table>
              ${mCanc.length>0?`<h2>Cancelaciones (${mCanc.length})</h2>
              <table><tr><th>Unidad</th><th>Huésped</th><th>Fechas</th></tr>
              ${mCanc.map(r=>`<tr><td>${uname(r.unitId)}</td><td>${r.guest}</td><td>${fmt(r.checkIn)} → ${fmt(r.checkOut)}</td></tr>`).join('')}
              </table>`:''}
              ${mTasks.length>0?`<h2>Tareas de mantenimiento (${mTasks.length})</h2>
              <table><tr><th>Unidad</th><th>Tarea</th><th>Prioridad</th><th>Estado</th><th>Asignado</th></tr>
              ${mTasks.map(t=>`<tr><td>${uname(t.unitId)}</td><td>${t.title}</td><td>${t.priority}</td><td>${t.status}</td><td>${t.assignee||'—'}</td></tr>`).join('')}
              </table>`:''}
              <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e8e0d0;font-size:10px;color:#ccc;text-align:center">Porta Al Sole Condos · Sistema de Mantenimiento</div>
              </body></html>`;
              const w=window.open('','_blank'); w.document.write(html); w.document.close(); setTimeout(()=>w.print(),500);
            }} style={{background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:9,padding:'9px 14px',fontSize:11,fontWeight:800,cursor:'pointer',flexShrink:0,whiteSpace:'nowrap'}}>
              PDF {MONTHS[selMonth!==null?selMonth:now.getMonth()]} {typeof selYear==='number'?selYear:now.getFullYear()}
            </button>
          </div>}
          <div style={{height:1,background:'var(--border)'}}/>

          <div className="res-grid">
          <div className="res-left">

          {/* CURRENT OCCUPANCY */}
          <div>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
              <div className="dash-section-title" style={{marginBottom:0}}>🏠 Ocupación</div>
              <div style={{display:'flex',alignItems:'center',gap:6}}>
                <button onClick={()=>setViewDay(d=>addDays(d,-1))} style={{width:28,height:28,borderRadius:7,border:'1px solid var(--border)',background:'var(--surface)',color:'var(--text)',fontSize:14,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>‹</button>
                <div onClick={()=>setViewDay(()=>{const d=new Date();d.setHours(0,0,0,0);return d;})} style={{fontSize:11,fontWeight:700,color:isToday?'var(--gold)':'var(--text)',background:isToday?'rgba(201,150,58,.1)':'var(--surface)',border:`1px solid ${isToday?'rgba(201,150,58,.3)':'var(--border)'}`,borderRadius:8,padding:'4px 10px',cursor:'pointer',whiteSpace:'nowrap',minWidth:110,textAlign:'center'}}>
                  {isToday?'Hoy — '+fmtDay(viewDay):fmtDay(viewDay)}
                </div>
                <button onClick={()=>setViewDay(d=>addDays(d,1))} style={{width:28,height:28,borderRadius:7,border:'1px solid var(--border)',background:'var(--surface)',color:'var(--text)',fontSize:14,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>›</button>
              </div>
            </div>
            <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
              {rentableUnits.map(uid=>{
                const occ = reservations.some(r=>r.unitId===uid&&r.checkIn<=viewDay&&r.checkOut>=viewDay);
                const soon = !occ&&reservations.some(r=>r.unitId===uid&&r.checkIn>viewDay&&Math.ceil((r.checkIn-viewDay)/(1000*60*60*24))<=3);
                const res = occ ? reservations.find(r=>r.unitId===uid&&r.checkIn<=viewDay&&r.checkOut>=viewDay) : null;
                return (
                  <div key={uid} style={{
                    background:occ?'rgba(184,50,50,.1)':soon?'rgba(201,150,58,.08)':'rgba(45,110,78,.08)',
                    border:`1.5px solid ${occ?'rgba(184,50,50,.3)':soon?'rgba(201,150,58,.25)':'rgba(45,110,78,.2)'}`,
                    borderRadius:10,padding:'8px 10px',minWidth:72,
                  }}>
                    <div style={{fontSize:13,fontWeight:800,color:occ?'var(--urgent)':soon?'var(--gold)':'var(--done)',fontFamily:'var(--serif)'}}>{uname(uid)}</div>
                    <div style={{fontSize:9,fontWeight:700,color:occ?'var(--urgent)':soon?'var(--gold)':'var(--done)',textTransform:'uppercase',letterSpacing:.5,marginTop:2}}>
                      {occ?'OCUPADA':soon?'PRÓX.':'LIBRE'}
                    </div>
                    {res&&<div style={{fontSize:9,color:'var(--muted)',marginTop:3,maxWidth:90,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{res.guest}</div>}
                  </div>
                );
              })}
            </div>
          </div>

          {/* THIS WEEK */}
          {thisWeek.length>0&&<div>
            <div className="dash-section-title">📆 Esta semana</div>
            <div style={{display:'flex',flexDirection:'column',gap:6}}>
              {thisWeek.map((r,i)=>{
                const isIn = r.checkIn>=now&&r.checkIn<=weekEnd;
                const days = Math.ceil((r.checkIn-now)/(1000*60*60*24));
                return (
                  <div key={i} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'10px 12px',display:'flex',gap:10,alignItems:'center'}}>
                    <div style={{width:34,height:34,borderRadius:8,background:isIn?'rgba(45,110,78,.12)':'rgba(184,50,50,.08)',display:'flex',alignItems:'center',justifyContent:'center',fontSize:16,flexShrink:0}}>
                      {isIn?'✈':'🚪'}
                    </div>
                    <div style={{flex:1}}>
                      <div style={{fontSize:12,fontWeight:700,color:'var(--text)'}}>{uname(r.unitId)} · {r.guest}</div>
                      <div style={{fontSize:10,color:'var(--muted)',marginTop:1}}>{isIn?'Check-in':'Check-out'} {fmt(isIn?r.checkIn:r.checkOut)}</div>
                    </div>
                    {isIn&&<div style={{fontSize:11,fontWeight:800,color:days<=1?'var(--urgent)':days<=3?'var(--gold)':'var(--muted)',background:days<=1?'rgba(184,50,50,.1)':days<=3?'rgba(201,150,58,.1)':'transparent',padding:'3px 8px',borderRadius:8}}>
                      {days===0?'Hoy':days===1?'Mañana':`${days}d`}
                    </div>}
                  </div>
                );
              })}
            </div>
          </div>}

          </div>
          <div className="res-right">

          {/* OCCUPANCY CHART */}
          <div>
            <div className="dash-section-title">📊 Ocupación mensual</div>
            {/* Controls */}
            <div style={{display:'flex',gap:8,marginBottom:12,alignItems:'center'}}>
              <div style={{display:'flex',gap:4}}>
                <button onClick={()=>setSelYear('all')} style={{padding:'4px 10px',borderRadius:7,fontSize:11,fontWeight:700,border:'1.5px solid',cursor:'pointer',background:selYear==='all'?'rgba(201,150,58,.15)':'transparent',borderColor:selYear==='all'?'var(--gold)':'var(--border)',color:selYear==='all'?'var(--gold)':'var(--muted)'}}>
                    Todo
                  </button>
              {years.map(y=>(
                  <button key={y} onClick={()=>setSelYear(y)} style={{padding:'4px 10px',borderRadius:7,fontSize:11,fontWeight:700,border:'1.5px solid',cursor:'pointer',background:selYear===y?'rgba(201,150,58,.15)':'transparent',borderColor:selYear===y?'var(--gold)':'var(--border)',color:selYear===y?'var(--gold)':'var(--muted)'}}>
                    {y}
                  </button>
                ))}
              </div>
              <div style={{display:'flex',gap:4,alignItems:'center',marginLeft:'auto'}}>
                <select value={selYear2||''} onChange={e=>setSelYear2(e.target.value?parseInt(e.target.value):null)}
                  style={{background:'var(--surface)',border:`1px solid ${selYear2?'rgba(36,113,163,.5)':'var(--border)'}`,borderRadius:7,padding:'4px 8px',fontSize:10,color:selYear2?'#2471a3':'var(--muted)',outline:'none'}}>
                  <option value="">vs año...</option>
                  {years.filter(y=>y!==selYear&&y!=='all').map(y=><option key={y} value={y}>{y}</option>)}
                </select>
                <select value={selUnit} onChange={e=>setSelUnit(e.target.value)}
                  style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:7,padding:'4px 8px',fontSize:11,color:'var(--muted)',outline:'none'}}>
                  <option value="all">Todas</option>
                  {rentableUnits.map(uid=><option key={uid} value={uid}>{unameV(uid)}</option>)}
                </select>
              </div>
            </div>
            {/* Bar chart with optional comparison */}
            <div style={{display:'flex',gap:3,alignItems:'flex-end',height:120,padding:'0 4px'}}>
              {monthlyData.map((m,i)=>{
                const isCurrent = selYear!=='all'&&i===now.getMonth()&&selYear===now.getFullYear();
                const occ2 = selYear2&&selYear!=='all' ? getMonthOcc(selUnit==='all'?'all':parseInt(selUnit), selYear2, i) : null;
                return (
                  <div key={i} style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:3,cursor:'pointer'}} onClick={()=>setSelMonth(selMonth===i?null:i)}>
                    <div style={{fontSize:7,color:m.occ>0?'var(--gold)':'transparent',fontWeight:700,lineHeight:1}}>{m.occ>0?m.occ+'%':''}</div>
                    <div style={{width:'100%',height:80,display:'flex',alignItems:'flex-end',gap:1,position:'relative'}}>
                      {/* Main year bar */}
                      <div style={{flex:1,background:'var(--border)',borderRadius:3,height:'100%',display:'flex',alignItems:'flex-end',overflow:'hidden'}}>
                        <div style={{width:'100%',height:m.occ+'%',background:isCurrent?'var(--gold)':selMonth===i?'var(--gold2)':m.occ>70?'var(--done)':m.occ>40?'rgba(201,150,58,.7)':'rgba(201,150,58,.35)',borderRadius:'2px 2px 0 0',transition:'height .3s',minHeight:m.occ>0?2:0}}/>
                      </div>
                      {/* Comparison year bar */}
                      {occ2!==null&&<div style={{flex:1,background:'var(--border)',borderRadius:3,height:'100%',display:'flex',alignItems:'flex-end',overflow:'hidden'}}>
                        <div style={{width:'100%',height:occ2+'%',background:'rgba(36,113,163,.6)',borderRadius:'2px 2px 0 0',transition:'height .3s',minHeight:occ2>0?2:0}}/>
                      </div>}
                    </div>
                    <div style={{fontSize:7,color:isCurrent?'var(--gold)':selMonth===i?'var(--gold)':'var(--muted)',fontWeight:isCurrent||selMonth===i?800:400}}>{m.lbl}</div>
                  </div>
                );
              })}
            </div>
            {selYear2&&selYear!=='all'&&<div style={{display:'flex',gap:12,marginTop:4,justifyContent:'center'}}>
              <div style={{display:'flex',alignItems:'center',gap:4}}><div style={{width:10,height:10,borderRadius:2,background:'rgba(201,150,58,.7)'}}/><span style={{fontSize:9,color:'var(--muted)'}}>{selYear}</span></div>
              <div style={{display:'flex',alignItems:'center',gap:4}}><div style={{width:10,height:10,borderRadius:2,background:'rgba(36,113,163,.6)'}}/><span style={{fontSize:9,color:'var(--muted)'}}>{selYear2}</span></div>
            </div>}

            {/* Selected month detail */}
            {selMonth!==null&&(()=>{
              const mRes = selYear==='all'
                ? reservations.filter(r=>(selUnit==='all'||r.unitId===parseInt(selUnit))&&r.checkIn.getFullYear()===selMonth).sort((a,b)=>a.checkIn-b.checkIn)
                : reservations.filter(r=>{
                    const inM = r.checkIn.getFullYear()===selYear&&r.checkIn.getMonth()===selMonth ||
                                r.checkOut.getFullYear()===selYear&&r.checkOut.getMonth()===selMonth ||
                                (r.checkIn<=new Date(selYear,selMonth,1)&&r.checkOut>=new Date(selYear,selMonth+1,0));
                    return inM && (selUnit==='all'||r.unitId===parseInt(selUnit));
                  }).sort((a,b)=>a.checkIn-b.checkIn);
              return (
                <div style={{marginTop:12,background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'12px 14px'}}>
                  <div style={{fontSize:11,fontWeight:800,color:'var(--gold)',marginBottom:8}}>{selYear==='all'?selMonth:MONTHS[selMonth]+' '+selYear} · {mRes.length} reserva{mRes.length!==1?'s':''}</div>
                  {mRes.length===0?<div style={{fontSize:11,color:'var(--muted)'}}>Sin reservas este mes</div>:
                  mRes.map((r,i)=>(
                    <div key={i} style={{display:'flex',justifyContent:'space-between',padding:'5px 0',borderBottom:i<mRes.length-1?'1px solid var(--border)':'none'}}>
                      <div>
                        <div style={{fontSize:12,fontWeight:600,color:'var(--text)'}}>{uname(r.unitId)} · {r.guest}</div>
                        <div style={{fontSize:10,color:'var(--muted)'}}>{fmt(r.checkIn)} → {fmt(r.checkOut)}</div>
                      </div>
                      {r.income&&<div style={{fontSize:11,fontWeight:700,color:'var(--done)'}}>{r.income}</div>}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* CANCELLATIONS ANALYSIS */}
          {cancellations.length>0&&(
            <div>
              <div className="dash-section-title">❌ Análisis de cancelaciones</div>
              {(()=>{
                const filtCancels = selYear==='all' ? cancellations
                  : cancellations.filter(r=>r.checkIn.getFullYear()===selYear||r.checkOut.getFullYear()===selYear);
                const filtRes = selYear==='all' ? reservations
                  : reservations.filter(r=>r.checkIn.getFullYear()===selYear||r.checkOut.getFullYear()===selYear);
                const totalDemand = filtRes.length + filtCancels.length;
                const cancelRate = totalDemand>0 ? Math.round(filtCancels.length/totalDemand*100) : 0;
                const cancelNights = filtCancels.reduce((s,r)=>s+Math.max(0,Math.round((r.checkOut-r.checkIn)/(1000*60*60*24))),0);

                // Cancellations by unit
                const byUnit = rentableUnits.map(uid=>{
                  const uc = filtCancels.filter(r=>r.unitId===uid).length;
                  const ur = filtRes.filter(r=>r.unitId===uid).length;
                  const rate = (uc+ur)>0?Math.round(uc/(uc+ur)*100):0;
                  return {uid,cancels:uc,total:uc+ur,rate};
                }).filter(u=>u.cancels>0).sort((a,b)=>b.rate-a.rate);

                // Cancellations by month
                const byMonth = MONTHS.map((lbl,i)=>{
                  const mc = selYear==='all'?filtCancels.filter(r=>r.checkIn.getMonth()===i).length
                    :filtCancels.filter(r=>r.checkIn.getFullYear()===selYear&&r.checkIn.getMonth()===i).length;
                  return {lbl,count:mc};
                });
                const maxMC = Math.max(...byMonth.map(m=>m.count),1);

                return (
                  <div style={{display:'flex',flexDirection:'column',gap:12}}>
                    {/* KPIs */}
                    <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8}}>
                      {[
                        {n:filtCancels.length, l:'Cancelaciones', c:'var(--urgent)'},
                        {n:cancelRate+'%', l:'Tasa cancel.', c:cancelRate>20?'var(--urgent)':cancelRate>10?'var(--gold)':'var(--done)'},
                        {n:cancelNights+'n', l:'Noches perdidas', c:'var(--muted)'},
                      ].map((k,i)=>(
                        <div key={i} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'10px 8px',textAlign:'center'}}>
                          <div style={{fontSize:18,fontWeight:800,fontFamily:'var(--serif)',color:k.c}}>{k.n}</div>
                          <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.4,marginTop:3,fontWeight:700}}>{k.l}</div>
                        </div>
                      ))}
                    </div>

                    {/* Monthly cancellations bar */}
                    {selYear!=='all'&&<div>
                      <div style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:1,fontWeight:800,marginBottom:6}}>Por mes</div>
                      <div style={{display:'flex',gap:3,alignItems:'flex-end',height:50}}>
                        {byMonth.map((m,i)=>(
                          <div key={i} style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',gap:2}}>
                            <div style={{width:'100%',background:'var(--border)',borderRadius:3,height:36,display:'flex',alignItems:'flex-end'}}>
                              <div style={{width:'100%',height:m.count>0?Math.round(m.count/maxMC*100)+'%':'0',background:'rgba(184,50,50,.6)',borderRadius:'2px 2px 0 0',minHeight:m.count>0?3:0}}/>
                            </div>
                            <div style={{fontSize:7,color:'var(--muted)'}}>{m.lbl}</div>
                          </div>
                        ))}
                      </div>
                    </div>}

                    {/* By unit */}
                    <div>
                      <div style={{fontSize:9,color:'var(--muted)',textTransform:'uppercase',letterSpacing:1,fontWeight:800,marginBottom:6}}>Tasa por unidad</div>
                      {byUnit.slice(0,6).map((u,i)=>(
                        <div key={i} style={{display:'flex',alignItems:'center',gap:8,marginBottom:5}}>
                          <div style={{fontSize:10,fontWeight:700,color:'var(--text)',width:52,flexShrink:0}}>{uname(u.uid)}</div>
                          <div style={{flex:1,height:5,background:'var(--border)',borderRadius:3,overflow:'hidden'}}>
                            <div style={{height:'100%',borderRadius:3,background:u.rate>30?'var(--urgent)':u.rate>15?'var(--gold)':'rgba(184,50,50,.4)',width:u.rate+'%'}}/>
                          </div>
                          <div style={{fontSize:9,color:u.rate>30?'var(--urgent)':u.rate>15?'var(--gold)':'var(--muted)',fontWeight:700,width:36,textAlign:'right',flexShrink:0}}>{u.rate}% ({u.cancels})</div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* TOP UNITS */}
          <div>
            <div className="dash-section-title">🏆 Unidades más activas ({selYear==='all'?'histórico':selYear})</div>
            <div style={{display:'flex',flexDirection:'column',gap:6}}>
              {unitStats.filter(u=>u.yearRes>0).slice(0,8).map((u,i)=>{
                const maxN = unitStats[0].nights||1;
                return (
                  <div key={u.uid} style={{display:'flex',alignItems:'center',gap:10}}>
                    <div style={{fontSize:10,fontWeight:800,color:'var(--muted)',width:14,textAlign:'right'}}>{i+1}</div>
                    <div style={{fontSize:11,fontWeight:700,color:'var(--text)',width:72,flexShrink:0}}>{uname(u.uid)}</div>
                    <div style={{flex:1,height:6,background:'var(--border)',borderRadius:3,overflow:'hidden'}}>
                      <div style={{height:'100%',borderRadius:3,background:'var(--gold)',width:Math.round(u.nights/maxN*100)+'%'}}/>
                    </div>
                    <div style={{fontSize:9,color:'var(--muted)',width:60,textAlign:'right',flexShrink:0,lineHeight:1.4}}><div>{u.yearRes} res</div><div>{u.nights} noch</div></div>
                  </div>
                );
              })}
            </div>
          </div>

          </div>
          </div>

        </div>
      )}

      {/* ── Overlay mientras importa ── */}
      {importing&&(
        <div className="overlay" style={{alignItems:'center'}}>
          <div style={{background:'var(--surface)',borderRadius:14,padding:'28px 32px',textAlign:'center',maxWidth:280}}>
            <div className="spinner" style={{margin:'0 auto 14px'}}/>
            <div style={{fontSize:14,fontWeight:700,marginBottom:4}}>Importando reservas…</div>
            <div style={{fontSize:11,color:'var(--muted)'}}>Si el servidor estaba dormido, puede tardar unos segundos.</div>
          </div>
        </div>
      )}

      {/* ── Resumen de importación ── */}
      {importResult&&(
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&setImportResult(null)} style={{alignItems:'center'}}>
          <div style={{background:'var(--surface)',borderRadius:14,padding:'22px 20px',maxWidth:330,width:'90%'}}>
            {importResult.ok ? (
              <>
                <div style={{fontSize:34,textAlign:'center',marginBottom:6}}>✅</div>
                <div style={{fontSize:17,fontWeight:700,fontFamily:'var(--serif)',textAlign:'center',marginBottom:14}}>Importación completa</div>

                {/* Reservas que ya no vienen: la app no puede saber si se
                    cancelaron o si quedaron fuera de la exportación, así que
                    las muestra y deja que vos decidas. */}
                {(()=>{
                  const aus = (importResult.anomalias?.lista||[]).filter(a=>a.ausente);
                  if (aus.length===0) return null;
                  const clave = r => String(r.reservationId||'') || `${r.unitId}_${r.checkIn.getTime()}`;
                  const marcada = r => retirar.includes(clave(r));
                  const toggle = r => setRetirar(prev=>{
                    const k = clave(r);
                    return prev.includes(k) ? prev.filter(x=>x!==k) : [...prev, k];
                  });
                  const quitar = async () => {
                    if (retirar.length===0) return;
                    setRetBusy(true);
                    const quedan = reservations.filter(r=>!retirar.includes(clave(r)));
                    const res = await saveReservations(quedan);
                    setRetBusy(false);
                    if (res.ok) {
                      setReservations(quedan);
                      setRetirar([]);
                      setImportResult(p=>({...p, anomalias:{
                        ...p.anomalias,
                        lista: p.anomalias.lista.filter(a=>!a.ausente || !retirar.includes(clave(a.ausente))),
                        total: p.anomalias.total - retirar.length,
                      }}));
                    } else alert('No se pudieron quitar: ' + (res.error||''));
                  };
                  return (
                    <div style={{background:'rgba(201,150,58,.07)',border:'1px solid rgba(201,150,58,.28)',
                      borderRadius:11,padding:'11px 12px',marginBottom:12}}>
                      <div style={{fontSize:11,fontWeight:800,color:'var(--gold)',marginBottom:3}}>
                        {aus.length} reserva{aus.length!==1?'s':''} que ya no viene{aus.length!==1?'n':''}
                      </div>
                      <div style={{fontSize:9.5,color:'var(--muted)',lineHeight:1.45,marginBottom:8}}>
                        Marcá las que sepas que se cancelaron. Las que dejes sin marcar se conservan.
                      </div>
                      <div style={{display:'flex',flexDirection:'column',gap:4,maxHeight:180,overflowY:'auto'}} className="hide-scroll">
                        {aus.map((a,i)=>(
                          <label key={i} style={{display:'flex',gap:8,alignItems:'flex-start',cursor:'pointer',
                            background:marcada(a.ausente)?'rgba(184,50,50,.08)':'var(--bg)',
                            border:`1px solid ${marcada(a.ausente)?'rgba(184,50,50,.3)':'var(--border)'}`,
                            borderRadius:8,padding:'6px 9px'}}>
                            <input type="checkbox" checked={marcada(a.ausente)} disabled={retBusy}
                              onChange={()=>toggle(a.ausente)}
                              style={{accentColor:'#b83232',marginTop:2,flexShrink:0}}/>
                            <span style={{fontSize:10.5,color:'var(--text)',lineHeight:1.4}}>{a.detalle}</span>
                          </label>
                        ))}
                      </div>
                      {retirar.length>0&&(
                        <button onClick={quitar} disabled={retBusy}
                          style={{width:'100%',marginTop:8,background:'var(--urgent)',color:'#fff',border:'none',
                            borderRadius:9,padding:'10px',fontSize:12,fontWeight:800,cursor:retBusy?'default':'pointer'}}>
                          {retBusy?'Quitando...':`Quitar ${retirar.length} reserva${retirar.length!==1?'s':''}`}
                        </button>
                      )}
                    </div>
                  );
                })()}

                {/* Anomalías: los fallos de importación son silenciosos */}
                {importResult.anomalias&&importResult.anomalias.total>0&&(()=>{
                  const A = importResult.anomalias;
                  const col = n => n==='grave' ? 'var(--urgent)' : 'var(--gold)';
                  const bg  = n => n==='grave' ? 'rgba(184,50,50,.08)' : 'rgba(201,150,58,.07)';
                  const bd  = n => n==='grave' ? 'rgba(184,50,50,.28)' : 'rgba(201,150,58,.25)';
                  const orden = { grave:0, aviso:1 };
                  const lista = A.lista.filter(a=>!a.ausente).sort((a,b)=>orden[a.nivel]-orden[b.nivel]);
                  if (lista.length===0) return null;
                  return (
                    <div style={{marginBottom:12}}>
                      <div style={{fontSize:10,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5,fontWeight:700,marginBottom:7}}>
                        {A.total} {A.total===1?'cosa a revisar':'cosas a revisar'}
                        {A.graves>0&&<span style={{color:'var(--urgent)'}}> · {A.graves} grave{A.graves!==1?'s':''}</span>}
                      </div>
                      <div style={{display:'flex',flexDirection:'column',gap:5,maxHeight:220,overflowY:'auto'}} className="hide-scroll">
                        {lista.slice(0,40).map((a,i)=>(
                          <div key={i} style={{background:bg(a.nivel),border:`1px solid ${bd(a.nivel)}`,
                            borderRadius:9,padding:'7px 10px'}}>
                            <div style={{fontSize:11,fontWeight:800,color:col(a.nivel)}}>
                              {a.nivel==='grave'?'⚠ ':'• '}{a.tipo}
                            </div>
                            <div style={{fontSize:10.5,color:'var(--text)',marginTop:2,lineHeight:1.4}}>{a.detalle}</div>
                            {a.nota&&<div style={{fontSize:9,color:'var(--muted)',marginTop:2,fontStyle:'italic',lineHeight:1.4}}>{a.nota}</div>}
                          </div>
                        ))}
                        {lista.length>40&&(
                          <div style={{fontSize:10,color:'var(--muted)',textAlign:'center',padding:'4px 0',fontStyle:'italic'}}>
                            y {lista.length-40} más
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Resultado de la fusión: el CSV se suma a lo que ya había */}
                {importResult.mergeStats&&(
                  <div style={{background:'var(--bg)',borderRadius:10,padding:'11px 13px',marginBottom:12}}>
                    <div style={{fontSize:10,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5,fontWeight:700,marginBottom:7}}>
                      {importResult.csvCount} reservas en {importResult.nArchivos>1?`${importResult.nArchivos} archivos`:'el archivo'}
                    </div>
                    {[
                      ['Nuevas',        importResult.mergeStats.nuevas,       'var(--done)'],
                      ['Actualizadas',  importResult.mergeStats.actualizadas, 'var(--gold)'],
                      ['Cambiaron de unidad', importResult.mergeStats.movidas||0, 'var(--gold)'],
                      ['Ya estaban',    importResult.mergeStats.sinCambio,    'var(--muted)'],
                      ['Canceladas y retiradas', importResult.mergeStats.canceladas, 'var(--urgent)'],
                    ].filter(([,n])=>n>0).map(([lbl,n,col])=>(
                      <div key={lbl} style={{display:'flex',justifyContent:'space-between',padding:'3px 0',fontSize:12}}>
                        <span style={{color:'var(--muted)'}}>{lbl}</span>
                        <span style={{fontWeight:700,color:col}}>{n}</span>
                      </div>
                    ))}
                    <div style={{display:'flex',justifyContent:'space-between',padding:'7px 0 0',marginTop:5,
                      borderTop:'1px solid var(--border)',fontSize:13}}>
                      <span style={{fontWeight:700,color:'var(--gold)'}}>Total acumulado</span>
                      <span style={{fontWeight:800,color:'var(--gold)'}}>{importResult.imported}</span>
                    </div>
                  </div>
                )}

                {/* Comparación de ingresos vs última carga */}
                {importResult.snapshotDiff ? (
                  <div style={{background:importResult.snapshotDiff.diff>=0?'rgba(45,110,78,.1)':'rgba(184,50,50,.08)',border:`1px solid ${importResult.snapshotDiff.diff>=0?'rgba(45,110,78,.25)':'rgba(184,50,50,.2)'}`,borderRadius:10,padding:'12px 14px',marginBottom:12,textAlign:'center'}}>
                    <div style={{fontSize:10,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5,fontWeight:700,marginBottom:4}}>Ingresos {new Date().getFullYear()} vs última carga</div>
                    <div style={{fontSize:22,fontWeight:800,fontFamily:'var(--serif)',color:importResult.snapshotDiff.diff>=0?'var(--done)':'var(--urgent)',lineHeight:1.1}}>
                      {importResult.snapshotDiff.diff>=0?'▲ +':'▼ '}{fmtMoney(Math.abs(importResult.snapshotDiff.diff))}
                    </div>
                    <div style={{fontSize:10,color:'var(--muted)',marginTop:4}}>
                      Antes: {fmtMoney(importResult.snapshotDiff.prevTotal)} · Ahora: {fmtMoney(importResult.newTotal)}
                    </div>
                    <div style={{fontSize:9,color:'var(--muted)',marginTop:2,fontStyle:'italic'}}>Última carga: {importResult.snapshotDiff.date}</div>
                  </div>
                ) : importResult.newTotal>0 ? (
                  <div style={{background:'rgba(201,150,58,.08)',border:'1px solid rgba(201,150,58,.2)',borderRadius:10,padding:'10px 14px',marginBottom:12,textAlign:'center'}}>
                    <div style={{fontSize:11,color:'var(--muted)'}}>Ingresos {new Date().getFullYear()}: <strong style={{color:'var(--gold)'}}>{fmtMoney(importResult.newTotal)}</strong></div>
                    <div style={{fontSize:9,color:'var(--muted)',marginTop:3,fontStyle:'italic'}}>Guardado como referencia. La próxima carga mostrará el cambio.</div>
                  </div>
                ) : null}

                {/* Detalle de cambios por unidad */}
                {importResult.unitChanges && importResult.unitChanges.length>0 && (
                  <div style={{background:'var(--bg)',borderRadius:10,padding:'10px 12px',marginBottom:12}}>
                    <div style={{fontSize:10,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.5,fontWeight:700,marginBottom:8}}>Cambios por unidad</div>
                    <div style={{maxHeight:240,overflowY:'auto'}} className="hide-scroll">
                      {importResult.unitChanges.map((c,i)=>{
                        const up = c.diff>=0;
                        return (
                          <div key={i} style={{padding:'7px 0',borderBottom:i<importResult.unitChanges.length-1?'1px solid var(--border)':'none'}}>
                            <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                              <div style={{fontSize:12,fontWeight:800,color:'var(--text)'}}>{uname(c.uid)}</div>
                              <div style={{fontSize:13,fontWeight:800,color:up?'var(--done)':'var(--urgent)',flexShrink:0,marginLeft:8}}>
                                {up?'▲ +':'▼ '}{fmtMoney(Math.abs(c.diff))}
                              </div>
                            </div>
                            {c.res && c.res.length>0 && (
                              <div style={{marginTop:3,paddingLeft:6}}>
                                {c.res.map((r,j)=>{
                                  const rUp = r.delta>=0;
                                  return (
                                    <div key={j} style={{display:'flex',justifyContent:'space-between',alignItems:'center',padding:'2px 0',gap:8}}>
                                      <div style={{fontSize:10,color:'var(--muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',flex:1,minWidth:0}}>
                                        {r.type==='del'?'✕ ':r.type==='mod'?'~ ':''}{r.g} · {fmtShort(r.ci)} - {fmtShort(r.co)}
                                      </div>
                                      <div style={{fontSize:11,fontWeight:700,color:rUp?'var(--done)':'var(--urgent)',flexShrink:0}}>
                                        {rUp?'+':'−'}{fmtMoney(Math.abs(r.delta))}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div style={{background:'var(--bg)',borderRadius:10,padding:'12px 14px',marginBottom:12}}>
                  <div style={{display:'flex',justifyContent:'space-between',padding:'4px 0',fontSize:13}}>
                    <span style={{color:'var(--muted)'}}>Reservas guardadas</span>
                    <span style={{fontWeight:700,color:'var(--done)'}}>{importResult.imported}</span>
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',padding:'4px 0',fontSize:13}}>
                    <span style={{color:'var(--muted)'}}>Cancelaciones</span>
                    <span style={{fontWeight:700}}>{importResult.importedCanc}</span>
                  </div>
                  <div style={{display:'flex',justifyContent:'space-between',padding:'4px 0',fontSize:13,borderTop:'1px solid var(--border)',marginTop:4,paddingTop:8}}>
                    <span style={{color:'var(--muted)'}}>Bloqueos del propietario</span>
                    <span style={{fontWeight:700,color:'#8b7355'}}>{importResult.stats.ownerBlocks}</span>
                  </div>
                  <div style={{fontSize:9,color:'var(--muted)',fontStyle:'italic',marginTop:2,lineHeight:1.4}}>
                    Ocupan la unidad (cuentan para agua y verificaciones) pero no suman ingresos.
                  </div>
                  {importResult.stats.skippedOther>0&&(
                    <div style={{display:'flex',justifyContent:'space-between',padding:'4px 0',fontSize:13}}>
                      <span style={{color:'var(--muted)'}}>Bloqueos de Bocobay (descartados)</span>
                      <span style={{color:'var(--muted)'}}>{importResult.stats.skippedOther}</span>
                    </div>
                  )}
                  {importResult.stats.skippedSold>0&&(
                    <div style={{display:'flex',justifyContent:'space-between',padding:'4px 0',fontSize:13}}>
                      <span style={{color:'var(--muted)'}}>Unidades vendidas (ignoradas)</span>
                      <span style={{color:'var(--muted)'}}>{importResult.stats.skippedSold}</span>
                    </div>
                  )}
                  {importResult.stats.skippedUnknownUnit>0&&(
                    <div style={{display:'flex',justifyContent:'space-between',padding:'4px 0',fontSize:13}}>
                      <span style={{color:'var(--urgent)'}}>Unidad desconocida</span>
                      <span style={{color:'var(--urgent)',fontWeight:700}}>{importResult.stats.skippedUnknownUnit}</span>
                    </div>
                  )}
                  {importResult.stats.skippedBadDate>0&&(
                    <div style={{display:'flex',justifyContent:'space-between',padding:'4px 0',fontSize:13}}>
                      <span style={{color:'var(--urgent)'}}>Fecha inválida</span>
                      <span style={{color:'var(--urgent)',fontWeight:700}}>{importResult.stats.skippedBadDate}</span>
                    </div>
                  )}
                </div>
                {importResult.stats.unknownUnits.length>0&&(
                  <div style={{background:'var(--urgent-bg)',border:'1px solid var(--urgent)',borderRadius:8,padding:'8px 10px',fontSize:11,color:'var(--urgent)',marginBottom:12}}>
                    ⚠️ Unidades no reconocidas: {importResult.stats.unknownUnits.join(', ')}. Estas reservas no se importaron.
                  </div>
                )}
                <button onClick={()=>setImportResult(null)} style={{width:'100%',background:'var(--gold)',color:'#fff',border:'none',borderRadius:9,padding:'11px',fontWeight:700,fontSize:14,cursor:'pointer'}}>
                  Listo
                </button>
              </>
            ) : (
              <>
                <div style={{fontSize:34,textAlign:'center',marginBottom:6}}>❌</div>
                <div style={{fontSize:17,fontWeight:700,fontFamily:'var(--serif)',textAlign:'center',marginBottom:8}}>No se pudo importar</div>
                <div style={{fontSize:13,color:'var(--muted)',textAlign:'center',marginBottom:16}}>{importResult.error}</div>
                <button onClick={()=>setImportResult(null)} style={{width:'100%',background:'var(--surface)',color:'var(--text)',border:'1px solid var(--border)',borderRadius:9,padding:'11px',fontWeight:700,fontSize:14,cursor:'pointer'}}>
                  Cerrar
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ERROR BOUNDARY - convierte la pantalla negra en un error legible */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null };
    this.onGlobalError = this.onGlobalError.bind(this);
    this.onRejection = this.onRejection.bind(this);
  }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { this.setState({ error, info }); }
  onGlobalError(e) {
    // Errores fuera del render de React (timers, listeners, etc.)
    if (!this.state.error) this.setState({ error: e.error || new Error(e.message || 'Error desconocido') });
  }
  onRejection(e) {
    // Promesas rechazadas sin catch (fetch, async/await)
    if (!this.state.error) this.setState({ error: e.reason instanceof Error ? e.reason : new Error(String(e.reason)) });
  }
  componentDidMount() {
    window.addEventListener('error', this.onGlobalError);
    window.addEventListener('unhandledrejection', this.onRejection);
  }
  componentWillUnmount() {
    window.removeEventListener('error', this.onGlobalError);
    window.removeEventListener('unhandledrejection', this.onRejection);
  }
  render() {
    if (this.state.error) {
      const err = this.state.error;
      const msg = (err && err.message) || String(err);
      const stack = (err && err.stack) || '';
      return (
        <div style={{minHeight:'100%',background:'#1a1208',color:'#fff',padding:'24px 18px',fontFamily:'sans-serif',display:'flex',flexDirection:'column',gap:14}}>
          <div style={{fontSize:34}}>⚠️</div>
          <div style={{fontSize:18,fontWeight:800,color:'#c9963a'}}>La app encontró un error</div>
          <div style={{fontSize:12,color:'rgba(255,255,255,.6)',lineHeight:1.5}}>
            Sacale captura a esta pantalla y mandala para poder arreglarlo.
          </div>
          <div style={{background:'rgba(184,50,50,.12)',border:'1px solid rgba(184,50,50,.35)',borderRadius:10,padding:'12px 14px',fontSize:12,color:'#ff9a9a',fontWeight:700,wordBreak:'break-word'}}>
            {msg}
          </div>
          {stack&&(
            <pre style={{background:'rgba(255,255,255,.05)',borderRadius:10,padding:'10px 12px',fontSize:9,color:'rgba(255,255,255,.45)',overflow:'auto',maxHeight:200,whiteSpace:'pre-wrap',wordBreak:'break-word',margin:0}}>
              {stack.split('\n').slice(0,8).join('\n')}
            </pre>
          )}
          <button onClick={()=>{ this.setState({error:null,info:null}); }} style={{background:'rgba(255,255,255,.08)',color:'#fff',border:'1px solid rgba(255,255,255,.15)',borderRadius:10,padding:'12px',fontSize:13,fontWeight:700,cursor:'pointer'}}>
            Intentar continuar
          </button>
          <button onClick={()=>window.location.reload()} style={{background:'#c9963a',color:'#1a1208',border:'none',borderRadius:10,padding:'12px',fontSize:14,fontWeight:800,cursor:'pointer'}}>
            Recargar la app
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/* INVOICES SCREEN */
// Archivo de respaldo documental. NO genera gastos: la contabilidad sigue
// viniendo de QuickBooks. Cada técnico ve solo sus facturas; el admin, todas
// (el filtro real está en el backend, esto es solo la interfaz).
function InvoicesScreen() {
  const { user, authFetch } = useAuth();
  const isAdmin = user?.username === 'admin';
  const AWG_USD = 1.78;

  const [list,    setList]    = useState(null); // null = cargando · false = backend sin actualizar
  const [photo,   setPhoto]   = useState(null);
  const [vendor,  setVendor]  = useState('');
  const [destino, setDestino] = useState('');   // 'mbl' | 'condominio'
  const [amount,  setAmount]  = useState('');
  const [notes,   setNotes]   = useState('');
  const [busy,    setBusy]    = useState(false);
  const [err,     setErr]     = useState('');
  const [okMsg,   setOkMsg]   = useState('');
  const [lightbox,setLightbox]= useState(null);
  const [fileType,setFileType]= useState('image'); // 'image' | 'pdf'
  const [fileName,setFileName]= useState('');
  const [filtro,  setFiltro]  = useState('all'); // 'all' | 'mbl' | 'condominio'
  const [dlBusy,  setDlBusy]  = useState('');
  const [sel,     setSel]     = useState({});    // facturas marcadas para descargar { id: true }
  const [pdfListo,setPdfListo]= useState(null);  // { file, url, nombre } — en celular, para compartir con un toque
  const [editInv, setEditInv] = useState(null);  // factura en edición
  const [editBusy,setEditBusy]= useState(false);

  const DESTINOS = [
    {id:'mbl',        label:'MBL',        color:'#2471a3'},
    {id:'condominio', label:'Condominio', color:'#2d6e4e'},
  ];
  const destLabel = d => DESTINOS.find(x=>x.id===d)?.label || 'Sin clasificar';
  const destColor = d => DESTINOS.find(x=>x.id===d)?.color || '#8b7355';

  const load = useCallback(async () => {
    try {
      const r = await authFetch('/invoices');
      if (r.status === 404) { setList(false); return; }
      setList(r.ok ? await r.json() : []);
    } catch { setList([]); }
  }, [authFetch]);

  useEffect(()=>{ load(); },[load]);

  const limpiar = () => { setPhoto(null); setFileType('image'); setFileName(''); setVendor(''); setDestino(''); setAmount(''); setNotes(''); setErr(''); };

  // Cloudinary guarda el PDF original y sirve cualquier pagina como imagen
  // cambiando la URL. Asi la miniatura y el archivo mensual no necesitan
  // ninguna libreria de PDF en el navegador.
  const pdfPagina = (url, pagina=1, ancho=1000) =>
    String(url).replace('/upload/', `/upload/pg_${pagina},f_jpg,w_${ancho},q_auto/`);

  // Miniatura y visor: para PDF sale de la pagina 1; para imagen, la propia foto
  const miniatura = inv => inv.fileType==='pdf' ? pdfPagina(inv.photoUrl,1,300) : inv.photoUrl;

  const leerArchivo = file => new Promise(res=>{
    const rd = new FileReader();
    rd.onload  = e => res(e.target.result);
    rd.onerror = () => res(null);
    rd.readAsDataURL(file);
  });

  const tomarFoto = async (file) => {
    if (!file) return;
    setErr('');
    const esPdf = file.type === 'application/pdf';

    if (!esPdf && !(file.type||'').startsWith('image/')) {
      setErr('Solo se pueden subir imágenes o PDF.');
      return;
    }
    // El body de la API admite 20 MB, y base64 infla el archivo un tercio.
    if (file.size > 13 * 1024 * 1024) {
      setErr('El archivo pesa más de 13 MB y no se puede subir. Probá con una versión más liviana.');
      return;
    }

    if (esPdf) {
      // Un PDF de proveedor es texto: pesa poco y comprimirlo no aplica.
      const data = await leerArchivo(file);
      if (!data) { setErr('No se pudo leer el PDF. Probá de nuevo.'); return; }
      setPhoto(data);
      setFileType('pdf');
      setFileName(file.name || 'factura.pdf');
      return;
    }

    // 1600px en vez de los 1200 de las tareas: la letra chica de un recibo
    // necesita más resolución para quedar legible.
    const data = await compressImage(file, 1600, 0.82);
    if (!data || !data.startsWith('data:image/')) {
      setErr('No se pudo procesar la imagen. Probá con otra.');
      return;
    }
    setPhoto(data);
    setFileType('image');
    setFileName('');
  };

  const guardar = async () => {
    if (!photo || !vendor.trim() || !destino) return;
    setBusy(true); setErr('');
    try {
      const body = { vendor: vendor.trim(), destino, notes: notes.trim(), data: photo };
      const monto = aNumero(amount);
      if (!isNaN(monto) && monto > 0) body.amountAwg = monto;

      const r = await authFetch('/invoices',{method:'POST',body:JSON.stringify(body)});
      if (r.ok) {
        const nueva = await r.json();
        setList(prev=>[nueva, ...(Array.isArray(prev)?prev:[])]);
        limpiar();
        setOkMsg('Factura guardada');
        setTimeout(()=>setOkMsg(''), 2500);
      } else {
        const e = await r.json().catch(()=>({}));
        setErr(e.error || `Error ${r.status} del servidor`);
      }
    } catch {
      setErr('No se pudo conectar. Revisá la señal e intentá de nuevo.');
    }
    setBusy(false);
  };

  const borrar = async (inv) => {
    if (!confirm(`¿Borrar la factura de ${inv.vendor}?`)) return;
    const r = await authFetch(`/invoices/${inv.id}`,{method:'DELETE'});
    if (r.ok || r.status===204) setList(prev=>prev.filter(x=>x.id!==inv.id));
    else alert('No se pudo borrar.');
  };

  // Editar los datos de una factura ya cargada. La imagen no se toca: si está
  // mal la foto, se borra la factura y se vuelve a subir.
  const guardarEdicion = async () => {
    if (!editInv || !String(editInv.vendor||'').trim()) return;
    setEditBusy(true);
    const body = {
      vendor:  String(editInv.vendor).trim(),
      destino: editInv.destino,
      notes:   String(editInv.notes||'').trim(),
    };
    const monto = aNumero(editInv.amountAwg);
    if (!isNaN(monto) && monto > 0) body.amountAwg = monto;

    const r = await authFetch(`/invoices/${editInv.id}`,{method:'PATCH',body:JSON.stringify(body)});
    setEditBusy(false);
    if (r.ok) {
      const upd = await r.json();
      setList(prev=>prev.map(x=>x.id===upd.id?upd:x));
      setEditInv(null);
    } else {
      const e = await r.json().catch(()=>({}));
      alert(e.error || 'No se pudo guardar la factura.');
    }
  };

  // Corregir el destino sin tener que borrar y volver a fotografiar
  const cambiarDestino = async (inv, nuevo) => {
    const r = await authFetch(`/invoices/${inv.id}`,{method:'PATCH',body:JSON.stringify({destino:nuevo})});
    if (r.ok) {
      const upd = await r.json();
      setList(prev=>prev.map(x=>x.id===inv.id?upd:x));
    } else alert('No se pudo cambiar el destino.');
  };

  const fmtFecha = iso => {
    try { return new Date(iso).toLocaleDateString('es-VE',{day:'numeric',month:'short',year:'numeric'}); }
    catch { return String(iso).slice(0,10); }
  };

  // Archivo mensual para entregar a la administración correspondiente.
  // Genera un PDF REAL en el navegador (jsPDF): página 1 con la tabla y el total,
  // y después un comprobante por página. En celular se abre el menú Compartir
  // (Guardar en Archivos, WhatsApp, correo...); en computadora se descarga.
  const esMovil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1);

  // Imagen → JPEG en base64 + medidas (sirve para fotos y para páginas de PDF de Cloudinary)
  const cargarImagen = async url => {
    try {
      let src = url;
      if (!String(url).startsWith('data:')) {
        const fuente = String(url).includes('/upload/') && !String(url).includes('/upload/pg_')
          ? String(url).replace('/upload/', '/upload/f_jpg,w_1400,q_auto/') : url;
        const blob = await (await fetch(fuente)).blob();
        src = await new Promise(res=>{ const rd=new FileReader(); rd.onload=()=>res(rd.result); rd.readAsDataURL(blob); });
      }
      const img = await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=src; });
      const max = 1400, k = Math.min(1, max/Math.max(img.width,img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width*k); c.height = Math.round(img.height*k);
      const ctx = c.getContext('2d'); ctx.fillStyle='#fff'; ctx.fillRect(0,0,c.width,c.height);
      ctx.drawImage(img,0,0,c.width,c.height);
      return { data: c.toDataURL('image/jpeg',0.82), w: c.width, h: c.height };
    } catch { return null; }
  };

  const descargarMes = async (mesKey, dest, facturas, esSeleccion = false) => {
    setDlBusy(mesKey+dest);
    try {
      const { jsPDF } = await import('jspdf');
      const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
      const [yy,mm] = mesKey.split('-');
      const mesLabel = `${MESES[parseInt(mm,10)-1]} ${yy}`;
      const destTxt  = destLabel(dest);
      const totalAwg = facturas.reduce((s,f)=>s+(Number(f.amountAwg)||0),0);

      // Un PDF de 3 páginas aporta 3 imágenes: la administración recibe la factura completa
      const paginasDe = inv => inv.fileType==='pdf'
        ? Array.from({length: Math.max(1, inv.pageCount||1)}, (_,i)=>pdfPagina(inv.photoUrl, i+1, 1200))
        : [inv.photoUrl];
      const conFoto = await Promise.all(facturas.map(async f=>({
        ...f, imgs: (await Promise.all(paginasDe(f).map(cargarImagen))).filter(Boolean),
      })));

      const doc = new jsPDF({ unit:'mm', format:'a4' });
      const W = 210, H = 297, M = 14;
      const ORO = [201,150,58], MARRON = [139,115,85], TINTA = [26,18,8], LINEA = [228,217,200];
      const generado = new Date().toLocaleDateString('es-VE',{day:'2-digit',month:'long',year:'numeric'});
      const pie = () => {
        doc.setDrawColor(...LINEA); doc.line(M, H-12, W-M, H-12);
        doc.setFont('helvetica','normal'); doc.setFontSize(7.5); doc.setTextColor(...MARRON);
        doc.text('Porta Al Sole Condos · Aruba', M, H-7.5);
        doc.text(`Generado el ${generado} · pág. ${doc.getNumberOfPages()}`, W-M, H-7.5, { align:'right' });
      };

      // ── Página 1: encabezado + tabla ──
      let y = M + 2;
      doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(...MARRON);
      doc.text('PORTA AL SOLE · RENDICIÓN DE FACTURAS', M, y); y += 8;
      doc.setFontSize(19); doc.setTextColor(...TINTA);
      doc.text(`${destTxt} — ${mesLabel}${esSeleccion?' (selección)':''}`, M, y); y += 6;
      doc.setFont('helvetica','normal'); doc.setFontSize(9.5); doc.setTextColor(...MARRON);
      doc.text(`${facturas.length} factura${facturas.length!==1?'s':''} · Total ${fmtAwg(totalAwg)} (${fmtUsd(totalAwg)})`, M, y); y += 8;

      const col = { n:M, prov:M+8, det:M+50, fecha:M+112, awg:W-M-22, usd:W-M };
      const encabezado = () => {
        doc.setFillColor(247,242,235); doc.rect(M, y-4.5, W-2*M, 7, 'F');
        doc.setDrawColor(...ORO); doc.setLineWidth(0.5); doc.line(M, y+2.5, W-M, y+2.5); doc.setLineWidth(0.2);
        doc.setFont('helvetica','bold'); doc.setFontSize(7.5); doc.setTextColor(...MARRON);
        doc.text('#', col.n, y); doc.text('PROVEEDOR', col.prov, y); doc.text('DETALLE', col.det, y); doc.text('FECHA', col.fecha, y);
        doc.text('MONTO ƒ', col.awg, y, {align:'right'}); doc.text('USD', col.usd, y, {align:'right'});
        y += 7;
      };
      encabezado();
      conFoto.forEach((f,i)=>{
        doc.setFont('helvetica','normal'); doc.setFontSize(8.5);
        const prov = doc.splitTextToSize(f.vendor||'(sin proveedor)', 40);
        const det  = doc.splitTextToSize(f.notes||'', 60);
        const alto = Math.max(prov.length, det.length, 1) * 3.8 + 2.5;
        if (y + alto > H - 22) { pie(); doc.addPage(); y = M + 6; encabezado(); }
        doc.setTextColor(...MARRON); doc.text(String(i+1), col.n, y);
        doc.setTextColor(...TINTA); doc.setFont('helvetica','bold'); doc.text(prov, col.prov, y);
        doc.setFont('helvetica','normal'); doc.setTextColor(90,74,53); doc.text(det, col.det, y);
        doc.setTextColor(...MARRON); doc.text(fmtFecha(f.createdAt), col.fecha, y);
        doc.setTextColor(...TINTA); doc.setFont('helvetica','bold');
        doc.text(f.amountAwg!=null?fmtAwg(f.amountAwg):'—', col.awg, y, {align:'right'});
        doc.setFont('helvetica','normal'); doc.setTextColor(...MARRON);
        doc.text(f.amountAwg!=null?fmtUsd(f.amountAwg):'', col.usd, y, {align:'right'});
        y += alto - 2.5; doc.setDrawColor(240,232,218); doc.line(M, y-1, W-M, y-1); y += 3.5;
      });
      if (y + 10 > H - 22) { pie(); doc.addPage(); y = M + 6; }
      doc.setFillColor(251,246,236); doc.rect(M, y-4.5, W-2*M, 8, 'F');
      doc.setFont('helvetica','bold'); doc.setFontSize(9.5); doc.setTextColor(...ORO);
      doc.text('TOTAL', col.n, y+0.5); doc.text(fmtAwg(totalAwg), col.awg, y+0.5, {align:'right'}); doc.text(fmtUsd(totalAwg), col.usd, y+0.5, {align:'right'});
      pie();

      // ── Comprobantes: una imagen por página ──
      conFoto.forEach((f,i)=>{
        const total = f.imgs.length;
        (total ? f.imgs : [null]).forEach((img,j)=>{
          doc.addPage(); let yy2 = M + 4;
          doc.setFont('helvetica','bold'); doc.setFontSize(9); doc.setTextColor(...ORO); doc.text(`#${i+1}`, M, yy2);
          doc.setFontSize(13); doc.setTextColor(...TINTA); doc.text(doc.splitTextToSize(f.vendor||'(sin proveedor)', 120)[0], M+10, yy2);
          if (f.amountAwg!=null) doc.text(fmtAwg(f.amountAwg), W-M, yy2, {align:'right'});
          yy2 += 5.5;
          doc.setFont('helvetica','normal'); doc.setFontSize(8.5); doc.setTextColor(90,74,53);
          const sub = [f.notes, fmtFecha(f.createdAt), total>1?`Página ${j+1} de ${total}`:''].filter(Boolean).join(' · ');
          const lineas = doc.splitTextToSize(sub, W-2*M).slice(0,3); doc.text(lineas, M, yy2); yy2 += lineas.length*3.8 + 3;
          if (img) {
            const maxW = W-2*M, maxH = H-14-yy2-4;
            const k = Math.min(maxW/img.w, maxH/img.h);
            const w = img.w*k, h = img.h*k;
            doc.addImage(img.data, 'JPEG', M + (maxW-w)/2, yy2, w, h, undefined, 'FAST');
          } else {
            doc.setTextColor(184,50,50); doc.text(doc.splitTextToSize(`No se pudo incluir el archivo. Ver: ${f.photoUrl}`, W-2*M), M, yy2+4);
          }
          pie();
        });
      });

      const nombre = `facturas-${dest}-${mesKey}${esSeleccion?'-seleccion':''}.pdf`;
      const blob = doc.output('blob');
      const file = new File([blob], nombre, { type:'application/pdf' });
      if (esMovil) {
        // En celular: botón "Compartir / Guardar" (el menú Compartir necesita un toque directo del usuario)
        setPdfListo({ file, url: URL.createObjectURL(blob), nombre });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = nombre; a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href), 60000);
      }
      // Limpiar la selección de las facturas que se acaban de descargar
      if (esSeleccion) setSel(prev => { const n = {...prev}; facturas.forEach(f => delete n[f.id]); return n; });
    } catch (e) {
      alert('No se pudo generar el PDF: ' + (e?.message || e));
    } finally {
      setDlBusy('');
    }
  };

  const compartirPdf = async () => {
    const p = pdfListo; if (!p) return;
    try {
      if (navigator.canShare && navigator.canShare({ files:[p.file] })) {
        await navigator.share({ files:[p.file], title: p.nombre });
        setPdfListo(null); return;
      }
    } catch (e) { if (e?.name === 'AbortError') return; }
    // Si el celular no permite compartir archivos: abrir el PDF (desde ahí se guarda o comparte)
    window.open(p.url, '_blank');
  };

  const fmtAwg = n => 'ƒ'+Number(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  const fmtUsd = n => '$'+(Number(n)/AWG_USD).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});

  const montoNum = aNumero(amount);
  const puedeGuardar = !!photo && !!vendor.trim() && !!destino && !busy;
  const faltante = !vendor.trim() ? 'Falta el proveedor' : !destino ? 'Elegí si es de MBL o del Condominio' : '';

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      <div className="header">
        <div className="header-title">Facturas</div>
        <div style={{fontSize:11,color:'rgba(255,255,255,.32)'}}>
          {Array.isArray(list) ? `${list.length} cargada${list.length!==1?'s':''}` : ''}
        </div>
      </div>

      <div className="page">
        <div style={{padding:'12px 13px 84px',display:'flex',flexDirection:'column',gap:14}}>

          {list===false&&(
            <div style={{background:'rgba(201,150,58,.06)',border:'1px dashed rgba(201,150,58,.3)',borderRadius:10,padding:'12px 14px',fontSize:11,color:'var(--muted)',lineHeight:1.5}}>
              ⚙️ Las facturas requieren actualizar el backend (tabla <code>invoices</code> + endpoints).
            </div>
          )}

          {/* ── Carga ── */}
          {list!==false&&(
            <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:12,padding:'14px'}}>
              {!photo?(
                <>
                  <div style={{display:'flex',gap:9}}>
                    {/* capture="environment" abre la cámara trasera directamente */}
                    <label style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:7,
                      padding:'22px 10px',borderRadius:12,border:'2px dashed var(--gold)',cursor:'pointer',background:'rgba(201,150,58,.06)'}}>
                      <span style={{fontSize:30,lineHeight:1}}>📷</span>
                      <span style={{fontSize:13,fontWeight:800,color:'var(--gold)',textAlign:'center'}}>Tomar foto</span>
                      <input type="file" accept="image/*" capture="environment" style={{display:'none'}}
                        onChange={e=>{ tomarFoto(e.target.files[0]); e.target.value=''; }}/>
                    </label>

                    {/* Sin capture: abre la galería o el explorador de archivos */}
                    <label style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:7,
                      padding:'22px 10px',borderRadius:12,border:'2px dashed var(--border)',cursor:'pointer',background:'var(--bg)'}}>
                      <span style={{fontSize:30,lineHeight:1}}>📎</span>
                      <span style={{fontSize:13,fontWeight:800,color:'var(--muted)',textAlign:'center'}}>PDF o imagen</span>
                      <input type="file" accept="image/*,application/pdf,.pdf" style={{display:'none'}}
                        onChange={e=>{ tomarFoto(e.target.files[0]); e.target.value=''; }}/>
                    </label>
                  </div>
                  <div style={{fontSize:10,color:'var(--muted)',textAlign:'center',marginTop:9,lineHeight:1.5}}>
                    La mayoría de las facturas llegan en PDF: usá «PDF o imagen». La cámara es para los recibos de papel.
                  </div>
                  {err&&(
                    <div style={{background:'var(--urgent-bg)',border:'1px solid var(--urgent)',borderRadius:9,
                      padding:'9px 11px',fontSize:11,color:'var(--urgent)',fontWeight:600,marginTop:9}}>
                      {err}
                    </div>
                  )}
                </>
              ):(
                <>
                  <div style={{position:'relative',marginBottom:12}}>
                    {fileType==='pdf'?(
                      <div style={{display:'flex',alignItems:'center',gap:12,padding:'18px 14px',borderRadius:10,
                        background:'var(--bg)',border:'1px solid var(--border)'}}>
                        <span style={{fontSize:32,lineHeight:1,flexShrink:0}}>📕</span>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontSize:13,fontWeight:800,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{fileName}</div>
                          <div style={{fontSize:10,color:'var(--muted)',marginTop:2}}>PDF listo para subir · se conserva completo</div>
                        </div>
                      </div>
                    ):(
                      <img src={photo} alt="Factura" onClick={()=>setLightbox(photo)}
                        style={{width:'100%',maxHeight:220,objectFit:'contain',borderRadius:10,background:'var(--bg)',cursor:'zoom-in',display:'block'}}/>
                    )}
                    <button onClick={()=>{setPhoto(null);setFileType('image');setFileName('');}} disabled={busy}
                      style={{position:'absolute',top:6,right:6,width:28,height:28,borderRadius:'50%',background:'rgba(0,0,0,.65)',
                        border:'none',color:'#fff',fontSize:16,cursor:'pointer',display:'flex',alignItems:'center',justifyContent:'center'}}>×</button>
                  </div>

                  <div style={{display:'flex',flexDirection:'column',gap:9}}>
                    <div>
                      <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Proveedor</div>
                      <input className="minp" value={vendor} onChange={e=>setVendor(e.target.value)}
                        placeholder="Ej: Kooyman, Ferretería..." autoCapitalize="words"/>
                    </div>

                    <div>
                      <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>¿A quién se entrega?</div>
                      <div style={{display:'flex',gap:8}}>
                        {DESTINOS.map(d=>{
                          const on = destino===d.id;
                          return (
                            <button key={d.id} onClick={()=>setDestino(d.id)} disabled={busy}
                              style={{flex:1,padding:'12px 8px',borderRadius:10,cursor:'pointer',
                                border:`2px solid ${on?d.color:'var(--border)'}`,
                                background:on?`${d.color}1f`:'var(--bg)',
                                color:on?d.color:'var(--muted)',
                                fontSize:14,fontWeight:800}}>
                              {on?'✓ ':''}{d.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Monto en florines (ƒ)</div>
                      <input className="minp" type="text" inputMode="decimal" value={amount}
                        onChange={e=>setAmount(soloDecimal(e.target.value))} placeholder="0.00"/>
                      {!isNaN(montoNum)&&montoNum>0&&(
                        <div style={{fontSize:10,color:'var(--muted)',marginTop:3}}>
                          equivale a <strong style={{color:'var(--gold)'}}>{fmtUsd(montoNum)}</strong> · tasa {AWG_USD}
                        </div>
                      )}
                    </div>

                    <div>
                      <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Notas (opcional)</div>
                      <input className="minp" value={notes} onChange={e=>setNotes(e.target.value)}
                        placeholder="Ej: repuestos A/C para PAS 12"/>
                    </div>

                    {err&&(
                      <div style={{background:'var(--urgent-bg)',border:'1px solid var(--urgent)',borderRadius:9,padding:'9px 11px',fontSize:11,color:'var(--urgent)',fontWeight:600}}>
                        {err}
                      </div>
                    )}

                    <button onClick={guardar} disabled={!puedeGuardar}
                      style={{background:puedeGuardar?'var(--gold)':'var(--border)',color:puedeGuardar?'#1a1208':'var(--muted)',
                        border:'none',borderRadius:10,padding:'13px',fontSize:14,fontWeight:800,cursor:puedeGuardar?'pointer':'default'}}>
                      {busy?'Guardando...':'Guardar factura'}
                    </button>
                    {faltante&&<div style={{fontSize:10,color:'var(--muted)',textAlign:'center'}}>{faltante}</div>}
                  </div>
                </>
              )}
            </div>
          )}

          {okMsg&&(
            <div style={{background:'rgba(45,110,78,.1)',border:'1px solid rgba(45,110,78,.3)',borderRadius:10,
              padding:'10px 13px',fontSize:12,fontWeight:700,color:'var(--done)',display:'flex',alignItems:'center',gap:8}}>
              ✓ {okMsg}
            </div>
          )}

          {/* ── Listado ── */}
          {list===null?<div className="spinner"/>:Array.isArray(list)&&(
            list.length===0?(
              <div className="empty" style={{padding:'22px 0'}}>
                <div style={{fontSize:30,marginBottom:8}}>🧾</div>
                <div className="empty-t">Sin facturas</div>
                <div className="empty-s">Las que cargues van a aparecer acá.</div>
              </div>
            ):(()=>{
              const visibles = filtro==='all' ? list : list.filter(x=>x.destino===filtro);

              // Agrupar por mes y, dentro de cada mes, por destino: así cada
              // descarga es exactamente el paquete que va a una administración.
              const meses = {};
              visibles.forEach(f=>{
                const mk = String(f.createdAt).slice(0,7); // YYYY-MM
                const dk = f.destino || 'sin';
                if (!meses[mk]) meses[mk] = {};
                if (!meses[mk][dk]) meses[mk][dk] = [];
                meses[mk][dk].push(f);
              });
              const mesKeys = Object.keys(meses).sort((a,b)=>b.localeCompare(a));
              const MESES_F = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
              const mesLabel = mk => { const [y,m]=mk.split('-'); return `${MESES_F[parseInt(m,10)-1]} ${y}`; };

              return (
                <div>
                  {/* Filtro por destino */}
                  <div style={{display:'flex',gap:6,marginBottom:12}}>
                    {[{id:'all',label:'Todas',color:'var(--gold)'},...DESTINOS].map(f=>{
                      const on = filtro===f.id;
                      const n = f.id==='all' ? list.length : list.filter(x=>x.destino===f.id).length;
                      return (
                        <button key={f.id} onClick={()=>setFiltro(f.id)}
                          style={{flex:1,padding:'7px 6px',borderRadius:8,cursor:'pointer',fontSize:11,fontWeight:800,
                            border:`1.5px solid ${on?f.color:'var(--border)'}`,
                            background:on?`${f.color}1a`:'transparent',
                            color:on?f.color:'var(--muted)'}}>
                          {f.label} <span style={{fontWeight:400,opacity:.7}}>{n}</span>
                        </button>
                      );
                    })}
                  </div>

                  {visibles.length===0&&(
                    <div style={{fontSize:11,color:'var(--muted)',textAlign:'center',padding:'14px 0'}}>
                      No hay facturas de {destLabel(filtro)}.
                    </div>
                  )}

                  <div style={{display:'flex',flexDirection:'column',gap:14}}>
                    {mesKeys.map(mk=>(
                      <div key={mk}>
                        <div className="dash-section-title" style={{marginBottom:7}}>{mesLabel(mk)}</div>

                        {Object.keys(meses[mk]).sort().map(dk=>{
                          const grupo = meses[mk][dk];
                          const total = grupo.reduce((s,f)=>s+(Number(f.amountAwg)||0),0);
                          const col = destColor(dk==='sin'?null:dk);
                          const bajando = dlBusy===mk+dk;
                          const elegidas = grupo.filter(f=>sel[f.id]);
                          return (
                            <div key={dk} style={{marginBottom:10}}>
                              <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:6,flexWrap:'wrap'}}>
                                <span style={{fontSize:11,fontWeight:800,color:col,background:`${col}1a`,
                                  border:`1px solid ${col}44`,borderRadius:7,padding:'3px 9px'}}>
                                  {destLabel(dk==='sin'?null:dk)}
                                </span>
                                <span style={{fontSize:10,color:'var(--muted)'}}>
                                  {grupo.length} · {fmtAwg(total)}
                                </span>
                                <span style={{flex:1}}/>
                                {dk!=='sin'&&elegidas.length>0&&(
                                  <button onClick={()=>setSel(prev=>{ const n={...prev}; grupo.forEach(f=>delete n[f.id]); return n; })}
                                    style={{background:'none',border:'none',color:'var(--muted)',fontSize:10,cursor:'pointer',textDecoration:'underline',padding:'0 2px',flexShrink:0}}>
                                    Quitar selección
                                  </button>
                                )}
                                {dk!=='sin'&&(
                                  <button onClick={()=>elegidas.length ? descargarMes(mk, dk, elegidas, true) : descargarMes(mk, dk, grupo)} disabled={!!dlBusy}
                                    style={{background:elegidas.length?'var(--gold)':'var(--bg)',color:elegidas.length?'#1a1208':'var(--gold)',border:'1px solid var(--gold)',
                                      borderRadius:8,padding:'5px 11px',fontSize:10,fontWeight:800,
                                      cursor:dlBusy?'default':'pointer',flexShrink:0}}>
                                    {bajando?'Preparando...':elegidas.length?`⬇ Descargar (${elegidas.length})`:'⬇ Descargar todas'}
                                  </button>
                                )}
                              </div>

                              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(260px,1fr))',gap:8}}>
                                {grupo.map(inv=>(
                                  <div key={inv.id} style={{display:'flex',gap:10,alignItems:'flex-start',background:'var(--surface)',
                                    border:'1px solid var(--border)',borderLeft:`3px solid ${destColor(inv.destino)}`,
                                    borderRadius:12,padding:'9px 11px',
                                    ...(sel[inv.id]?{background:'var(--gold-dim)',borderColor:'var(--gold)'}:{})}}>
                                    {dk!=='sin'&&(
                                      <button onClick={e=>{e.stopPropagation();setSel(prev=>{ const n={...prev}; if(n[inv.id]) delete n[inv.id]; else n[inv.id]=true; return n; });}}
                                        title={sel[inv.id]?'Quitar de la descarga':'Elegir para descargar'} aria-label="Seleccionar factura"
                                        style={{width:22,height:22,flexShrink:0,alignSelf:'center',borderRadius:6,cursor:'pointer',padding:0,
                                          border:`1.5px solid ${sel[inv.id]?'var(--gold)':'var(--border)'}`,
                                          background:sel[inv.id]?'var(--gold)':'transparent',color:'#1a1208',
                                          fontSize:13,fontWeight:900,lineHeight:'19px'}}>
                                        {sel[inv.id]?'✓':''}
                                      </button>
                                    )}
                                    <div onClick={()=>inv.fileType==='pdf'
                                            ? window.open(inv.photoUrl,'_blank')
                                            : setLightbox(inv.photoUrl)}
                                      style={{position:'relative',width:52,height:52,flexShrink:0,cursor:'pointer'}}>
                                      <img src={miniatura(inv)} alt="" loading="lazy"
                                        style={{width:52,height:52,borderRadius:9,objectFit:'cover',border:'1px solid var(--border)',display:'block',background:'var(--bg)'}}/>
                                      {inv.fileType==='pdf'&&(
                                        <span style={{position:'absolute',bottom:-3,right:-3,fontSize:7.5,fontWeight:800,
                                          background:'var(--urgent)',color:'#fff',borderRadius:4,padding:'1px 4px',letterSpacing:.3}}>
                                          PDF{inv.pageCount>1?` ${inv.pageCount}p`:''}
                                        </span>
                                      )}
                                    </div>
                                    <div style={{flex:1,minWidth:0,cursor:'pointer'}}
                                      onClick={()=>setEditInv({...inv})} title="Tocar para editar">
                                      <div style={{fontSize:12,fontWeight:700,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                                        {inv.vendor||'(sin proveedor)'} <span style={{fontSize:10,color:'var(--muted)',fontWeight:400}}>✎</span>
                                      </div>
                                      {inv.amountAwg!=null&&(
                                        <div style={{fontSize:12,fontWeight:800,color:'var(--gold)',marginTop:1}}>
                                          {fmtAwg(inv.amountAwg)} <span style={{fontSize:9,fontWeight:400,color:'var(--muted)'}}>· {fmtUsd(inv.amountAwg)}</span>
                                        </div>
                                      )}
                                      {inv.notes&&<div style={{fontSize:10,color:'var(--muted)',marginTop:2,overflow:'hidden',display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical'}}>{inv.notes}</div>}
                                      <div style={{fontSize:9,color:'var(--muted)',marginTop:3}}>
                                        {fmtFecha(inv.createdAt)}{isAdmin&&inv.uploadedBy?` · ${inv.uploadedBy}`:''}
                                      </div>
                                      {/* Corregir el destino sin volver a fotografiar */}
                                      <div style={{display:'flex',gap:4,marginTop:5}}>
                                        {DESTINOS.map(d=>(
                                          <button key={d.id} onClick={e=>{e.stopPropagation();cambiarDestino(inv,d.id);}}
                                            disabled={inv.destino===d.id}
                                            style={{fontSize:8.5,fontWeight:800,padding:'2px 7px',borderRadius:5,
                                              cursor:inv.destino===d.id?'default':'pointer',
                                              border:`1px solid ${inv.destino===d.id?d.color:'var(--border)'}`,
                                              background:inv.destino===d.id?`${d.color}1a`:'transparent',
                                              color:inv.destino===d.id?d.color:'var(--muted)'}}>
                                            {d.label}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                    <button onClick={()=>borrar(inv)} title="Borrar"
                                      style={{background:'none',border:'none',color:'var(--muted)',cursor:'pointer',fontSize:15,padding:'2px 4px',flexShrink:0}}>×</button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>

      {/* ── PDF listo (celular): compartir / guardar con un toque ── */}
      {pdfListo&&(
        <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&setPdfListo(null)}>
          <div style={{background:'var(--surface)',borderRadius:14,padding:'20px 18px',maxWidth:340,width:'90%',textAlign:'center'}}>
            <div style={{fontSize:34,marginBottom:6}}>📄</div>
            <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)',marginBottom:4}}>PDF listo</div>
            <div style={{fontSize:11,color:'var(--muted)',marginBottom:14,wordBreak:'break-all'}}>{pdfListo.nombre}</div>
            <button onClick={compartirPdf}
              style={{width:'100%',padding:12,border:'none',borderRadius:10,background:'var(--gold)',color:'#1a1208',fontWeight:800,fontSize:14,cursor:'pointer',marginBottom:8}}>
              Compartir / Guardar
            </button>
            <button onClick={()=>window.open(pdfListo.url,'_blank')}
              style={{width:'100%',padding:10,borderRadius:10,background:'transparent',border:'1px solid var(--border)',color:'var(--text)',fontSize:13,cursor:'pointer',marginBottom:8}}>
              Ver PDF
            </button>
            <button onClick={()=>setPdfListo(null)}
              style={{background:'none',border:'none',color:'var(--muted)',fontSize:12,cursor:'pointer'}}>Cerrar</button>
          </div>
        </div>
      )}

      {/* ── Editar factura ── */}
      {editInv&&(
        <div className="overlay" style={{alignItems:'center'}} onClick={e=>e.target===e.currentTarget&&!editBusy&&setEditInv(null)}>
          <div style={{background:'var(--surface)',borderRadius:14,padding:'18px 16px',maxWidth:380,width:'93%',maxHeight:'88vh',overflowY:'auto'}} className="hide-scroll">
            <div style={{fontSize:16,fontWeight:700,fontFamily:'var(--serif)',marginBottom:12}}>Editar factura</div>

            <div style={{display:'flex',gap:10,alignItems:'center',marginBottom:12}}>
              <img src={miniatura(editInv)} alt=""
                onClick={()=>editInv.fileType==='pdf'?window.open(editInv.photoUrl,'_blank'):setLightbox(editInv.photoUrl)}
                style={{width:56,height:56,borderRadius:9,objectFit:'cover',border:'1px solid var(--border)',cursor:'zoom-in',flexShrink:0,background:'var(--bg)'}}/>
              <div style={{fontSize:10,color:'var(--muted)',lineHeight:1.5}}>
                {editInv.fileType==='pdf'?`PDF${editInv.pageCount>1?` · ${editInv.pageCount} páginas`:''}`:'Imagen'} · {fmtFecha(editInv.createdAt)}
                <br/>Para cambiar el archivo hay que borrar la factura y subirla de nuevo.
              </div>
            </div>

            <div style={{display:'flex',flexDirection:'column',gap:9}}>
              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Proveedor</div>
                <input className="minp" value={editInv.vendor||''} disabled={editBusy}
                  onChange={e=>setEditInv(p=>({...p,vendor:e.target.value}))}/>
              </div>

              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>¿A quién se entrega?</div>
                <div style={{display:'flex',gap:8}}>
                  {DESTINOS.map(d=>{
                    const on = editInv.destino===d.id;
                    return (
                      <button key={d.id} onClick={()=>setEditInv(p=>({...p,destino:d.id}))} disabled={editBusy}
                        style={{flex:1,padding:'10px 8px',borderRadius:10,cursor:'pointer',fontSize:13,fontWeight:800,
                          border:`2px solid ${on?d.color:'var(--border)'}`,
                          background:on?`${d.color}1f`:'var(--bg)',
                          color:on?d.color:'var(--muted)'}}>
                        {on?'✓ ':''}{d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Monto en florines (ƒ)</div>
                <input className="minp" type="text" inputMode="decimal" disabled={editBusy}
                  value={editInv.amountAwg ?? ''} onChange={e=>setEditInv(p=>({...p,amountAwg:soloDecimal(e.target.value)}))} placeholder="0.00"/>
                {(()=>{ const m=aNumero(editInv.amountAwg);
                  return !isNaN(m)&&m>0 ? (
                    <div style={{fontSize:10,color:'var(--muted)',marginTop:3}}>
                      equivale a <strong style={{color:'var(--gold)'}}>{fmtUsd(m)}</strong> · tasa {AWG_USD}
                    </div>
                  ) : null; })()}
              </div>

              <div>
                <div style={{fontSize:9,color:'var(--muted)',fontWeight:800,textTransform:'uppercase',letterSpacing:1,marginBottom:4}}>Notas</div>
                <input className="minp" value={editInv.notes||''} disabled={editBusy}
                  onChange={e=>setEditInv(p=>({...p,notes:e.target.value}))} placeholder="Ej: repuestos A/C para PAS 12"/>
              </div>

              <div style={{display:'flex',gap:8,marginTop:4}}>
                <button onClick={()=>setEditInv(null)} disabled={editBusy}
                  style={{flex:1,background:'var(--bg)',color:'var(--muted)',border:'1px solid var(--border)',borderRadius:9,padding:'11px',fontWeight:700,fontSize:13,cursor:'pointer'}}>Cancelar</button>
                <button onClick={guardarEdicion} disabled={editBusy||!String(editInv.vendor||'').trim()}
                  style={{flex:2,background:String(editInv.vendor||'').trim()?'var(--gold)':'var(--border)',color:'#1a1208',border:'none',borderRadius:9,padding:'11px',fontWeight:800,fontSize:13,cursor:'pointer'}}>
                  {editBusy?'Guardando...':'Guardar cambios'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {lightbox&&(
        <div onClick={()=>setLightbox(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,.93)',zIndex:200,
          display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <img src={lightbox} style={{maxWidth:'100%',maxHeight:'90vh',borderRadius:12,objectFit:'contain'}}/>
          <button onClick={()=>setLightbox(null)} style={{position:'absolute',top:16,right:16,background:'rgba(255,255,255,.1)',
            border:'1px solid rgba(255,255,255,.15)',color:'#fff',width:36,height:36,borderRadius:50,fontSize:20,cursor:'pointer',
            display:'flex',alignItems:'center',justifyContent:'center'}}>×</button>
        </div>
      )}
    </div>
  );
}

/* FINDINGS SCREEN — hallazgos sobre el mantenimiento de Bocobay */
// Registro separado de las tareas: una tarea es algo que hace Ricardo, un
// hallazgo es algo que debe resolver Bocobay. Ciclos de vida distintos.
function FindingsScreen() {
  const { user, authFetch } = useAuth();
  const isAdmin = user?.username === 'admin';

  const SEV = [
    {id:'leve',   label:'Leve',   color:'#2d6e4e'},
    {id:'normal', label:'Normal', color:'#c9963a'},
    {id:'grave',  label:'Grave',  color:'#b83232'},
  ];
  const EST = [
    {id:'pendiente', label:'Pendiente', color:'#b83232'},
    {id:'reclamado', label:'Reclamado', color:'#c9963a'},
    {id:'resuelto',  label:'Resuelto',  color:'#2d6e4e'},
  ];
  const CATS_UNIDAD = ['limpieza','plomería','electricidad','aires','mobiliario','pintura','electrodomésticos','otro'];
  const CATS_SERVICIO = [
    {id:'personal_ausente', label:'Personal ausente'},
    {id:'sin_respuesta',    label:'No responden / sin comunicación'},
    {id:'queja_huesped',    label:'Queja de huésped'},
    {id:'limpieza_checkin', label:'Limpieza o check-in mal hecho'},
    {id:'otro',             label:'Otro'},
  ];
  const catLabel = h => h.kind==='servicio'
    ? (CATS_SERVICIO.find(c=>c.id===h.category)?.label || h.category || 'otro')
    : (h.category || 'otro');
  // Los problemas de servicio no pertenecen a una unidad
  const dondeLabel = h => h.kind==='servicio'
    ? (h.unitId ? `Servicio · ${uname(h.unitId)}` : 'Servicio general')
    : uname(h.unitId);
  const sevOf = x => SEV.find(s=>s.id===x) || SEV[1];
  const estOf = x => EST.find(e=>e.id===x) || EST[0];

  const hoy = () => new Date().toISOString().slice(0,10);
  const [list,   setList]   = useState(null);   // null cargando · false backend viejo
  const [form,   setForm]   = useState(null);   // hallazgo en alta/edición
  const [busy,   setBusy]   = useState(false);
  const [paso,   setPaso]   = useState('');
  const [err,    setErr]    = useState('');
  const [filtro, setFiltro] = useState('abiertos'); // abiertos | todos | pendiente | reclamado | resuelto
  const [unidadF,setUnidadF]= useState('all');
  const [lightbox,setLightbox]=useState(null);
  const [repBusy,setRepBusy]= useState(false);

  const load = useCallback(async () => {
    try {
      const r = await authFetch('/findings');
      if (r.status===404) { setList(false); return; }
      setList(r.ok ? await r.json() : []);
    } catch { setList([]); }
  }, [authFetch]);
  useEffect(()=>{ load(); },[load]);

  const nuevo = (kind='unidad') => setForm({
    kind, unitId: kind==='servicio' ? '' : 1, guest:'', detectedTime:'',
    title:'', description:'',
    category: kind==='servicio' ? 'personal_ausente' : 'limpieza',
    severity:'normal', detectedAt:hoy(), fotos:[] });

  const agregarFoto = async (file) => {
    if (!file) return;
    const data = await compressImage(file, 1400, 0.82);
    if (data) setForm(p=>({...p, fotos:[...(p.fotos||[]), data]}));
  };

  const guardar = async () => {
    if (!form || !String(form.title).trim()) return;
    setBusy(true); setErr('');
    try {
      if (form.id) {
        setPaso('Guardando...');
        const r = await authFetch(`/findings/${form.id}`,{method:'PATCH',body:JSON.stringify({
          kind: form.kind||'unidad',
          unitId: form.unitId ? Number(form.unitId) : null,
          guest: String(form.guest||''), detectedTime: String(form.detectedTime||''),
          title:String(form.title).trim(),
          description:String(form.description||''), category:form.category,
          severity:form.severity, detectedAt:form.detectedAt,
        })});
        if (!r.ok) throw new Error((await r.json().catch(()=>({}))).error || 'No se pudo guardar');
        const upd = await r.json();
        // Fotos nuevas agregadas durante la edición
        let actual = upd;
        for (let i=0;i<(form.fotos||[]).length;i++){
          setPaso(`Subiendo foto ${i+1} de ${form.fotos.length}...`);
          const rf = await authFetch(`/findings/${form.id}/photo`,{method:'POST',body:JSON.stringify({data:form.fotos[i]})});
          if (rf.ok) actual = await rf.json();
        }
        setList(prev=>prev.map(x=>x.id===actual.id?actual:x));
      } else {
        setPaso((form.fotos||[]).length?'Subiendo fotos...':'Guardando...');
        const r = await authFetch('/findings',{method:'POST',body:JSON.stringify({
          kind: form.kind||'unidad',
          unitId: form.unitId ? Number(form.unitId) : null,
          guest: String(form.guest||''), detectedTime: String(form.detectedTime||''),
          title:String(form.title).trim(),
          description:String(form.description||''), category:form.category,
          severity:form.severity, detectedAt:form.detectedAt, photos:form.fotos||[],
        })});
        if (!r.ok) throw new Error((await r.json().catch(()=>({}))).error || 'No se pudo guardar');
        const creado = await r.json();
        setList(prev=>[creado, ...(Array.isArray(prev)?prev:[])]);
      }
      setForm(null);
    } catch(e) { setErr(e.message || 'No se pudo conectar'); }
    setBusy(false); setPaso('');
  };

  const cambiarEstado = async (h, estado) => {
    const r = await authFetch(`/findings/${h.id}`,{method:'PATCH',body:JSON.stringify({status:estado})});
    if (r.ok) { const upd = await r.json(); setList(prev=>prev.map(x=>x.id===upd.id?upd:x)); }
    else alert('No se pudo cambiar el estado.');
  };

  const borrar = async (h) => {
    if (!confirm(`¿Borrar el hallazgo "${h.title}"?`)) return;
    const r = await authFetch(`/findings/${h.id}`,{method:'DELETE'});
    if (r.ok || r.status===204) setList(prev=>prev.filter(x=>x.id!==h.id));
    else alert('No se pudo borrar.');
  };

  const fmtD = d => { try { return new Date(d+'T12:00:00').toLocaleDateString('es-VE',{day:'numeric',month:'short',year:'numeric'}); } catch(e){ return String(d||''); } };
  const diasDesde = d => { const t=new Date(d+'T12:00:00').getTime(); if(!isFinite(t)) return null; return Math.floor((Date.now()-t)/86400000); };
  const mesesDesde = d => { const n=diasDesde(d); return n==null?null:Math.round(n/30); };

  // ── Reporte para la reunión con Bocobay ──
  const generarReporte = async (soloAbiertos) => {
    const datos = (list||[]).filter(h=>soloAbiertos ? h.status!=='resuelto' : true);
    if (datos.length===0) { alert('No hay hallazgos para incluir en el reporte.'); return; }
    setRepBusy(true);

    const toB64 = async url => {
      try { const r=await fetch(url); const b=await r.blob();
        return await new Promise(res=>{const rd=new FileReader();rd.onload=()=>res(rd.result);rd.readAsDataURL(b);});
      } catch { return null; }
    };
    const conFotos = await Promise.all(datos.map(async h=>({
      ...h, b64: (await Promise.all((h.photos||[]).slice(0,4).map(toB64))).filter(Boolean),
    })));

    // Servicio va aparte y primero: es lo que abre la discusión. Después el
    // recorrido por unidad, que es como se camina la propiedad.
    const servs = conFotos.filter(h=>h.kind==='servicio');
    const porUnidad = {};
    conFotos.filter(h=>h.kind!=='servicio').forEach(h=>{ (porUnidad[h.unitId] = porUnidad[h.unitId] || []).push(h); });
    const unidades = Object.keys(porUnidad).map(Number).sort((a,b)=>a-b);

    const esc = x => String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const ordenSev = { grave:0, normal:1, leve:2 };
    const hoyLbl = new Date().toLocaleDateString('es-VE',{day:'numeric',month:'long',year:'numeric'});

    const arrastra = conFotos.filter(h=>h.status!=='resuelto' && h.claimedAt && (mesesDesde(h.claimedAt)||0) >= 1);

    const filaHtml = (h,i) => {
      const sv = sevOf(h.severity), es = estOf(h.status);
      const meses = h.claimedAt ? mesesDesde(h.claimedAt) : null;
      return `<div class="item">
        <div class="ih">
          <span class="n">${i+1}</span>
          <span class="t">${esc(h.title)}</span>
          <span class="sev" style="color:${sv.color};border-color:${sv.color}55;background:${sv.color}14">${sv.label}</span>
          <span class="est" style="color:${es.color}">${es.label}</span>
        </div>
        ${h.guest?`<div class="g">Huésped: <strong>${esc(h.guest)}</strong></div>`:''}
        ${h.description?`<div class="d">${esc(h.description)}</div>`:''}
        <div class="m">
          ${esc(catLabel(h))}${h.kind==='servicio'&&h.unitId?` · ${uname(h.unitId)}`:''} · ${fmtD(h.detectedAt)}${h.detectedTime?` a las ${esc(h.detectedTime)}`:''}
          ${h.claimedAt?` · <strong>reclamado ${fmtD(h.claimedAt)}${meses>=1?` (hace ${meses} ${meses===1?'mes':'meses'})`:''}</strong>`:''}
          ${h.resolvedAt?` · resuelto ${fmtD(h.resolvedAt)}`:''}
        </div>
        ${h.b64.length?`<div class="fotos">${h.b64.map(b=>`<img src="${b}"/>`).join('')}</div>`:''}
      </div>`;
    };

    const bloqueServicio = servs.length===0 ? '' : `<div class="uni">
      <div class="uh">Servicio y atención <span class="uc">${servs.length} punto${servs.length!==1?'s':''}</span></div>
      ${servs.sort((a,b)=>(ordenSev[a.severity]??1)-(ordenSev[b.severity]??1)).map(filaHtml).join('')}
    </div>`;

    const bloques = unidades.map(uid=>{
      const items = porUnidad[uid].sort((a,b)=>(ordenSev[a.severity]??1)-(ordenSev[b.severity]??1));
      const filas = items.map(filaHtml).join('');
      const graves = items.filter(h=>h.severity==='grave').length;
      return `<div class="uni">
        <div class="uh">${uname(uid)} <span class="uc">${items.length} punto${items.length!==1?'s':''}${graves?` · ${graves} grave${graves!==1?'s':''}`:''}</span></div>
        ${filas}
      </div>`;
    }).join('');

    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8">
<title>Hallazgos Bocobay — ${hoyLbl}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:Georgia,serif;background:#fff;color:#1a1208;padding:30px;max-width:840px;margin:0 auto}
  .sub{font-size:10px;color:#8b7355;letter-spacing:2.5px;text-transform:uppercase;margin-bottom:4px}
  h1{font-size:25px;margin-bottom:3px}
  .meta{font-size:12px;color:#8b7355;margin-bottom:18px}
  .kpis{display:flex;gap:10px;margin-bottom:20px}
  .k{flex:1;border:1px solid #e4d9c8;border-radius:9px;padding:11px 8px;text-align:center;background:#fbf9f4}
  .kn{font-size:20px;font-weight:800}
  .kl{font-size:8px;color:#8b7355;text-transform:uppercase;letter-spacing:1px;margin-top:3px}
  .alerta{background:#fdf3f3;border:1px solid #e2b8b8;border-left:4px solid #b83232;border-radius:6px;padding:11px 13px;margin-bottom:20px;font-size:11.5px;line-height:1.6}
  .alerta b{color:#b83232}
  .uni{margin-bottom:20px;page-break-inside:avoid}
  .uh{font-size:15px;font-weight:700;color:#1a1208;border-bottom:2px solid #c9963a;padding-bottom:5px;margin-bottom:9px}
  .uc{font-size:10px;font-weight:400;color:#8b7355;letter-spacing:.3px}
  .item{border:1px solid #e4d9c8;border-radius:8px;padding:10px 12px;margin-bottom:8px;page-break-inside:avoid}
  .ih{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:4px}
  .n{font-size:10px;font-weight:800;color:#c9963a}
  .t{font-size:13px;font-weight:700;flex:1;min-width:180px}
  .sev{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;padding:2px 8px;border-radius:10px;border:1px solid}
  .est{font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.5px}
  .d{font-size:11.5px;color:#5a4a35;line-height:1.5;margin-bottom:5px}
  .g{font-size:11px;color:#8b6d2f;margin-bottom:4px}
  .m{font-size:9.5px;color:#8b7355}
  .fotos{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:8px}
  .fotos img{width:100%;aspect-ratio:1;object-fit:cover;border-radius:6px;display:block;background:#f7f2eb}
  .foot{margin-top:26px;padding-top:12px;border-top:1px solid #e4d9c8;font-size:9px;color:#a99a80;display:flex;justify-content:space-between}
  @media print{body{padding:14px}@page{margin:1.2cm}
    .k,.item,.alerta,.uh{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<div class="sub">Porta Al Sole · Reunión con Bocobay</div>
<h1>Puntos a revisar</h1>
<div class="meta">Generado el ${hoyLbl} · ${datos.length} punto${datos.length!==1?'s':''}${servs.length?` · ${servs.length} de servicio`:''}${unidades.length?` · ${unidades.length} unidad${unidades.length!==1?'es':''}`:''}</div>

<div class="kpis">
  <div class="k"><div class="kn" style="color:#b83232">${datos.filter(h=>h.severity==='grave').length}</div><div class="kl">Graves</div></div>
  <div class="k"><div class="kn" style="color:#b83232">${datos.filter(h=>h.status==='pendiente').length}</div><div class="kl">Sin reclamar</div></div>
  <div class="k"><div class="kn" style="color:#c9963a">${datos.filter(h=>h.status==='reclamado').length}</div><div class="kl">Ya reclamados</div></div>
  <div class="k"><div class="kn" style="color:#2d6e4e">${datos.filter(h=>h.status==='resuelto').length}</div><div class="kl">Resueltos</div></div>
</div>

${arrastra.length?`<div class="alerta">
  <b>${arrastra.length} punto${arrastra.length!==1?'s'
    :''} reclamado${arrastra.length!==1?'s':''} en reuniones anteriores sigue${arrastra.length!==1?'n':''} sin resolver.</b>
  ${arrastra.map(h=>`<br/>· ${esc(dondeLabel(h))} — ${esc(h.title)} <i>(reclamado ${fmtD(h.claimedAt)})</i>`).join('')}
</div>`:''}

${bloqueServicio}
${bloques}

<div class="foot">
  <span>Porta Al Sole Condos · Aruba</span>
  <span>Documento interno de seguimiento</span>
</div>
<script>window.onload=()=>window.print()<\/script>
</body></html>`;

    const blob = new Blob([html],{type:'text/html'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hallazgos-bocobay-${hoy()}.html`;
    a.click();
    setRepBusy(false);
  };

  // ── Filtrado y agrupación ──
  const visibles = (Array.isArray(list)?list:[]).filter(h=>{
    if (unidadF!=='all' && h.unitId!==Number(unidadF)) return false;
    if (filtro==='abiertos') return h.status!=='resuelto';
    if (filtro==='todos') return true;
    return h.status===filtro;
  });
  // Los problemas de servicio se listan aparte: no pertenecen a una unidad y
  // son los que suelen abrir la discusión en la reunión.
  const servicios = visibles.filter(h=>h.kind==='servicio');
  const porUnidad = {};
  visibles.filter(h=>h.kind!=='servicio').forEach(h=>{ (porUnidad[h.unitId] = porUnidad[h.unitId] || []).push(h); });
  const unidadesVis = Object.keys(porUnidad).map(Number).sort((a,b)=>a-b);
  const ordenSev = { grave:0, normal:1, leve:2 };

  // Misma tarjeta para servicios y para unidades
  const tarjeta = (h) => {
    const sv = sevOf(h.severity), es = estOf(h.status);
    const meses = h.claimedAt ? mesesDesde(h.claimedAt) : null;
    return (
      <div key={h.id} style={{background:'var(--surface)',border:'1px solid var(--border)',
        borderLeft:`3px solid ${sv.color}`,borderRadius:11,padding:'10px 12px'}}>
        <div style={{display:'flex',alignItems:'flex-start',gap:9}}>
          {(h.photos||[]).length>0&&(
            <img src={h.photos[0]} alt="" loading="lazy" onClick={()=>setLightbox(h.photos[0])}
              style={{width:48,height:48,borderRadius:8,objectFit:'cover',flexShrink:0,cursor:'zoom-in',border:'1px solid var(--border)'}}/>
          )}
          <div style={{flex:1,minWidth:0,cursor:'pointer'}}
            onClick={()=>setForm({...h, unitId:h.unitId??'', detectedAt:h.detectedAt||hoy(), fotos:[]})}>
            <div style={{fontSize:12.5,fontWeight:700,color:'var(--text)',lineHeight:1.3}}>
              {h.title} <span style={{fontSize:10,color:'var(--muted)',fontWeight:400}}>✎</span>
            </div>
            {h.guest&&(
              <div style={{fontSize:10.5,color:'var(--gold)',fontWeight:600,marginTop:2}}>👤 {h.guest}</div>
            )}
            {h.description&&<div style={{fontSize:10.5,color:'var(--muted)',marginTop:2,lineHeight:1.4,
              overflow:'hidden',display:'-webkit-box',WebkitLineClamp:2,WebkitBoxOrient:'vertical'}}>{h.description}</div>}
            <div style={{display:'flex',gap:6,alignItems:'center',marginTop:5,flexWrap:'wrap'}}>
              <span style={{fontSize:8.5,fontWeight:800,color:sv.color,background:`${sv.color}1a`,
                padding:'2px 7px',borderRadius:5,textTransform:'uppercase',letterSpacing:.3}}>{sv.label}</span>
              {h.kind==='servicio'&&h.unitId&&(
                <span style={{fontSize:9,fontWeight:700,color:'var(--muted)'}}>{uname(h.unitId)}</span>
              )}
              <span style={{fontSize:9.5,color:'var(--muted)'}}>{catLabel(h)}</span>
              <span style={{fontSize:9.5,color:'var(--muted)'}}>· {fmtD(h.detectedAt)}{h.detectedTime?` ${h.detectedTime}`:''}</span>
              {(h.photos||[]).length>1&&<span style={{fontSize:9,color:'var(--muted)'}}>· {h.photos.length} fotos</span>}
            </div>
            {meses>=1&&h.status!=='resuelto'&&(
              <div style={{fontSize:9.5,fontWeight:700,color:'var(--urgent)',marginTop:4}}>
                ⚠ Reclamado hace {meses} {meses===1?'mes':'meses'} y sigue abierto
              </div>
            )}
          </div>
          <button onClick={()=>borrar(h)} title="Borrar"
            style={{background:'none',border:'none',color:'var(--muted)',cursor:'pointer',fontSize:15,padding:'2px 4px',flexShrink:0}}>×</button>
        </div>
        <div style={{display:'flex',gap:4,marginTop:8}}>
          {EST.map(e=>(
            <button key={e.id} onClick={()=>cambiarEstado(h,e.id)} disabled={h.status===e.id}
              style={{flex:1,fontSize:9.5,fontWeight:800,padding:'5px 4px',borderRadius:7,
                cursor:h.status===e.id?'default':'pointer',
                border:`1px solid ${h.status===e.id?e.color:'var(--border)'}`,
                background:h.status===e.id?`${e.color}1a`:'transparent',
                color:h.status===e.id?e.color:'var(--muted)'}}>
              {h.status===e.id?'✓ ':''}{e.label}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const abiertos = (Array.isArray(list)?list:[]).filter(h=>h.status!=='resuelto');
  const graves   = abiertos.filter(h=>h.severity==='grave');

  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      <div className="header">
        <div className="header-title">Bocobay</div>
        <div style={{fontSize:11,color:'rgba(255,255,255,.32)'}}>
          {Array.isArray(list)?`${abiertos.length} abierto${abiertos.length!==1?'s':''}`:''}
        </div>
      </div>

      <div className="page">
        <div style={{padding:'12px 13px 90px',display:'flex',flexDirection:'column',gap:13}}>

          {list===false&&(
            <div style={{background:'rgba(201,150,58,.06)',border:'1px dashed rgba(201,150,58,.3)',borderRadius:10,padding:'12px 14px',fontSize:11,color:'var(--muted)',lineHeight:1.5}}>
              ⚙️ Esta sección requiere actualizar el backend (tabla <code>findings</code> + endpoints).
            </div>
          )}

          {Array.isArray(list)&&(
            <>
              {/* Resumen + reporte */}
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:7}}>
                {[
                  {n:graves.length, l:'Graves', c:'var(--urgent)'},
                  {n:abiertos.filter(h=>h.status==='pendiente').length, l:'Sin reclamar', c:'var(--urgent)'},
                  {n:abiertos.filter(h=>h.status==='reclamado').length, l:'Reclamados', c:'var(--gold)'},
                ].map((k,i)=>(
                  <div key={i} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:10,padding:'9px 6px',textAlign:'center'}}>
                    <div style={{fontSize:18,fontWeight:800,fontFamily:'var(--serif)',color:k.c,lineHeight:1}}>{k.n}</div>
                    <div style={{fontSize:8,color:'var(--muted)',textTransform:'uppercase',letterSpacing:.4,marginTop:4,fontWeight:700}}>{k.l}</div>
                  </div>
                ))}
              </div>

              {isAdmin&&(
                <div style={{display:'flex',gap:7}}>
                  <button onClick={()=>generarReporte(true)} disabled={repBusy}
                    style={{flex:2,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:10,
                      padding:'11px',fontSize:12.5,fontWeight:800,cursor:repBusy?'default':'pointer'}}>
                    {repBusy?'Preparando...':'📄 Reporte para la reunión'}
                  </button>
                  <button onClick={()=>generarReporte(false)} disabled={repBusy}
                    style={{flex:1,background:'var(--surface)',color:'var(--muted)',border:'1px solid var(--border)',
                      borderRadius:10,padding:'11px',fontSize:11,fontWeight:700,cursor:repBusy?'default':'pointer'}}>
                    Incluir resueltos
                  </button>
                </div>
              )}

              {/* Filtros */}
              <div style={{display:'flex',gap:5,flexWrap:'wrap',alignItems:'center'}}>
                {[['abiertos','Abiertos'],['pendiente','Sin reclamar'],['reclamado','Reclamados'],['resuelto','Resueltos'],['todos','Todos']].map(([id,lbl])=>{
                  const on = filtro===id;
                  return (
                    <button key={id} onClick={()=>setFiltro(id)}
                      style={{padding:'5px 11px',borderRadius:8,fontSize:11,fontWeight:700,cursor:'pointer',
                        border:`1.5px solid ${on?'var(--gold)':'var(--border)'}`,
                        background:on?'rgba(201,150,58,.14)':'transparent',
                        color:on?'var(--gold)':'var(--muted)'}}>{lbl}</button>
                  );
                })}
                <select value={unidadF} onChange={e=>setUnidadF(e.target.value)}
                  style={{marginLeft:'auto',background:'var(--surface)',border:'1px solid var(--border)',
                    borderRadius:8,padding:'5px 8px',fontSize:11,color:'var(--muted)',outline:'none'}}>
                  <option value="all">Todas las unidades</option>
                  {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
                </select>
              </div>

              {/* Listado por unidad */}
              {list===null?<div className="spinner"/>:visibles.length===0?(
                <div className="empty" style={{padding:'26px 0'}}>
                  <div style={{fontSize:30,marginBottom:8}}>🔎</div>
                  <div className="empty-t">Sin hallazgos</div>
                  <div className="empty-s">Los problemas que registres van a aparecer acá.</div>
                </div>
              ):(
                <div style={{display:'flex',flexDirection:'column',gap:14}}>
                  {servicios.length>0&&(
                    <div>
                      <div className="dash-section-title" style={{marginBottom:7}}>
                        🛎️ Servicio <span style={{color:'var(--muted)',fontWeight:400}}>· {servicios.length}</span>
                      </div>
                      <div style={{display:'flex',flexDirection:'column',gap:6}}>
                        {servicios.sort((a,b)=>(ordenSev[a.severity]??1)-(ordenSev[b.severity]??1)).map(h=>tarjeta(h))}
                      </div>
                    </div>
                  )}
                  {unidadesVis.map(uid=>{
                    const items = porUnidad[uid].sort((a,b)=>(ordenSev[a.severity]??1)-(ordenSev[b.severity]??1));
                    return (
                      <div key={uid}>
                        <div className="dash-section-title" style={{marginBottom:7}}>
                          {uname(uid)} <span style={{color:'var(--muted)',fontWeight:400}}>· {items.length}</span>
                        </div>
                        <div style={{display:'flex',flexDirection:'column',gap:6}}>
                          {items.map(h=>tarjeta(h))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {list!==false&&(
        <>
          <button className="fab" style={{right:'auto',left:16,paddingLeft:14,paddingRight:14}}
            onClick={()=>nuevo('servicio')} title="Problema de servicio">
            🛎️ Servicio
          </button>
          <button className="fab" onClick={()=>nuevo('unidad')}>
            <Ic d={D.plus} sz={16}/> En unidad
          </button>
        </>
      )}

      {/* Alta / edición */}
      {form&&(
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&!busy&&setForm(null)}>
          <div className="modal">
            <div className="mhandle"/>
            <div className="mtitle">{form.id?'Editar hallazgo':'Nuevo hallazgo'}</div>

            <div className="msec">
              <span className="mlbl">Fotos {(form.fotos||[]).length>0&&<span style={{color:'var(--gold)'}}>· {form.fotos.length} nueva{form.fotos.length!==1?'s':''}</span>}</span>
              {(form.photos||[]).length>0&&(
                <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:5,marginBottom:6}}>
                  {form.photos.map((src,i)=>(
                    <img key={i} src={src} onClick={()=>setLightbox(src)}
                      style={{width:'100%',aspectRatio:'1',objectFit:'cover',borderRadius:8,border:'1px solid var(--border)',cursor:'zoom-in',display:'block'}}/>
                  ))}
                </div>
              )}
              {(form.fotos||[]).length>0&&(
                <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:5,marginBottom:6}}>
                  {form.fotos.map((src,i)=>(
                    <div key={i} style={{position:'relative'}}>
                      <img src={src} style={{width:'100%',aspectRatio:'1',objectFit:'cover',borderRadius:8,border:'1.5px solid var(--gold)',display:'block'}}/>
                      <button onClick={()=>setForm(p=>({...p,fotos:p.fotos.filter((_,k)=>k!==i)}))} disabled={busy}
                        style={{position:'absolute',top:-4,right:-4,width:20,height:20,borderRadius:'50%',
                          background:'rgba(184,50,50,.95)',border:'none',color:'#fff',fontSize:12,lineHeight:1,cursor:'pointer'}}>×</button>
                    </div>
                  ))}
                </div>
              )}
              <div style={{display:'flex',gap:7}}>
                <label style={{flex:2,display:'flex',alignItems:'center',justifyContent:'center',gap:7,padding:'11px 8px',
                  borderRadius:10,border:'2px dashed var(--gold)',cursor:busy?'default':'pointer',background:'rgba(201,150,58,.07)',opacity:busy?.5:1}}>
                  <span style={{fontSize:19,lineHeight:1}}>📷</span>
                  <span style={{fontSize:12,fontWeight:800,color:'var(--gold)'}}>Tomar foto</span>
                  <input type="file" accept="image/*" capture="environment" style={{display:'none'}} disabled={busy}
                    onChange={e=>{ agregarFoto(e.target.files[0]); e.target.value=''; }}/>
                </label>
                <label style={{flex:1,display:'flex',alignItems:'center',justifyContent:'center',gap:5,padding:'11px 8px',
                  borderRadius:10,border:'2px dashed var(--border)',cursor:busy?'default':'pointer',background:'var(--bg)',opacity:busy?.5:1}}>
                  <span style={{fontSize:16,lineHeight:1}}>🖼️</span>
                  <span style={{fontSize:10.5,fontWeight:700,color:'var(--muted)'}}>Galería</span>
                  <input type="file" accept="image/*" style={{display:'none'}} disabled={busy}
                    onChange={e=>{ agregarFoto(e.target.files[0]); e.target.value=''; }}/>
                </label>
              </div>
            </div>

            <div className="msec"><span className="mlbl">Tipo de problema</span>
              <div style={{display:'flex',gap:8}}>
                {[{id:'unidad',label:'En una unidad',ico:'🏠'},{id:'servicio',label:'De servicio',ico:'🛎️'}].map(t=>{
                  const on = (form.kind||'unidad')===t.id;
                  return (
                    <button key={t.id} disabled={busy}
                      onClick={()=>setForm(p=>({...p, kind:t.id,
                        unitId: t.id==='servicio' ? '' : (p.unitId||1),
                        category: t.id==='servicio' ? 'personal_ausente' : 'limpieza'}))}
                      style={{flex:1,padding:'11px 8px',borderRadius:10,cursor:'pointer',fontSize:12,fontWeight:800,
                        border:`2px solid ${on?'var(--gold)':'var(--border)'}`,
                        background:on?'rgba(201,150,58,.14)':'var(--bg)',
                        color:on?'var(--gold)':'var(--muted)'}}>
                      {t.ico} {t.label}
                    </button>
                  );
                })}
              </div>
              <div style={{fontSize:9.5,color:'var(--muted)',marginTop:5,lineHeight:1.4}}>
                {(form.kind||'unidad')==='servicio'
                  ? 'Fallas de Bocobay: personal ausente, sin respuesta, quejas de huéspedes.'
                  : 'Algo mal en un apartamento: limpieza, mantenimiento, equipos.'}
              </div>
            </div>

            <div className="msec">
              <span className="mlbl">Unidad{(form.kind||'unidad')==='servicio'?' (opcional)':''}</span>
              <select className="minp msel" value={form.unitId} disabled={busy}
                onChange={e=>setForm(p=>({...p,unitId:e.target.value}))}>
                {(form.kind||'unidad')==='servicio'&&<option value="">General / recepción</option>}
                {UNIT_IDS.map(id=><option key={id} value={id}>{unameV(id)}</option>)}
              </select></div>

            <div className="msec"><span className="mlbl">Qué pasó</span>
              <input className="minp" value={form.title} disabled={busy}
                onChange={e=>setForm(p=>({...p,title:e.target.value}))}
                placeholder={(form.kind||'unidad')==='servicio'
                  ? 'Ej: No había nadie en recepción'
                  : 'Ej: Filtro del A/C sucio, sábanas manchadas...'}/></div>

            {(form.kind||'unidad')==='servicio'&&(
              <div className="msec"><span className="mlbl">Huésped que se quejó (opcional)</span>
                <input className="minp" value={form.guest||''} disabled={busy}
                  onChange={e=>setForm(p=>({...p,guest:e.target.value}))}
                  placeholder="Nombre del huésped"/>
                <div style={{fontSize:9.5,color:'var(--muted)',marginTop:4,lineHeight:1.4}}>
                  En la reunión pesa más un caso concreto que «un huésped se quejó».
                </div>
              </div>
            )}

            <div className="msec"><span className="mlbl">Detalle (opcional)</span>
              <input className="minp" value={form.description||''} disabled={busy}
                onChange={e=>setForm(p=>({...p,description:e.target.value}))}
                placeholder="Más contexto para la reunión"/></div>

            <div className="msec"><span className="mlbl">Gravedad</span>
              <div className="cgrid">
                {SEV.map(sv=>(
                  <button key={sv.id} onClick={()=>setForm(p=>({...p,severity:sv.id}))} disabled={busy}
                    style={{padding:'9px 6px',borderRadius:9,cursor:'pointer',fontSize:12,fontWeight:800,
                      border:`2px solid ${form.severity===sv.id?sv.color:'var(--border)'}`,
                      background:form.severity===sv.id?`${sv.color}1f`:'var(--bg)',
                      color:form.severity===sv.id?sv.color:'var(--muted)'}}>
                    {form.severity===sv.id?'✓ ':''}{sv.label}
                  </button>
                ))}
              </div></div>

            <div className="msec"><span className="mlbl">Categoría</span>
              <select className="minp msel" value={form.category} disabled={busy}
                onChange={e=>setForm(p=>({...p,category:e.target.value}))}>
                {(form.kind||'unidad')==='servicio'
                  ? CATS_SERVICIO.map(c=><option key={c.id} value={c.id}>{c.label}</option>)
                  : CATS_UNIDAD.map(c=><option key={c} value={c}>{c}</option>)}
              </select></div>

            <div className="msec">
              <span className="mlbl">Cuándo pasó</span>
              <div style={{display:'flex',gap:8}}>
                <input className="minp" style={{flex:2}} type="date" value={form.detectedAt} disabled={busy}
                  onChange={e=>setForm(p=>({...p,detectedAt:e.target.value}))}/>
                <input className="minp" style={{flex:1}} type="time" value={form.detectedTime||''} disabled={busy}
                  onChange={e=>setForm(p=>({...p,detectedTime:e.target.value}))}/>
              </div>
              <div style={{fontSize:9.5,color:'var(--muted)',marginTop:4}}>La hora es opcional.</div>
            </div>

            {err&&(
              <div style={{background:'var(--urgent-bg)',border:'1px solid var(--urgent)',borderRadius:9,
                padding:'9px 11px',fontSize:11,color:'var(--urgent)',fontWeight:600,marginBottom:8}}>{err}</div>
            )}

            <div className="macts">
              <button className="mcancel" onClick={()=>setForm(null)} disabled={busy}>Cancelar</button>
              <button className="msave" onClick={guardar} disabled={busy||!String(form.title).trim()}>
                {busy?(paso||'Guardando...'):(form.id?'Guardar cambios':'Registrar')}
              </button>
            </div>
          </div>
        </div>
      )}

      {lightbox&&(
        <div onClick={()=>setLightbox(null)} style={{position:'fixed',inset:0,background:'rgba(0,0,0,.93)',zIndex:200,
          display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <img src={lightbox} style={{maxWidth:'100%',maxHeight:'90vh',borderRadius:12,objectFit:'contain'}}/>
          <button onClick={()=>setLightbox(null)} style={{position:'absolute',top:16,right:16,background:'rgba(255,255,255,.1)',
            border:'1px solid rgba(255,255,255,.15)',color:'#fff',width:36,height:36,borderRadius:50,fontSize:20,cursor:'pointer'}}>×</button>
        </div>
      )}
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
        {screens[tab]||screens.tasks}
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

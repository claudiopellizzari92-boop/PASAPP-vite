// src/nucleo.jsx — Porta al Sole: sesión, conexión con el servidor, constantes y piezas compartidas
// (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
// 2026-12-01: el servidor pasa de Render a Vercel: la dirección del servidor es «/api»
// 2026-12-01: funcionar sin señal — los cambios de tareas se guardan en el teléfono y se suben solos (src/sinSenal.js)
import React, { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react';
import { sePuedeGuardar, intentarSinSenal, aplicarCola, sincronizar, leerCola } from './sinSenal.js';

// 2026-12-01: el servidor ahora corre en el mismo Vercel que la app (antes en Render)
const API = '/api';

/* AUTH */
const AuthCtx = createContext(null);

const useAuth = () => useContext(AuthCtx);

/* Aviso flotante: sin señal / cambios por subir / cambios subidos (2026-12-01) */
function BannerSinSenal() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [pend, setPend] = useState(0);
  const [estado, setEstado] = useState('');   // '' | 'subiendo' | 'listo'
  useEffect(() => {
    const contar = async () => setPend((await leerCola()).length);
    const on = () => setOnline(true), off = () => setOnline(false);
    const ev = e => {
      contar();
      if (e.detail?.subiendo) setEstado('subiendo');
      if (e.detail?.terminado) { setEstado(e.detail.subidos ? 'listo' : ''); if (e.detail.subidos) setTimeout(() => setEstado(''), 4000); }
    };
    contar();
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener('ps:sin-senal', ev);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener('ps:sin-senal', ev); };
  }, []);
  let txt = '';
  if (!online) txt = pend ? `Sin señal · ${pend} cambio${pend > 1 ? 's' : ''} guardado${pend > 1 ? 's' : ''} en el teléfono` : 'Sin señal · puedes seguir trabajando';
  else if (estado === 'subiendo' && pend) txt = `Subiendo ${pend} cambio${pend > 1 ? 's' : ''}…`;
  else if (estado === 'listo') txt = '✓ Cambios subidos';
  else if (pend) txt = `${pend} cambio${pend > 1 ? 's' : ''} por subir`;
  if (!txt) return null;
  return React.createElement('div', { role: 'status', style: {
    position: 'fixed', top: 'calc(env(safe-area-inset-top, 0px) + 8px)', left: '50%', transform: 'translateX(-50%)', zIndex: 980,
    background: !online ? '#5a4a2e' : estado === 'listo' ? '#2d6e4e' : '#1f170c', color: '#f6f1e9', borderRadius: 18, padding: '7px 14px',
    fontSize: 12.5, fontWeight: 600, boxShadow: '0 4px 14px rgba(0,0,0,.3)', whiteSpace: 'nowrap', pointerEvents: 'none', fontFamily: 'var(--sans)' } }, txt);
}

function AuthProvider({ children }) {
  const [user,    setUser]    = useState(null);
  const [token,   setToken]   = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = localStorage.getItem('ps_token');
    if (t) {
      // Sin señal no se cierra la sesión: se entra con el último usuario guardado.
      // Solo un 401 (sesión vencida o inválida) obliga a entrar de nuevo.
      const guardado = () => { try { return JSON.parse(localStorage.getItem('ps_user') || 'null'); } catch { return null; } };
      const sinSenal = () => { const u = guardado(); if (u) { setToken(t); setUser(u); } };
      fetch(`${API}/auth/me`, { headers:{ Authorization:`Bearer ${t}` } })
        .then(async r => {
          if (r.ok) { const u = await r.json(); try { localStorage.setItem('ps_user', JSON.stringify(u)); } catch {} setToken(t); setUser(u); }
          else if (r.status === 401) { localStorage.removeItem('ps_token'); localStorage.removeItem('ps_user'); }
          else sinSenal();
        })
        .catch(sinSenal)
        .finally(() => setLoading(false));
    } else { setLoading(false); }
  }, []);

  const _setSession = (t, u) => { localStorage.setItem('ps_token', t); try { localStorage.setItem('ps_user', JSON.stringify(u)); } catch {} setToken(t); setUser(u); };

  const login = async (username, password) => {
    const r = await fetch(`${API}/auth/login`, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ username, password })
    });
    if (!r.ok) throw new Error('Usuario o contraseña incorrectos');
    const { token: t, user: u } = await r.json();
    _setSession(t, u);
  };

  const logout = () => { localStorage.removeItem('ps_token'); localStorage.removeItem('ps_user'); setToken(null); setUser(null); };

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
      // Los cambios hechos sin señal que todavía no se subieron se muestran encima
      if (r.ok) setTasks(await aplicarCola(await r.json(), user?.displayName || user?.username));
    } catch (e) { /* sin señal: se queda con lo que ya había */ }
    finally { setTasksFetching(false); }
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

  // Volver a pedir la lista sin vaciarla (sin señal se queda la que hay + los cambios guardados)
  const fetchTasksRef = useRef(null);
  const reloadTasks = useCallback(() => { fetchTasksRef.current?.(true); }, []);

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

  // Lista de tareas al día, para armar las respuestas cuando no hay señal
  const tasksRef = useRef(null);
  useEffect(() => { tasksRef.current = tasks; }, [tasks]);

  const authFetch = useCallback(async (url, opts = {}) => {
    const metodo = String(opts.method || 'GET').toUpperCase();
    const guardable = metodo !== 'GET' && sePuedeGuardar(metodo, url);
    // Sin señal: el cambio se guarda en el teléfono y se sube después
    const sinRed = async () => {
      let body = {}; try { body = opts.body ? JSON.parse(opts.body) : {}; } catch {}
      const { lista, respuesta } = await intentarSinSenal(metodo, url, body, tasksRef.current, user?.displayName || user?.username);
      if (tasksRef.current !== null) { tasksRef.current = lista; setTasks(lista); }
      return respuesta;
    };
    // Una tarea creada sin señal todavía no existe en el servidor: sus cambios esperan en la cola
    if (guardable && (navigator.onLine === false || /^\/tasks\/tmp-/.test(url))) return sinRed();
    let r;
    try {
      r = await fetch(`${API}${url}`, {
        ...opts,
        headers: { 'Content-Type':'application/json', Authorization:`Bearer ${token}`, ...(opts.headers||{}) }
      });
    } catch (e) {
      if (guardable) return sinRed();
      throw e;
    }
    if (r.status === 401) { localStorage.removeItem('ps_token'); localStorage.removeItem('ps_user'); setToken(null); setUser(null); }
    return r;
  }, [token, user]);

  // Subir los cambios guardados sin señal: al abrir la app, al volver la conexión y cada minuto
  useEffect(() => { fetchTasksRef.current = fetchTasks; }, [fetchTasks]);
  useEffect(() => {
    if (!token) return;
    const subir = async () => {
      if (!(await leerCola()).length) return;
      const { subidos } = await sincronizar(API, token);
      if (subidos) fetchTasksRef.current?.(true);
    };
    subir();
    window.addEventListener('online', subir);
    const t = setInterval(subir, 60000);
    return () => { window.removeEventListener('online', subir); clearInterval(t); };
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

  return React.createElement(AuthCtx.Provider, {value:{user,token,loading,login,logout,authFetch,registerBiometric,loginBiometric,hasBiometric,tasks,measurements,tasksFetching,measFetching,fetchTasks,fetchMeasurements,reloadTasks,reloadMeasurements,setTasks,setMeasurements,loadDemoData,reservations,setReservations,saveReservations,cancellations,setCancellations,saveCancellations,expenses,fetchExpenses,addExpense,deleteExpense,updateExpense,deleteExpensesRange,maintTemplates,fetchMaintTemplates,saveMaintTemplate,deleteMaintTemplate}}, children, React.createElement(BannerSinSenal));
}

/* CONSTANTS */
const UNIT_IDS  = [1,2,3,4,8,10,11,12,13,14,15,16,17,18,19,20,100,101];

// ── Unidades vendidas ─────────────────────────────────────────────────────
// Una unidad vendida es tuya hasta el último día indicado (inclusive). Desde el día
// siguiente es del nuevo propietario y deja de contar: ocupación, calendario, recordatorios,
// condominio e informes. Su historia hasta esa fecha se conserva.
// Para registrar otra venta basta con agregar una línea acá.
const UNIDADES_VENDIDAS = { 17: '2026-08-12' };

// PAS 17: vendida el 12/8/2026 (QuickBooks registra la venta ese día)
const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

// ¿La unidad es tuya en esa fecha? (fecha: Date o 'YYYY-MM-DD')
const unidadActivaEn = (uid, fecha) => {
  const v = UNIDADES_VENDIDAS[uid]; if (!v) return true;
  return (typeof fecha==='string' ? fecha.slice(0,10) : isoLocal(fecha)) <= v;
};

const vendidaHoy = uid => !unidadActivaEn(uid, new Date());

const unameV = id => uname(id) + (vendidaHoy(id) ? ' (vendida)' : '');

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

// ── Gastos que NO son de operar la propiedad ──────────────────────────────
// Salen del resultado operativo y los informes los muestran aparte. Se guardan en la
// misma columna "category" (texto libre), así que no hace falta tocar el backend.
const NO_OPERATIVAS = {
  construccion:   'Construcción / equipamiento',
  deuda_empresas: 'Deuda entre empresas',
  venta:          'Costos de venta',
};

const esNoOperativa = (e) => !!NO_OPERATIVAS[e.category];

const SPECIAL   = {100:'Recepción',101:'Áreas Comunes'};

const uname     = id => SPECIAL[id] ?? `PAS ${id}`;

const pColor    = p => p==='urgente'?'#b83232':p==='normal'?'#c9963a':p==='programado'?'#2d6e4e':'#2471a3';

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

export { API, AuthCtx, useAuth, AuthProvider, UNIT_IDS, UNIDADES_VENDIDAS, isoLocal, unidadActivaEn, vendidaHoy, unameV, HOSTAWAY_MAP, LISTADO_CON_SUFIJO, unidadesDeListado, MAX_NOCHES_BLOQUEO, parseHostawayCSV, parseHostawayCancellationsCSV, parseHostawayCSVWithStatus, NO_OPERATIVAS, esNoOperativa, SPECIAL, uname, pColor, soloDecimal, aNumero, compressImage, CATS, PRIOS, TYPES, STATS, Ic, D, LoginScreen, NewTaskModal, TaskDetailModal, BioRegisterBtn, WakeMessage, ErrorBoundary };

// src/pantallas/UsersScreen.jsx — Porta al Sole (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
// 2026-12-01 (etapa 4): diseño nuevo (encabezado oscuro, filtros en pastillas, tarjetas y botones más grandes). Mismo funcionamiento.
// 2026-12-01: sección «Copias de seguridad» (copia semanal de toda la base de datos; ver api/respaldo.js).
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, useAuth } from '../nucleo.jsx';

/* COPIAS DE SEGURIDAD — solo Claudio. La copia automática se hace los domingos (api/respaldo.js). */
function CopiasSeguridad() {
  const { token } = useAuth();
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null);
  const h = { Authorization: `Bearer ${token}` };
  const cargar = useCallback(async () => {
    try { const r = await fetch('/api/respaldo', { headers: h }); const j = await r.json().catch(()=>({})); setD(r.ok ? j : { error: j.error || `Error ${r.status}` }); }
    catch (e) { setD({ error: e.message }); }
  }, [token]);
  useEffect(() => { cargar(); }, [cargar]);
  const ahora = async () => {
    setBusy('ahora'); setMsg(null);
    try {
      const r = await fetch('/api/respaldo', { method:'POST', headers:{ ...h, 'Content-Type':'application/json' }, body: JSON.stringify({ accion:'ahora' }) });
      const j = await r.json().catch(()=>({}));
      if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
      setMsg({ ok:true, txt:`Copia hecha: ${Object.values(j.info.conteo||{}).reduce((a,b)=>a+b,0).toLocaleString('es')} registros de ${Object.keys(j.info.conteo||{}).length} tablas.` });
      cargar();
    } catch (e) { setMsg({ ok:false, txt:e.message }); }
    setBusy('');
  };
  const bajar = async c => {
    setBusy(c.id); setMsg(null);
    try {
      const r = await fetch(`/api/respaldo?descargar=${encodeURIComponent(c.id)}`, { headers: h });
      if (!r.ok) { const j = await r.json().catch(()=>({})); throw new Error(j.error || `Error ${r.status}`); }
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `porta-al-sole-copia-${c.id}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href), 60000);
    } catch (e) { setMsg({ ok:false, txt:e.message }); }
    setBusy('');
  };
  const fFecha = iso => new Date(iso).toLocaleString('es', { weekday:'short', day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' });
  const tam = n => n > 1048576 ? (n/1048576).toFixed(1)+' MB' : Math.max(1, Math.round(n/1024))+' KB';
  const copias = d?.copias || [];
  const ultima = copias[0];
  const atrasada = ultima && (Date.now() - new Date(ultima.fecha).getTime()) > 9*86400000;
  return (
    <div className="uucard" style={{ flexDirection:'column', alignItems:'stretch', gap:10, marginTop:8 }}>
      <div style={{ display:'flex', alignItems:'center', gap:10 }}>
        <div style={{ fontSize:22 }}>🛟</div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontSize:15.5, fontWeight:700, color:'var(--text)' }}>Copias de seguridad</div>
          <div style={{ fontSize:12.5, color:'var(--muted)' }}>Toda la base de datos, cada domingo. Se guardan las últimas 8.</div>
        </div>
      </div>
      {d===null ? <div style={{ fontSize:13, color:'var(--muted)' }}>Cargando…</div>
       : d.error ? <div style={{ fontSize:13, color:'var(--urgent)', fontWeight:600 }}>⚠ {d.error}</div>
       : <>
          {!d.conBase && <div style={{ fontSize:12.5, color:'var(--urgent)', fontWeight:600, lineHeight:1.45 }}>⚠ Falta la variable DATABASE_URL en Vercel: todavía no se pueden hacer copias.</div>}
          {d.conBase && !ultima && <div style={{ fontSize:13, color:'var(--muted)' }}>Todavía no hay copias. Toca «Hacer copia ahora» para la primera.</div>}
          {atrasada && <div style={{ fontSize:12.5, color:'var(--urgent)', fontWeight:600 }}>⚠ La última copia tiene más de una semana. Revisa que el proceso semanal esté funcionando.</div>}
          {copias.map((c,i)=>(
            <div key={c.id} style={{ display:'flex', alignItems:'center', gap:10, borderTop:'1px solid var(--border)', paddingTop:8 }}>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:13.5, fontWeight:i===0?700:600, color:'var(--text)' }}>{(f=>f.charAt(0).toUpperCase()+f.slice(1))(fFecha(c.fecha))}{i===0?' · la más reciente':''}</div>
                <div style={{ fontSize:12, color:'var(--muted)' }}>{c.origen} · {Object.values(c.conteo||{}).reduce((a,b)=>a+b,0).toLocaleString('es')} registros · {tam(c.bytes)}</div>
              </div>
              <button className="ibtn" aria-label="Descargar copia" title="Descargar" disabled={!!busy} onClick={()=>bajar(c)} style={{ width:'auto', padding:'0 12px', fontSize:13, fontWeight:600, color:'var(--text)' }}>
                {busy===c.id ? '…' : 'Descargar'}
              </button>
            </div>
          ))}
          {msg && <div style={{ fontSize:12.5, fontWeight:600, color: msg.ok?'var(--done)':'var(--urgent)' }}>{msg.ok?'✓ ':'⚠ '}{msg.txt}</div>}
          {d.conBase && (
            <button onClick={ahora} disabled={!!busy}
              style={{ minHeight:44, border:'none', borderRadius:12, background:'var(--gold)', color:'#1a1208', fontWeight:700, fontSize:14, cursor:busy?'default':'pointer', fontFamily:'var(--sans)', opacity:busy?.7:1 }}>
              {busy==='ahora' ? 'Haciendo la copia…' : 'Hacer copia ahora'}
            </button>
          )}
          <div style={{ fontSize:11.5, color:'var(--muted)', lineHeight:1.45 }}>Consejo: una vez al mes descarga la más reciente y guárdala en tu computadora o en Drive.</div>
        </>}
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
          <div className="sec-pad" style={{paddingBottom:100}}>
            {users.map(u=>(
              <div key={u.id} className="uucard">
                <div className="uuav">{u.displayName[0].toUpperCase()}</div>
                <div style={{flex:1}}>
                  <div style={{fontSize:15.5,fontWeight:700,color:'var(--text)'}}>{u.displayName}</div>
                  <div style={{fontSize:12.5,color:'var(--muted)'}}>@{u.username}{u.username==='admin'?' · Administrador':''}</div>
                </div>
                <div style={{display:'flex',gap:6}}>
                  <button className="ibtn" aria-label={`Editar ${u.displayName}`} title="Editar" onClick={()=>setEditU(u)}><Ic d={D.edit} sz={16}/></button>
                  {u.username!==user.username&&<button className="ibtn danger" aria-label={`Eliminar ${u.displayName}`} title="Eliminar" onClick={()=>del(u)}><Ic d={D.trash} sz={16}/></button>}
                </div>
              </div>
            ))}
            {user?.username==='admin' && <CopiasSeguridad/>}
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
      <button className="fab fab-nueva" onClick={()=>setShowAdd(true)}><Ic d={D.uplus} sz={16}/> Agregar</button>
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

export default UsersScreen;

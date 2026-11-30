// src/pantallas/UsersScreen.jsx — Porta al Sole (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
// 2026-12-01 (etapa 4): diseño nuevo (encabezado oscuro, filtros en pastillas, tarjetas y botones más grandes). Mismo funcionamiento.
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, useAuth } from '../nucleo.jsx';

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

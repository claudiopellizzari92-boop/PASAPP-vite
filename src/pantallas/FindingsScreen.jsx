// src/pantallas/FindingsScreen.jsx — Porta al Sole (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
// 2026-12-01: el reporte para la reunión sale como PDF de verdad (antes bajaba una página .html)
// 2026-12-01 (etapa 4): diseño nuevo (encabezado oscuro, filtros en pastillas, tarjetas y botones más grandes). Mismo funcionamiento.
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, UNIT_IDS, compressImage, uname, unameV, useAuth } from '../nucleo.jsx';
import { htmlAPdf, entregarPdf, bajarHtml, PdfListo } from '../pdfDesdeHtml.jsx';

/* FINDINGS SCREEN — hallazgos sobre el mantenimiento de Bocobay */
// Registro separado de las tareas: una tarea es algo que hace Ricardo, un
// hallazgo es algo que debe resolver Bocobay. Ciclos de vida distintos.
function FindingsScreen() {
  const [pdfListo, setPdfListo] = useState(null);   // PDF listo para compartir (celular)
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

    const nombre = `hallazgos-bocobay-${hoy()}`;
    try {
      const pdf = await htmlAPdf(html);
      entregarPdf(pdf, nombre+'.pdf', setPdfListo);
    } catch (e) {
      alert('No se pudo armar el PDF; se descarga la versión web.');
      bajarHtml(html, nombre+'.html');
    }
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
      <div style={{background:'#1a1208',padding:'18px 14px 14px',display:'flex',flexDirection:'column',gap:12,flexShrink:0}}>
        <div style={{display:'flex',alignItems:'flex-end',justifyContent:'space-between',gap:8}}>
          <div style={{fontFamily:'var(--serif)',fontSize:28,fontWeight:700,color:'#f7f2eb',lineHeight:1}}>Bocobay</div>
          <span style={{fontSize:12.5,color:'#cdbb9c'}}>{Array.isArray(list)?`${abiertos.length} abierto${abiertos.length!==1?'s':''}`:''}</span>
        </div>
        {Array.isArray(list)&&(
          <div style={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:8}}>
            {[
              {n:graves.length, l:'Graves', c:'#ff8a7a'},
              {n:abiertos.filter(h=>h.status==='pendiente').length, l:'Sin reclamar', c:'#f0c56b'},
              {n:abiertos.filter(h=>h.status==='reclamado').length, l:'Reclamados', c:'#9ed8b4'},
            ].map((k,i)=>(
              <div key={i} style={{background:'#2d2316',borderRadius:12,padding:'8px 10px',display:'flex',flexDirection:'column',minWidth:0}}>
                <span style={{fontSize:19,fontWeight:700,color:k.c,lineHeight:1.2}}>{k.n}</span>
                <span style={{fontSize:11,color:'#cdbb9c',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{k.l}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="page">
        <div style={{padding:'14px 14px 100px',display:'flex',flexDirection:'column',gap:13}}>

          {list===false&&(
            <div style={{background:'rgba(201,150,58,.06)',border:'1px dashed rgba(201,150,58,.3)',borderRadius:10,padding:'12px 14px',fontSize:11,color:'var(--muted)',lineHeight:1.5}}>
              ⚙️ Esta sección requiere actualizar el backend (tabla <code>findings</code> + endpoints).
            </div>
          )}

          {Array.isArray(list)&&(
            <>
              {/* Reporte (las cifras ahora están en el encabezado) */}

              {isAdmin&&(
                <div style={{display:'flex',gap:7}}>
                  <button onClick={()=>generarReporte(true)} disabled={repBusy}
                    style={{flex:2,background:'var(--gold)',color:'#1a1208',border:'none',borderRadius:12,
                      minHeight:44,padding:'10px',fontSize:14,fontWeight:700,cursor:repBusy?'default':'pointer'}}>
                    {repBusy?'Preparando...':'📄 Reporte para la reunión'}
                  </button>
                  <button onClick={()=>generarReporte(false)} disabled={repBusy}
                    style={{flex:1,background:'var(--surface)',color:'var(--text)',border:'1.5px solid var(--border)',
                      borderRadius:12,minHeight:44,padding:'10px',fontSize:13,fontWeight:600,cursor:repBusy?'default':'pointer'}}>
                    Incluir resueltos
                  </button>
                </div>
              )}

              {/* Filtros */}
              <div className="hide-scroll" style={{display:'flex',gap:8,overflowX:'auto',alignItems:'center',margin:'0 -2px',padding:'0 2px'}}>
                {[['abiertos','Abiertos'],['pendiente','Sin reclamar'],['reclamado','Reclamados'],['resuelto','Resueltos'],['todos','Todos']].map(([id,lbl])=>{
                  const on = filtro===id;
                  return (
                    <button key={id} onClick={()=>setFiltro(id)} aria-pressed={on}
                      style={{height:36,padding:'0 14px',borderRadius:18,fontSize:13,fontWeight:on?700:600,cursor:'pointer',whiteSpace:'nowrap',flexShrink:0,fontFamily:'var(--sans)',
                        border:on?'1.5px solid transparent':'1.5px solid var(--border)',
                        background:on?'#1f170c':'var(--surface)',
                        color:on?'#f6f1e9':'var(--text)'}}>{lbl}</button>
                  );
                })}
                <select value={unidadF} onChange={e=>setUnidadF(e.target.value)} aria-label="Filtrar por unidad"
                  style={{flexShrink:0,height:36,background:'var(--surface)',border:`1.5px solid ${unidadF!=='all'?'var(--gold)':'var(--border)'}`,
                    borderRadius:18,padding:'0 10px',fontSize:13,fontWeight:600,fontFamily:'var(--sans)',color:unidadF!=='all'?'var(--gold)':'var(--text)',outline:'none'}}>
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
      <style>{`
        .fab-foto{right:auto !important;left:max(16px, calc(50% - 215px + 16px))}
        .con-lateral .fab-foto{left:calc(50% - 284px)}
        @media (min-width:1400px){ .con-lateral .fab-foto{left:calc(50% - 314px)} }
        .fab-nueva{right:max(82px, calc(50% - 215px + 82px))}
        @media (min-width:900px){ .fab-nueva{right:calc(50% - 328px)} .con-lateral .fab-nueva{right:calc(50% - 438px)} }
        @media (min-width:1400px){ .fab-nueva{right:calc(50% - 358px)} .con-lateral .fab-nueva{right:calc(50% - 468px)} }
      `}</style>
          <button className="fab fab-foto" style={{paddingLeft:14,paddingRight:14}}
            onClick={()=>nuevo('servicio')} title="Problema de servicio">
            🛎️ Servicio
          </button>
          <button className="fab fab-nueva" onClick={()=>nuevo('unidad')}>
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
      <PdfListo p={pdfListo} onClose={()=>setPdfListo(null)}/>
    </div>
  );
}

export default FindingsScreen;

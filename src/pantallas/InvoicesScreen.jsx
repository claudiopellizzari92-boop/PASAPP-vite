// src/pantallas/InvoicesScreen.jsx — Porta al Sole (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
// 2026-12-01: las facturas (foto o PDF) suben directo a Cloudinary; se acepta PDF.
// 2026-12-01 (etapa 4): diseño nuevo (encabezado oscuro, filtros en pastillas, tarjetas y botones más grandes). Mismo funcionamiento.
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { aNumero, compressImage, soloDecimal, useAuth } from '../nucleo.jsx';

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
    // La factura sube directo a Cloudinary; se limita a 13 MB para que no tarde demasiado.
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

  // Sube la factura directo a Cloudinary con una firma del servidor. Devuelve
  // { url, paginas } o null si no se pudo (entonces va por el servidor).
  const subirDirecto = async (dataUrl, dest) => {
    try {
      const rf = await authFetch('/invoices/firma',{method:'POST',body:JSON.stringify({destino:dest})});
      if (!rf.ok) return null;
      const f = await rf.json();
      const fd = new FormData();
      fd.append('file', dataUrl);
      fd.append('api_key', f.apiKey);
      fd.append('timestamp', String(f.timestamp));
      fd.append('signature', f.signature);
      fd.append('folder', f.folder);
      fd.append('public_id', f.public_id);
      const ru = await fetch(`https://api.cloudinary.com/v1_1/${f.cloudName}/image/upload`, { method:'POST', body: fd });
      if (!ru.ok) return null;
      const up = await ru.json();
      return up.secure_url ? { url: up.secure_url, paginas: Math.max(1, Number(up.pages)||1) } : null;
    } catch { return null; }
  };

  const guardar = async () => {
    if (!photo || !vendor.trim() || !destino) return;
    setBusy(true); setErr('');
    try {
      const body = { vendor: vendor.trim(), destino, notes: notes.trim() };
      // El archivo sube DIRECTO a Cloudinary (el servidor en Vercel acepta como
      // máximo 4,5 MB por pedido). Si no se puede, se manda por el servidor como antes.
      const subido = await subirDirecto(photo, destino);
      if (subido) { body.photoUrl = subido.url; body.fileType = fileType; body.pageCount = subido.paginas; }
      else body.data = photo;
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
        <div style={{padding:'14px 14px 96px',display:'flex',flexDirection:'column',gap:14}}>

          {list===false&&(
            <div style={{background:'rgba(201,150,58,.06)',border:'1px dashed rgba(201,150,58,.3)',borderRadius:10,padding:'12px 14px',fontSize:11,color:'var(--muted)',lineHeight:1.5}}>
              ⚙️ Las facturas requieren actualizar el backend (tabla <code>invoices</code> + endpoints).
            </div>
          )}

          {/* ── Carga ── */}
          {list!==false&&(
            <div style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:16,padding:'14px'}}>
              {!photo?(
                <>
                  <div style={{display:'flex',gap:9}}>
                    {/* capture="environment" abre la cámara trasera directamente */}
                    <label style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:7,
                      padding:'20px 10px',borderRadius:14,border:'none',cursor:'pointer',background:'var(--gold)'}}>
                      <span style={{fontSize:30,lineHeight:1}}>📷</span>
                      <span style={{fontSize:14,fontWeight:700,color:'#1a1208',textAlign:'center'}}>Tomar foto</span>
                      <input type="file" accept="image/*" capture="environment" style={{display:'none'}}
                        onChange={e=>{ tomarFoto(e.target.files[0]); e.target.value=''; }}/>
                    </label>

                    {/* Sin capture: abre la galería o el explorador de archivos */}
                    <label style={{flex:1,display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:7,
                      padding:'20px 10px',borderRadius:14,border:'1.5px solid var(--border)',cursor:'pointer',background:'var(--bg)'}}>
                      <span style={{fontSize:30,lineHeight:1}}>📎</span>
                      <span style={{fontSize:14,fontWeight:700,color:'var(--text)',textAlign:'center'}}>PDF o imagen</span>
                      <input type="file" accept="image/*,application/pdf,.pdf" style={{display:'none'}}
                        onChange={e=>{ tomarFoto(e.target.files[0]); e.target.value=''; }}/>
                    </label>
                  </div>
                  <div style={{fontSize:12,color:'var(--muted)',textAlign:'center',marginTop:10,lineHeight:1.5}}>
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
                  <div className="hide-scroll" style={{display:'flex',gap:8,marginBottom:14,overflowX:'auto'}}>
                    {[{id:'all',label:'Todas',color:'var(--gold)'},...DESTINOS].map(f=>{
                      const on = filtro===f.id;
                      const n = f.id==='all' ? list.length : list.filter(x=>x.destino===f.id).length;
                      return (
                        <button key={f.id} onClick={()=>setFiltro(f.id)}
                          aria-pressed={on}
                          style={{height:36,padding:'0 14px',borderRadius:18,cursor:'pointer',fontSize:13,fontWeight:on?700:600,whiteSpace:'nowrap',flexShrink:0,fontFamily:'var(--sans)',
                            border:on?'1.5px solid transparent':'1.5px solid var(--border)',
                            background:on?'#1f170c':'var(--surface)',
                            color:on?'#f6f1e9':'var(--text)'}}>
                          {f.label} <span style={{fontWeight:500,opacity:.7}}>· {n}</span>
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
                                    border:'1px solid var(--border)',borderLeft:`4px solid ${destColor(inv.destino)}`,
                                    borderRadius:16,padding:'11px 12px',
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
                                      <div style={{fontSize:14,fontWeight:700,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
                                        {inv.vendor||'(sin proveedor)'} <span style={{fontSize:10,color:'var(--muted)',fontWeight:400}}>✎</span>
                                      </div>
                                      {inv.amountAwg!=null&&(
                                        <div style={{fontSize:13.5,fontWeight:800,color:'var(--gold)',marginTop:2}}>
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

export default InvoicesScreen;

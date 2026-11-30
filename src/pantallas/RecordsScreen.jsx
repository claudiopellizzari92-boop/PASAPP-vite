// src/pantallas/RecordsScreen.jsx — Porta al Sole (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
// 2026-12-01: el informe mensual sale como PDF de verdad (antes bajaba una página .html)
// 2026-12-01 (etapa 4): diseño nuevo (encabezado oscuro, filtros en pastillas, tarjetas y botones más grandes). Mismo funcionamiento.
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, SPECIAL, UNIT_IDS, aNumero, soloDecimal, uname, unameV, useAuth, vendidaHoy } from '../nucleo.jsx';
import { htmlAPdf, entregarPdf, bajarHtml, PdfListo } from '../pdfDesdeHtml.jsx';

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
  const [pdfListo, setPdfListo] = useState(null);   // PDF listo para compartir (celular)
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

  const [pdfBusy, setPdfBusy] = useState(false);
  const downloadPDF = async () => {
    if (pdfBusy) return;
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

    const nombre = `registros-${type}-${monthLabel.replace(/\s/g,'-')}`;
    setPdfBusy(true);
    try {
      const pdf = await htmlAPdf(html);
      entregarPdf(pdf, nombre+'.pdf', setPdfListo);
    } catch (e) {
      alert('No se pudo armar el PDF; se descarga la versión web.');
      bajarHtml(html, nombre+'.html');
    }
    setPdfBusy(false);
  };

  // ── Render ────────────────────────────────────────────────────
  return (
    <div style={{display:'flex',flexDirection:'column',height:'100%',overflow:'hidden'}}>
      <div className="rhead">
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:12,gap:8}}>
          <div className="header-title" style={{minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>Registros</div>
          {/* Tres botones con texto no entran en pantalla angosta: van como
              íconos, con el nombre en el title. flexShrink:0 evita que se
              pisen entre sí cuando falta espacio. */}
          <div style={{display:'flex',gap:6,position:'relative',alignItems:'center',flexShrink:0}}>
            {(()=>{
              const est = {background:'#2d2316',border:'1px solid #3a2f20',
                color:'#e8dcc4',width:40,height:40,borderRadius:10,display:'flex',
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
              style={{width:40,height:40,borderRadius:10,padding:0,display:'flex',alignItems:'center',background:'#2d2316',border:'1px solid #3a2f20',color:'#e8dcc4',
                justifyContent:'center',fontSize:18,fontWeight:700,lineHeight:1,flexShrink:0}}>⋯</button>}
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
        <div role="tablist" aria-label="Tipo de registro" style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:4,background:'#2d2316',borderRadius:12,padding:4,marginBottom:10}}>
          {[['agua','💧 Agua','#5dade2'],['luz','⚡ Luz','#f0c56b']].map(([id,lbl,col])=>{
            const on=type===id;
            return (
              <button key={id} role="tab" aria-selected={on}
                onClick={()=>{ setType(id); if(id==='luz'&&viewMode==='week'){ setViewMode('month'); setOffset(0); } }}
                style={{height:36,border:'none',borderRadius:9,cursor:'pointer',fontFamily:'var(--sans)',fontSize:13.5,fontWeight:700,
                  background:on?'#f7f2eb':'transparent',color:on?'#1a1208':'#cdbb9c',boxShadow:on?'0 1px 2px rgba(0,0,0,.25)':'none'}}>
                <span style={{color:on?col:'inherit',filter:on?'none':'grayscale(1)'}}>{lbl.split(' ')[0]}</span> {lbl.split(' ')[1]}
              </button>
            );
          })}
        </div>

        {/* View mode selector */}
        <div style={{display:'flex',gap:6,marginBottom:8}}>
          {(esLuz?['month','year']:['week','month','year']).map(m=>(
            <button key={m} aria-pressed={viewMode===m} onClick={()=>{setViewMode(m);setOffset(0);}} style={{
              flex:1,height:34,borderRadius:17,fontFamily:'var(--sans)',
              fontSize:13,fontWeight:viewMode===m?700:600,cursor:'pointer',transition:'all .12s',
              background:viewMode===m?'var(--gold)':'transparent',
              border:viewMode===m?'1.5px solid var(--gold)':'1.5px solid #3a2f20',
              color:viewMode===m?'#1a1208':'#cdbb9c',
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
        <div style={{fontSize:11.5,color:'#cdbb9c',textAlign:'center',marginTop:2}}>{periodSub()}</div>
        {/* Toggle vista comparativa */}
        <button onClick={()=>setShowCompare(c=>!c)} style={{
          width:'100%',marginTop:10,height:38,borderRadius:12,border:'1px solid',fontFamily:'var(--sans)',
          fontSize:13,fontWeight:700,cursor:'pointer',transition:'all .12s',
          display:'flex',alignItems:'center',justifyContent:'center',gap:7,
          background:showCompare?'rgba(217,164,65,.18)':'#2d2316',
          borderColor:showCompare?'rgba(217,164,65,.5)':'#3a2f20',
          color:showCompare?'#f0c56b':'#e8dcc4',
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
      <PdfListo p={pdfListo} onClose={()=>setPdfListo(null)}/>
    </div>
  );
}

export default RecordsScreen;

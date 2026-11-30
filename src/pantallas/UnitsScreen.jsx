// src/pantallas/UnitsScreen.jsx — Porta al Sole (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { D, Ic, NO_OPERATIVAS, NewTaskModal, PRIOS, SPECIAL, STATS, TaskDetailModal, UNIDADES_VENDIDAS, UNIT_IDS, esNoOperativa, pColor, parseHostawayCSV, parseHostawayCancellationsCSV, uname, useAuth, vendidaHoy } from '../nucleo.jsx';

const fechaLarga = iso => { const [y,m,d]=String(iso).slice(0,10).split('-').map(Number);
  return `${d} de ${['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'][m-1]} de ${y}`; };

// El condominio se calcula con la cuota fija: ni los pagos registrados ni un reintegro
// marcado "hoa" se suman de nuevo en los informes.
const esCondoHOA = (e) => e.category==='hoa' || /condominio|condominium/i.test(e.concept||'');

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

export default UnitsScreen;

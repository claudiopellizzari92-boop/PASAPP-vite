// src/pantallas/ReservationsScreen.jsx — Porta al Sole (separado de App.jsx el 2026-11-30, sin cambios de funcionamiento)
// 2026-12-01: el reporte mensual sale como PDF de verdad (antes abría la ventana de imprimir).
// 2026-12-01 (etapa 4): diseño nuevo (encabezado oscuro, filtros en pastillas, tarjetas y botones más grandes). Mismo funcionamiento.
// 2026-12-01: el cuadro de ocupación pasa a tarjetas (punto de color, «Ocupada · sale X», «Llega en N días», huésped).
import React, { useState, useEffect, useCallback, createContext, useContext } from 'react';
import { API, NO_OPERATIVAS, UNIDADES_VENDIDAS, UNIT_IDS, aNumero, esNoOperativa, isoLocal, parseHostawayCSV, parseHostawayCancellationsCSV, soloDecimal, uname, unameV, unidadActivaEn, unidadesDeListado, useAuth, vendidaHoy } from '../nucleo.jsx';
import { htmlAPdf, entregarPdf, bajarHtml, PdfListo } from '../pdfDesdeHtml.jsx';

// Días de ese mes (y, m = 0-11) en que la unidad fue tuya
const diasActivosMes = (uid, y, m) => {
  const dim = new Date(y, m+1, 0).getDate(); const v = UNIDADES_VENDIDAS[uid]; if (!v) return dim;
  let n = 0; for (let d=1; d<=dim; d++) if (isoLocal(new Date(y,m,d)) <= v) n++;
  return n;
};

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

/* RESERVATIONS SCREEN */
function ReservationsScreen() {
  const { user, reservations, setReservations, saveReservations, cancellations, setCancellations, saveCancellations, tasks:allTasks, expenses, fetchExpenses, addExpense, deleteExpense, updateExpense, deleteExpensesRange } = useAuth();
  const [pdfListo, setPdfListo] = useState(null);   // PDF listo para compartir (celular)
  const [pdfBusy,  setPdfBusy]  = useState(false);
  // Arma el PDF a partir del informe; si falla, baja la versión web como antes
  const armarPdf = async (html, nombre) => {
    setPdfBusy(true);
    try { entregarPdf(await htmlAPdf(html), nombre+'.pdf', setPdfListo); }
    catch (e) { alert('No se pudo armar el PDF; se descarga la versión web.'); bajarHtml(html, nombre+'.html'); }
    setPdfBusy(false);
  };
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
      <div style={{flexShrink:0,background:'#1a1208'}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,padding:'18px 14px 12px'}}>
          <div style={{fontFamily:'var(--serif)',fontSize:28,fontWeight:700,color:'#f7f2eb',lineHeight:1}}>Reservas</div>
          <label style={{display:'flex',alignItems:'center',gap:6,background:'#2d2316',color:'#e8dcc4',border:'1px solid #3a2f20',borderRadius:10,height:40,padding:'0 12px',fontSize:12.5,fontWeight:700,cursor:'pointer',flexShrink:0}}>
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
        <div style={{display:'grid',gridTemplateColumns:'repeat(4,minmax(0,1fr))',gap:8,padding:'0 14px 12px'}}>
          {[
            {n:occupiedNow.length+'/'+rentableActivas.length, l:'Ocupadas', c:'#9ed8b4'},
            {n:getMonthOcc('all',now.getFullYear(),now.getMonth())+'%', l:'Este mes', c:'#f0c56b'},
            {n:reservations.filter(r=>r.checkIn>=new Date(now.getFullYear(),0,1)).length, l:'En '+now.getFullYear(), c:'#e8dcc4'},
            {n:thisWeek.length, l:'Esta semana', c:'#ff8a7a'},
          ].map((k,i)=>(
            <div key={i} style={{background:'#2d2316',borderRadius:12,padding:'8px 10px',display:'flex',flexDirection:'column',minWidth:0}}>
              <span style={{fontSize:19,fontWeight:700,color:k.c,lineHeight:1.2,whiteSpace:'nowrap'}}>{k.n}</span>
              <span style={{fontSize:11,color:'#cdbb9c',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>{k.l}</span>
            </div>
          ))}
        </div>
        <div role="tablist" aria-label="Secciones de reservas" style={{display:'grid',gridTemplateColumns:`repeat(${isAdmin?3:2},minmax(0,1fr))`,gap:4,background:'#2d2316',borderRadius:12,padding:4,margin:'0 14px 14px'}}>
          {[['overview','Resumen'],['calendar','Calendario'],...(isAdmin?[['ingresos','Ingresos']]:[]  )].map(([id,lbl])=>{
            const on=activeTab===id;
            return (
              <button key={id} role="tab" aria-selected={on} onClick={()=>setActiveTab(id)} style={{
                height:36,border:'none',borderRadius:9,cursor:'pointer',fontFamily:'var(--sans)',fontSize:13.5,fontWeight:on?700:600,
                background:on?'#f7f2eb':'transparent',color:on?'#1a1208':'#cdbb9c',boxShadow:on?'0 1px 2px rgba(0,0,0,.25)':'none',
              }}>{lbl}</button>
            );
          })}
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
            <button disabled={pdfBusy} onClick={async ()=>{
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
              await armarPdf(html, `reporte-reservas-${y}-${String(m+1).padStart(2,'0')}`);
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
            <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(132px,1fr))',gap:8}}>
              {rentableUnits.map(uid=>{
                const DIA=1000*60*60*24;
                const res  = reservations.find(r=>r.unitId===uid&&r.checkIn<=viewDay&&r.checkOut>=viewDay);
                const occ  = !!res;
                const prox = !occ ? reservations.filter(r=>r.unitId===uid&&r.checkIn>viewDay).sort((a,b)=>a.checkIn-b.checkIn)[0] : null;
                const dias = prox ? Math.ceil((prox.checkIn-viewDay)/DIA) : null;
                const soon = dias!==null && dias<=3;
                const fC = d => d.toLocaleDateString('es',{day:'numeric',month:'short'}).replace('.','');
                const sale = res && res.checkOut.toDateString()===viewDay.toDateString();
                const txt = occ ? (sale?'Sale este día':`Ocupada · sale ${fC(res.checkOut)}`)
                  : soon ? (dias<=1?'Llega mañana':`Llega en ${dias} días`)
                  : prox ? `Libre · llega ${fC(prox.checkIn)}` : 'Libre';
                const col = occ ? 'var(--done)' : soon ? 'var(--gold)' : 'var(--muted)';
                const quien = occ ? (res.isOwner?'Propietario':res.guest) : soon ? (prox.isOwner?'Propietario':prox.guest) : '';
                return (
                  <div key={uid} style={{background:'var(--surface)',border:'1px solid var(--border)',borderRadius:14,padding:'10px 12px',display:'flex',flexDirection:'column',gap:3,minWidth:0}}>
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:6}}>
                      <span style={{fontFamily:'var(--serif)',fontSize:19,fontWeight:700,color:'var(--text)',lineHeight:1.1}}>{uname(uid)}</span>
                      <span style={{width:9,height:9,borderRadius:'50%',flexShrink:0,background:occ?'var(--done)':soon?'var(--gold)':'#c9b896'}}/>
                    </div>
                    <span style={{fontSize:11.5,fontWeight:700,color:col,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{txt}</span>
                    {quien&&<span style={{fontSize:11.5,color:'var(--muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{quien}</span>}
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
      {pdfBusy&&(
        <div role="status" style={{position:'fixed',left:'50%',bottom:'calc(var(--nav-h) + 22px)',transform:'translateX(-50%)',zIndex:990,background:'#1f170c',color:'#f6f1e9',borderRadius:22,padding:'11px 18px',fontSize:13.5,fontWeight:600,boxShadow:'0 6px 20px rgba(0,0,0,.3)',whiteSpace:'nowrap'}}>
          Preparando el PDF…
        </div>
      )}
      <PdfListo p={pdfListo} onClose={()=>setPdfListo(null)}/>
    </div>
  );
}

export default ReservationsScreen;

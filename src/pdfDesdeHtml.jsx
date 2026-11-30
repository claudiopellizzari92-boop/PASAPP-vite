// src/pdfDesdeHtml.jsx — Porta al Sole
// 2026-12-01: convierte los informes que antes bajaban como página web (.html)
// en un PDF de verdad, armado en el mismo celular o computadora.
//
// Cómo funciona: el informe se dibuja en una ventana invisible del ancho de una
// hoja A4, se "fotografía" página por página (html2canvas) y se arma el PDF
// (jsPDF). Los cortes de página se buscan entre tarjetas, filas o fotos, para no
// partir nada a la mitad. Se fotografía por partes porque el iPhone no permite
// imágenes gigantes en memoria.
//
// Uso en una pantalla:
//   const [pdfListo, setPdfListo] = useState(null);
//   const blob = await htmlAPdf(html);
//   entregarPdf(blob, 'nombre.pdf', setPdfListo);
//   ...
//   <PdfListo p={pdfListo} onClose={()=>setPdfListo(null)}/>
import React from 'react';

export const esMovil = () =>
  /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const esperar = ms => new Promise(r => setTimeout(r, ms));

export async function htmlAPdf(html, { ancho = 794, margenMm = 8 } = {}) {
  const [{ jsPDF }, h2cMod] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const html2canvas = h2cMod.default || h2cMod;

  // Sin el script que abría la ventana de imprimir
  const limpio = String(html).replace(/<script[\s\S]*?<\/script>/gi, '');

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.setAttribute('tabindex', '-1');
  Object.assign(iframe.style, { position: 'fixed', left: '-10000px', top: '0', width: ancho + 'px', height: '1400px', border: '0', background: '#fff' });
  document.body.appendChild(iframe);

  try {
    const d = iframe.contentDocument;
    d.open(); d.write(limpio); d.close();
    await Promise.race([new Promise(r => { if (d.readyState === 'complete') r(); else iframe.onload = r; }), esperar(4000)]);
    // Esperar fotos y letras
    await Promise.all([...d.images].map(img => img.complete ? null :
      new Promise(r => { img.onload = img.onerror = r; setTimeout(r, 10000); })));
    try { await Promise.race([d.fonts?.ready, esperar(3000)]); } catch (e) {}

    const raiz = d.documentElement;
    // Con la ventana bajita, scrollHeight mide solo el contenido (si no, suma la altura de la ventana y sale una hoja en blanco)
    iframe.style.height = '10px';
    await esperar(30);
    const altoTotal = Math.ceil(Math.max(raiz.scrollHeight, d.body.scrollHeight));
    iframe.style.height = altoTotal + 'px';
    await esperar(60);

    // Alto útil de cada hoja, en píxeles del informe
    const W = 210, H = 297;
    const altoHojaPx = Math.floor(ancho * (H - 2 * margenMm) / W);

    // Bloques que conviene no partir (tarjetas, filas, fotos, títulos)
    const bloques = [];
    raiz.querySelectorAll('body *').forEach(el => {
      const r = el.getBoundingClientRect();
      if (r.height >= 6 && r.height <= altoHojaPx * 0.85) bloques.push([r.top, r.bottom]);
    });
    const corta = y => bloques.reduce((n, [t, b]) => n + (t < y - 1 && b > y + 1 ? 1 : 0), 0);
    const candidatos = [...new Set(bloques.map(([, b]) => Math.ceil(b)))].sort((a, b) => a - b);

    // Elegir los cortes
    const cortes = [0];
    let inicio = 0;
    while (altoTotal - inicio > altoHojaPx) {
      const objetivo = inicio + altoHojaPx;
      const minimo = inicio + altoHojaPx * 0.45;
      let mejor = null;
      for (let i = candidatos.length - 1; i >= 0; i--) {
        const y = candidatos[i];
        if (y > objetivo) continue;
        if (y < minimo) break;
        if (corta(y) === 0) { mejor = y; break; }
      }
      if (mejor === null) mejor = objetivo; // no hubo un lugar limpio: se corta igual
      cortes.push(mejor);
      inicio = mejor;
    }
    cortes.push(altoTotal);

    // Color de fondo del informe para los márgenes
    const fondo = getComputedStyle(d.body).backgroundColor;
    const rgb = (fondo.match(/\d+/g) || [255, 255, 255]).slice(0, 3).map(Number);
    const transparente = /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)|transparent/.test(fondo);

    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const escala = Math.min(2, (window.devicePixelRatio || 1) * 1.25);
    for (let i = 0; i < cortes.length - 1; i++) {
      const y0 = cortes[i], alto = Math.max(1, cortes[i + 1] - y0);
      const canvas = await html2canvas(raiz, {
        x: 0, y: y0, width: ancho, height: alto,
        windowWidth: ancho, windowHeight: altoTotal,
        scale: escala, useCORS: true, logging: false,
        backgroundColor: transparente ? '#ffffff' : null,
      });
      if (i > 0) doc.addPage();
      if (!transparente) { doc.setFillColor(...rgb); doc.rect(0, 0, W, H, 'F'); }
      doc.addImage(canvas.toDataURL('image/jpeg', 0.86), 'JPEG', 0, margenMm, W, alto * W / ancho, undefined, 'FAST');
      canvas.width = canvas.height = 0; // liberar memoria (importante en iPhone)
    }
    return doc.output('blob');
  } finally {
    iframe.remove();
  }
}

// En celular deja el PDF listo para compartir (el menú Compartir necesita un
// toque directo); en computadora lo descarga.
export function entregarPdf(blob, nombre, setPdfListo) {
  const file = new File([blob], nombre, { type: 'application/pdf' });
  if (esMovil()) {
    setPdfListo({ file, url: URL.createObjectURL(blob), nombre });
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
}

// Si algo falla, se baja la página web como antes (para no quedarse sin informe)
export function bajarHtml(html, nombre) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
}

export function PdfListo({ p, onClose }) {
  if (!p) return null;
  const compartir = async () => {
    try {
      if (navigator.canShare && navigator.canShare({ files: [p.file] })) {
        await navigator.share({ files: [p.file], title: p.nombre });
        onClose(); return;
      }
    } catch (e) { if (e?.name === 'AbortError') return; }
    window.open(p.url, '_blank');
  };
  return (
    <div className="overlay" style={{ alignItems: 'center', justifyContent: 'center' }} onClick={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label="PDF listo" style={{ background: 'var(--surface)', borderRadius: 18, padding: '22px 18px 16px', maxWidth: 340, width: '90%', textAlign: 'center', margin: '0 auto' }}>
        <div style={{ fontSize: 34, marginBottom: 6 }}>📄</div>
        <div style={{ fontSize: 22, fontWeight: 700, fontFamily: 'var(--serif)', marginBottom: 4, color: 'var(--text)' }}>PDF listo</div>
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 16, wordBreak: 'break-all' }}>{p.nombre}</div>
        <button onClick={compartir}
          style={{ width: '100%', minHeight: 48, border: 'none', borderRadius: 12, background: 'var(--gold)', color: '#1a1208', fontWeight: 700, fontSize: 15, cursor: 'pointer', marginBottom: 8, fontFamily: 'var(--sans)' }}>
          Compartir / Guardar
        </button>
        <button onClick={() => window.open(p.url, '_blank')}
          style={{ width: '100%', minHeight: 44, borderRadius: 12, background: 'transparent', border: '1.5px solid var(--border)', color: 'var(--text)', fontSize: 14, fontWeight: 600, cursor: 'pointer', marginBottom: 6, fontFamily: 'var(--sans)' }}>
          Ver PDF
        </button>
        <button onClick={onClose}
          style={{ background: 'none', border: 'none', color: 'var(--muted)', fontSize: 13, cursor: 'pointer', padding: 8, fontFamily: 'var(--sans)' }}>Cerrar</button>
      </div>
    </div>
  );
}

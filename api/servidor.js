// api/servidor.js — Porta al Sole · 2026-12-01
// Puerta de entrada al servidor de la app dentro de Vercel (antes estaba en Render).
// vercel.json manda acá todas las direcciones /api/… que no tienen archivo propio
// (por ejemplo /api/tasks/5 o /api/auth/login), con la ruta original en «__ruta».
// Aquí se reconstruye la dirección original y se le pasa al servidor (api/_servidor.js).
import app from './_servidor.js';

export default function handler(req, res) {
  const u = new URL(req.url, 'http://local');
  const ruta = u.searchParams.get('__ruta');
  if (ruta !== null) {
    u.searchParams.delete('__ruta');
    const resto = u.searchParams.toString();
    req.url = '/api/' + ruta.replace(/^\/+/, '') + (resto ? '?' + resto : '');
  }
  return app(req, res);
}

// api/[...ruta].js — Porta al Sole · 2026-12-01
// Puerta de entrada al servidor de la app dentro de Vercel (antes estaba en Render).
// Atiende todas las direcciones /api/… que no tienen archivo propio (tareas, usuarios,
// reservas, gastos, facturas, accesos…). El servidor completo está en api/_servidor.js,
// que se genera desde la carpeta servidor/.
import app from './_servidor.js';

export default app;

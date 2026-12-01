/**
 * Avisos en el celular (notificaciones) — 2026-12-01
 *
 *   GET    /api/avisos/clave       → clave pública para suscribir el celular
 *   POST   /api/avisos/suscribir   → guarda la suscripción de este celular
 *   DELETE /api/avisos/suscribir   → la borra (desactivar avisos en este celular)
 *   POST   /api/avisos/prueba      → manda un aviso de prueba a uno mismo
 *   GET    /api/avisos/manana      → (cron de Vercel, 7 a. m. Aruba) resumen de la mañana
 *
 * Avisos que se mandan:
 *   · Resumen de la mañana para Ricardo: revisiones entre huéspedes, PIN para cambiar hoy, tareas vencidas.
 *   · Huésped llega con algo pendiente (a los dos): casa que recibe huésped hoy con tarea urgente abierta.
 *   · Tarea completada (a Claudio): cuando Ricardo cierra una tarea urgente (ver routes/tasks.ts).
 *
 * Las claves del envío (VAPID) se generan solas la primera vez y se guardan en la base.
 */
import { Router, type IRouter } from "express";
import type { Request } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import webpush from "web-push";
import { logger } from "../lib/logger";
import type { JwtPayload } from "../lib/auth";

const router: IRouter = Router();
/** Rutas sin sesión (las llama el cron de Vercel con CRON_SECRET) */
export const avisosCron: IRouter = Router();
const userOf = (req: Request): JwtPayload | undefined => (req as Request & { user?: JwtPayload }).user;
const rowsOf = (r: unknown): any[] => (r as any)?.rows ?? (r as any) ?? [];
const TZ = "America/Aruba";

// ── Tablas y claves ──────────────────────────────────────────────
let preparado: Promise<{ publica: string; privada: string }> | null = null;
function preparar() {
  if (!preparado) {
    preparado = (async () => {
      await db.execute(sql`CREATE TABLE IF NOT EXISTS avisos_config (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)`);
      await db.execute(sql`CREATE TABLE IF NOT EXISTS avisos_suscripciones (
        endpoint TEXT PRIMARY KEY, username TEXT NOT NULL, datos JSONB NOT NULL,
        creado TIMESTAMPTZ NOT NULL DEFAULT now(), ultimo_ok TIMESTAMPTZ)`);
      const nuevas = webpush.generateVAPIDKeys();
      await db.execute(sql`INSERT INTO avisos_config (clave, valor) VALUES ('vapid', ${JSON.stringify(nuevas)}) ON CONFLICT (clave) DO NOTHING`);
      const r = rowsOf(await db.execute(sql`SELECT valor FROM avisos_config WHERE clave = 'vapid'`))[0];
      const k = JSON.parse(r.valor);
      webpush.setVapidDetails("mailto:avisos@portaalsole.app", k.publicKey, k.privateKey);
      return { publica: k.publicKey, privada: k.privateKey };
    })().catch(e => { preparado = null; throw e; });
  }
  return preparado;
}

/** Manda un aviso a todos los celulares de esas personas. Nunca falla hacia afuera. */
export async function avisar(usernames: string[], aviso: { title: string; body: string; url?: string; tag?: string }) {
  try {
    await preparar();
    const subs = rowsOf(await db.execute(sql`SELECT endpoint, datos FROM avisos_suscripciones WHERE username = ANY(${sql.raw(`ARRAY[${usernames.map(u => `'${u.replace(/'/g, "''")}'`).join(",")}]::text[]`)})`));
    let enviados = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification(s.datos, JSON.stringify({ url: "/", ...aviso }), { TTL: 60 * 60 * 12 });
        enviados++;
        await db.execute(sql`UPDATE avisos_suscripciones SET ultimo_ok = now() WHERE endpoint = ${s.endpoint}`);
      } catch (e: any) {
        // 404/410: el celular ya no acepta avisos (se desinstaló o se quitó el permiso)
        if (e?.statusCode === 404 || e?.statusCode === 410) await db.execute(sql`DELETE FROM avisos_suscripciones WHERE endpoint = ${s.endpoint}`);
        else logger.warn({ err: String(e?.body || e) }, "Aviso no enviado");
      }
    }
    return enviados;
  } catch (err) {
    logger.error({ err }, "Error enviando avisos");
    return 0;
  }
}

// ── Rutas para la app ────────────────────────────────────────────
router.get("/avisos/clave", async (_req, res): Promise<void> => {
  try { const k = await preparar(); res.json({ clave: k.publica }); }
  catch (err) { logger.error({ err }, "Error claves avisos"); res.status(500).json({ error: "No se pudieron preparar los avisos" }); }
});

router.post("/avisos/suscribir", async (req, res): Promise<void> => {
  const user = userOf(req);
  const s = req.body?.suscripcion;
  if (!user || !s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) { res.status(400).json({ error: "Suscripción inválida" }); return; }
  try {
    await preparar();
    await db.execute(sql`INSERT INTO avisos_suscripciones (endpoint, username, datos) VALUES (${s.endpoint}, ${user.username}, ${JSON.stringify(s)}::jsonb)
      ON CONFLICT (endpoint) DO UPDATE SET username = EXCLUDED.username, datos = EXCLUDED.datos`);
    res.json({ ok: true });
  } catch (err) { logger.error({ err }, "Error suscribiendo"); res.status(500).json({ error: "No se pudo activar" }); }
});

router.delete("/avisos/suscribir", async (req, res): Promise<void> => {
  const endpoint = req.body?.endpoint;
  if (!endpoint) { res.status(400).json({ error: "Falta el celular" }); return; }
  try { await preparar(); await db.execute(sql`DELETE FROM avisos_suscripciones WHERE endpoint = ${endpoint}`); res.json({ ok: true }); }
  catch (err) { logger.error({ err }, "Error desuscribiendo"); res.status(500).json({ error: "No se pudo desactivar" }); }
});

router.post("/avisos/prueba", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }
  const n = await avisar([user.username], { title: "Porta al Sole", body: "✅ Los avisos funcionan en este celular.", tag: "prueba" });
  res.json({ ok: n > 0, enviados: n });
});

// ── Resumen de la mañana (cron) ──────────────────────────────────
const iso = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const sumar = (s: string, n: number) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const nombre = (u: number) => (u === 100 ? "Recepción" : u === 101 ? "Áreas Comunes" : `PAS ${u}`);

async function pinesDeHoy(hoy: string, reservas: { unit_id: number; ci: string; co: string }[]) {
  // Los PIN del mes viven en Upstash (api/pines.js). Se pide «para cambiar hoy» igual que en la app:
  // primer día sin huésped durmiendo.
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return [] as number[];
  try {
    const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(["HGETALL", `pines:${hoy.slice(0, 7)}`]) });
    const h: string[] = (await r.json()).result || [];
    const out: number[] = [];
    for (let i = 0; i < h.length; i += 2) {
      const p = JSON.parse(h[i + 1]);
      if (p.confirmado) continue;
      const rs = reservas.filter(x => x.unit_id === Number(p.unitId));
      if (!rs.some(x => x.ci < hoy && x.co > hoy)) out.push(Number(p.unitId)); // hoy no duerme nadie
    }
    return out.sort((a, b) => a - b);
  } catch { return []; }
}

avisosCron.get("/avisos/manana", async (req, res): Promise<void> => {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || "";
  if (!secret || (auth !== `Bearer ${secret}` && req.query.secret !== secret)) { res.status(401).json({ error: "No autorizado" }); return; }
  try {
    const hoy = iso(new Date());
    const reservas = rowsOf(await db.execute(sql`
      SELECT unit_id, to_char(check_in AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS ci, to_char(check_out AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS co
      FROM reservations
      WHERE check_out >= (now() - interval '2 days') AND check_in <= (now() + interval '62 days')`)) as { unit_id: number; ci: string; co: string }[];
    const tareas = rowsOf(await db.execute(sql`SELECT id, unit_id, title, priority, status, due_date FROM tasks WHERE status <> 'completado'`));

    // Revisiones entre huéspedes de hoy (salidas o entradas)
    const casasRevision = [...new Set(reservas.filter(r => r.co === hoy || r.ci === hoy).map(r => r.unit_id))].sort((a, b) => a - b);
    const pines = await pinesDeHoy(hoy, reservas);
    const vencidas = tareas.filter(t => t.due_date && String(t.due_date).slice(0, 10) < hoy).length;

    const partes: string[] = [];
    if (casasRevision.length) partes.push(`${casasRevision.length} ${casasRevision.length > 1 ? "revisiones" : "revisión"} entre huéspedes (${casasRevision.map(nombre).join(", ")})`);
    if (pines.length) partes.push(`${pines.length} PIN para cambiar (${pines.map(nombre).join(", ")})`);
    if (vencidas) partes.push(`${vencidas} tarea${vencidas > 1 ? "s" : ""} vencida${vencidas > 1 ? "s" : ""}`);
    let resumen = 0;
    if (partes.length) resumen = await avisar(["ricardo"], { title: "☀️ Buenos días, Ricardo", body: "Hoy: " + partes.join(" · ") + ".", tag: `manana-${hoy}` });

    // Huésped llega hoy a una casa con tarea urgente abierta → a los dos
    const llegan = [...new Set(reservas.filter(r => r.ci === hoy).map(r => r.unit_id))];
    let alertas = 0;
    for (const u of llegan) {
      const urg = tareas.filter(t => t.unit_id === u && t.priority === "urgente");
      if (!urg.length) continue;
      alertas += await avisar(["ricardo", "admin"], {
        title: `⚠️ ${nombre(u)} recibe huésped hoy`,
        body: urg.length === 1 ? `Tiene una tarea urgente abierta: ${urg[0].title}` : `Tiene ${urg.length} tareas urgentes abiertas: ${urg.slice(0, 3).map(t => t.title).join(" · ")}`,
        tag: `llega-${u}-${hoy}`,
      });
    }
    res.json({ ok: true, hoy, resumen, alertas, partes });
  } catch (err) {
    logger.error({ err }, "Error en el resumen de la mañana");
    res.status(500).json({ error: "Error en el resumen de la mañana" });
  }
});

export default router;

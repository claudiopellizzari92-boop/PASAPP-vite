// api/_servidor.js — GENERADO desde la carpeta servidor/ con «node servidor/build.mjs». No editar a mano.
// Es el servidor de la app (antes en Render), ahora dentro de Vercel.
var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// servidor/app.ts
import express from "express";
import cors from "cors";

// servidor/routes/index.ts
import { Router as Router16 } from "express";

// servidor/routes/health.ts
import { Router } from "express";

// servidor/api-zod/generated/api.ts
import * as zod from "zod";
var HealthCheckResponse = zod.object({
  status: zod.string()
});
var LoginBody = zod.object({
  username: zod.string(),
  password: zod.string()
});
var LoginResponse = zod.object({
  token: zod.string(),
  user: zod.object({
    id: zod.number(),
    username: zod.string(),
    displayName: zod.string()
  })
});
var GetMeResponse = zod.object({
  id: zod.number(),
  username: zod.string(),
  displayName: zod.string()
});
var ListTasksResponseItem = zod.object({
  id: zod.number(),
  unitId: zod.number(),
  level: zod.enum(["N1", "N2", "N3"]),
  category: zod.string(),
  title: zod.string(),
  description: zod.string(),
  priority: zod.enum(["urgente", "normal", "programado"]),
  type: zod.enum(["preventivo", "reparacion"]),
  status: zod.enum(["pendiente", "en_proceso", "completado"]),
  assignee: zod.string(),
  createdAt: zod.string(),
  dueDate: zod.string(),
  history: zod.array(
    zod.object({
      date: zod.string(),
      action: zod.string(),
      user: zod.string()
    })
  ),
  photoStart: zod.string().nullish(),
  photoComplete: zod.string().nullish(),
  photosStart: zod.array(zod.string()).nullish(),
  photosComplete: zod.array(zod.string()).nullish()
});
var ListTasksResponse = zod.array(ListTasksResponseItem);
var CreateTaskBody = zod.object({
  unitId: zod.number(),
  level: zod.enum(["N1", "N2", "N3"]),
  category: zod.string(),
  title: zod.string(),
  description: zod.string(),
  priority: zod.enum(["urgente", "normal", "programado"]),
  type: zod.enum(["preventivo", "reparacion"]),
  status: zod.enum(["pendiente", "en_proceso", "completado"]),
  assignee: zod.string(),
  dueDate: zod.string()
});
var UpdateTaskParams = zod.object({
  id: zod.coerce.number()
});
var UpdateTaskBody = zod.object({
  status: zod.enum(["pendiente", "en_proceso", "completado"]).optional(),
  priority: zod.enum(["urgente", "normal", "programado"]).optional(),
  assignee: zod.string().optional(),
  dueDate: zod.string().optional(),
  photosStart: zod.array(zod.string()).optional(),
  photosComplete: zod.array(zod.string()).optional()
});
var UpdateTaskResponse = zod.object({
  id: zod.number(),
  unitId: zod.number(),
  level: zod.enum(["N1", "N2", "N3"]),
  category: zod.string(),
  title: zod.string(),
  description: zod.string(),
  priority: zod.enum(["urgente", "normal", "programado"]),
  type: zod.enum(["preventivo", "reparacion"]),
  status: zod.enum(["pendiente", "en_proceso", "completado"]),
  assignee: zod.string(),
  createdAt: zod.string(),
  dueDate: zod.string(),
  history: zod.array(
    zod.object({
      date: zod.string(),
      action: zod.string(),
      user: zod.string()
    })
  ),
  photoStart: zod.string().nullish(),
  photoComplete: zod.string().nullish(),
  photosStart: zod.array(zod.string()).nullish(),
  photosComplete: zod.array(zod.string()).nullish()
});
var DeleteTaskParams = zod.object({
  id: zod.coerce.number()
});
var UploadTaskPhotoParams = zod.object({
  id: zod.coerce.number()
});
var UploadTaskPhotoQueryParams = zod.object({
  type: zod.enum(["start", "complete"])
});
var UploadTaskPhotoBody = zod.object({
  photo: zod.instanceof(File).optional()
});
var UploadTaskPhotoResponse = zod.object({
  id: zod.number(),
  unitId: zod.number(),
  level: zod.enum(["N1", "N2", "N3"]),
  category: zod.string(),
  title: zod.string(),
  description: zod.string(),
  priority: zod.enum(["urgente", "normal", "programado"]),
  type: zod.enum(["preventivo", "reparacion"]),
  status: zod.enum(["pendiente", "en_proceso", "completado"]),
  assignee: zod.string(),
  createdAt: zod.string(),
  dueDate: zod.string(),
  history: zod.array(
    zod.object({
      date: zod.string(),
      action: zod.string(),
      user: zod.string()
    })
  ),
  photoStart: zod.string().nullish(),
  photoComplete: zod.string().nullish(),
  photosStart: zod.array(zod.string()).nullish(),
  photosComplete: zod.array(zod.string()).nullish()
});
var ListUsersResponseItem = zod.object({
  id: zod.number(),
  username: zod.string(),
  displayName: zod.string()
});
var ListUsersResponse = zod.array(ListUsersResponseItem);
var CreateUserBody = zod.object({
  username: zod.string(),
  password: zod.string(),
  displayName: zod.string()
});
var UpdateUserParams = zod.object({
  id: zod.coerce.number()
});
var UpdateUserBody = zod.object({
  password: zod.string().optional(),
  displayName: zod.string().optional()
});
var UpdateUserResponse = zod.object({
  id: zod.number(),
  username: zod.string(),
  displayName: zod.string()
});
var DeleteUserParams = zod.object({
  id: zod.coerce.number()
});
var AddTaskNoteParams = zod.object({
  id: zod.coerce.number()
});
var AddTaskNoteBody = zod.object({
  note: zod.string(),
  user: zod.string()
});
var AddTaskNoteResponse = zod.object({
  id: zod.number(),
  unitId: zod.number(),
  level: zod.enum(["N1", "N2", "N3"]),
  category: zod.string(),
  title: zod.string(),
  description: zod.string(),
  priority: zod.enum(["urgente", "normal", "programado"]),
  type: zod.enum(["preventivo", "reparacion"]),
  status: zod.enum(["pendiente", "en_proceso", "completado"]),
  assignee: zod.string(),
  createdAt: zod.string(),
  dueDate: zod.string(),
  history: zod.array(
    zod.object({
      date: zod.string(),
      action: zod.string(),
      user: zod.string()
    })
  ),
  photoStart: zod.string().nullish(),
  photoComplete: zod.string().nullish(),
  photosStart: zod.array(zod.string()).nullish(),
  photosComplete: zod.array(zod.string()).nullish()
});

// servidor/routes/health.ts
var router = Router();
router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});
var health_default = router;

// servidor/routes/auth.ts
import { Router as Router2 } from "express";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";

// servidor/db/index.ts
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";

// servidor/db/schema/index.ts
var schema_exports = {};
__export(schema_exports, {
  insertTaskSchema: () => insertTaskSchema,
  insertUserSchema: () => insertUserSchema,
  measurementsTable: () => measurementsTable,
  tasksTable: () => tasksTable,
  usersTable: () => usersTable
});

// servidor/db/schema/tasks.ts
import { pgTable, text, serial, integer, json } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
var tasksTable = pgTable("tasks", {
  id: serial("id").primaryKey(),
  unitId: integer("unit_id").notNull(),
  level: text("level").notNull(),
  category: text("category").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  priority: text("priority").notNull().default("normal"),
  type: text("type").notNull().default("reparacion"),
  status: text("status").notNull().default("pendiente"),
  assignee: text("assignee").notNull().default(""),
  createdAt: text("created_at").notNull(),
  dueDate: text("due_date").notNull().default(""),
  history: json("history").$type().notNull().default([]),
  photoStart: text("photo_start"),
  photoComplete: text("photo_complete"),
  photosStart: json("photos_start").$type().default([]),
  photosComplete: json("photos_complete").$type().default([])
});
var insertTaskSchema = createInsertSchema(tasksTable).omit({ id: true });

// servidor/db/schema/users.ts
import { pgTable as pgTable2, text as text2, serial as serial2, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema as createInsertSchema2 } from "drizzle-zod";
var usersTable = pgTable2("users", {
  id: serial2("id").primaryKey(),
  username: text2("username").notNull().unique(),
  passwordHash: text2("password_hash").notNull(),
  displayName: text2("display_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow()
});
var insertUserSchema = createInsertSchema2(usersTable).omit({ id: true, createdAt: true });

// servidor/db/schema/measurements.ts
import { pgTable as pgTable3, serial as serial3, integer as integer2, text as text3, real, timestamp as timestamp2 } from "drizzle-orm/pg-core";
var measurementsTable = pgTable3("measurements", {
  id: serial3("id").primaryKey(),
  unitId: integer2("unit_id").notNull(),
  type: text3("type").notNull(),
  week: text3("week").notNull(),
  value: real("value").notNull(),
  recordedAt: timestamp2("recorded_at", { withTimezone: true }).notNull().defaultNow()
});

// servidor/db/index.ts
var { Pool } = pg;
var connectionString = process.env.CUSTOM_DATABASE_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?"
  );
}
var pool = new Pool({ connectionString, max: 3, idleTimeoutMillis: 1e4, connectionTimeoutMillis: 1e4 });
var db = drizzle(pool, { schema: schema_exports });

// servidor/lib/auth.ts
import jwt from "jsonwebtoken";
var SECRET = process.env.SESSION_SECRET ?? "porta-al-sole-secret";
function signToken(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: "30d" });
}
function verifyToken(token) {
  try {
    return jwt.verify(token, SECRET);
  } catch {
    return null;
  }
}
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const token = header.slice(7);
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: "Token inv\xE1lido o expirado" });
    return;
  }
  req.user = payload;
  next();
}
function requireAdmin(req, res, next) {
  const user = req.user;
  if (!user || user.username !== "admin") {
    res.status(403).json({ error: "Acceso solo para administradores" });
    return;
  }
  next();
}

// servidor/routes/auth.ts
var router2 = Router2();
router2.post("/auth/login", async (req, res) => {
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Datos inv\xE1lidos" });
    return;
  }
  const { username, password } = parsed.data;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.username, username.toLowerCase().trim()));
  if (!user) {
    res.status(401).json({ error: "Usuario o contrase\xF1a incorrectos" });
    return;
  }
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: "Usuario o contrase\xF1a incorrectos" });
    return;
  }
  const token = signToken({
    userId: user.id,
    username: user.username,
    displayName: user.displayName
  });
  req.log.info({ username: user.username }, "User logged in");
  res.json(
    LoginResponse.parse({
      token,
      user: { id: user.id, username: user.username, displayName: user.displayName }
    })
  );
});
router2.get("/auth/me", requireAuth, async (req, res) => {
  const { userId } = req.user;
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  if (!user) {
    res.status(401).json({ error: "Usuario no encontrado" });
    return;
  }
  res.json(
    GetMeResponse.parse({
      id: user.id,
      username: user.username,
      displayName: user.displayName
    })
  );
});
var auth_default = router2;

// servidor/routes/avisos.ts
import { Router as Router3 } from "express";
import { sql } from "drizzle-orm";
import webpush from "web-push";

// servidor/lib/logger.ts
var escribir = (nivel, a, b) => {
  const msg = typeof a === "string" ? a : b ?? "";
  const extra = typeof a === "object" && a ? { ...a } : void 0;
  if (extra && extra.err instanceof Error) extra.err = String(extra.err?.stack || extra.err);
  if (nivel === "info" && process.env.LOG_LEVEL !== "info") return;
  console[nivel === "info" ? "log" : nivel](`[servidor] ${msg}`, extra ? JSON.stringify(extra) : "");
};
var logger = {
  info: (a, b) => escribir("info", a, b),
  warn: (a, b) => escribir("warn", a, b),
  error: (a, b) => escribir("error", a, b),
  debug: (_a, _b) => {
  },
  child: () => logger
};

// servidor/routes/avisos.ts
var router3 = Router3();
var avisosCron = Router3();
var userOf = (req) => req.user;
var rowsOf = (r) => r?.rows ?? r ?? [];
var TZ = "America/Aruba";
var preparado = null;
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
    })().catch((e) => {
      preparado = null;
      throw e;
    });
  }
  return preparado;
}
async function avisar(usernames, aviso) {
  try {
    await preparar();
    const subs = rowsOf(await db.execute(sql`SELECT endpoint, datos FROM avisos_suscripciones WHERE username = ANY(${sql.raw(`ARRAY[${usernames.map((u) => `'${u.replace(/'/g, "''")}'`).join(",")}]::text[]`)})`));
    let enviados = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification(s.datos, JSON.stringify({ url: "/", ...aviso }), { TTL: 60 * 60 * 12 });
        enviados++;
        await db.execute(sql`UPDATE avisos_suscripciones SET ultimo_ok = now() WHERE endpoint = ${s.endpoint}`);
      } catch (e) {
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
router3.get("/avisos/clave", async (_req, res) => {
  try {
    const k = await preparar();
    res.json({ clave: k.publica });
  } catch (err) {
    logger.error({ err }, "Error claves avisos");
    res.status(500).json({ error: "No se pudieron preparar los avisos" });
  }
});
router3.post("/avisos/suscribir", async (req, res) => {
  const user = userOf(req);
  const s = req.body?.suscripcion;
  if (!user || !s?.endpoint || !s?.keys?.p256dh || !s?.keys?.auth) {
    res.status(400).json({ error: "Suscripci\xF3n inv\xE1lida" });
    return;
  }
  try {
    await preparar();
    await db.execute(sql`INSERT INTO avisos_suscripciones (endpoint, username, datos) VALUES (${s.endpoint}, ${user.username}, ${JSON.stringify(s)}::jsonb)
      ON CONFLICT (endpoint) DO UPDATE SET username = EXCLUDED.username, datos = EXCLUDED.datos`);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Error suscribiendo");
    res.status(500).json({ error: "No se pudo activar" });
  }
});
router3.delete("/avisos/suscribir", async (req, res) => {
  const endpoint = req.body?.endpoint;
  if (!endpoint) {
    res.status(400).json({ error: "Falta el celular" });
    return;
  }
  try {
    await preparar();
    await db.execute(sql`DELETE FROM avisos_suscripciones WHERE endpoint = ${endpoint}`);
    res.json({ ok: true });
  } catch (err) {
    logger.error({ err }, "Error desuscribiendo");
    res.status(500).json({ error: "No se pudo desactivar" });
  }
});
router3.post("/avisos/prueba", async (req, res) => {
  const user = userOf(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const n = await avisar([user.username], { title: "Porta al Sole", body: "\u2705 Los avisos funcionan en este celular.", tag: "prueba" });
  res.json({ ok: n > 0, enviados: n });
});
var iso = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
var nombre = (u) => u === 100 ? "Recepci\xF3n" : u === 101 ? "\xC1reas Comunes" : `PAS ${u}`;
async function pinesDeHoy(hoy, reservas) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return [];
  try {
    const r = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(["HGETALL", `pines:${hoy.slice(0, 7)}`]) });
    const h = (await r.json()).result || [];
    const out = [];
    for (let i = 0; i < h.length; i += 2) {
      const p = JSON.parse(h[i + 1]);
      if (p.confirmado) continue;
      const rs = reservas.filter((x) => x.unit_id === Number(p.unitId));
      if (!rs.some((x) => x.ci < hoy && x.co > hoy)) out.push(Number(p.unitId));
    }
    return out.sort((a, b) => a - b);
  } catch {
    return [];
  }
}
avisosCron.get("/avisos/manana", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization || "";
  if (!secret || auth !== `Bearer ${secret}` && req.query.secret !== secret) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  try {
    const hoy = iso(/* @__PURE__ */ new Date());
    const reservas = rowsOf(await db.execute(sql`
      SELECT unit_id, to_char(check_in AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS ci, to_char(check_out AT TIME ZONE ${TZ}, 'YYYY-MM-DD') AS co
      FROM reservations
      WHERE check_out >= (now() - interval '2 days') AND check_in <= (now() + interval '62 days')`));
    const tareas = rowsOf(await db.execute(sql`SELECT id, unit_id, title, priority, status, due_date FROM tasks WHERE status <> 'completado'`));
    const casasRevision = [...new Set(reservas.filter((r) => r.co === hoy || r.ci === hoy).map((r) => r.unit_id))].sort((a, b) => a - b);
    const pines = await pinesDeHoy(hoy, reservas);
    const vencidas = tareas.filter((t) => t.due_date && String(t.due_date).slice(0, 10) < hoy).length;
    const partes = [];
    if (casasRevision.length) partes.push(`${casasRevision.length} ${casasRevision.length > 1 ? "revisiones" : "revisi\xF3n"} entre hu\xE9spedes (${casasRevision.map(nombre).join(", ")})`);
    if (pines.length) partes.push(`${pines.length} PIN para cambiar (${pines.map(nombre).join(", ")})`);
    if (vencidas) partes.push(`${vencidas} tarea${vencidas > 1 ? "s" : ""} vencida${vencidas > 1 ? "s" : ""}`);
    let resumen = 0;
    if (partes.length) resumen = await avisar(["ricardo"], { title: "\u2600\uFE0F Buenos d\xEDas, Ricardo", body: "Hoy: " + partes.join(" \xB7 ") + ".", tag: `manana-${hoy}` });
    const llegan = [...new Set(reservas.filter((r) => r.ci === hoy).map((r) => r.unit_id))];
    let alertas = 0;
    for (const u of llegan) {
      const urg = tareas.filter((t) => t.unit_id === u && t.priority === "urgente");
      if (!urg.length) continue;
      alertas += await avisar(["ricardo", "admin"], {
        title: `\u26A0\uFE0F ${nombre(u)} recibe hu\xE9sped hoy`,
        body: urg.length === 1 ? `Tiene una tarea urgente abierta: ${urg[0].title}` : `Tiene ${urg.length} tareas urgentes abiertas: ${urg.slice(0, 3).map((t) => t.title).join(" \xB7 ")}`,
        tag: `llega-${u}-${hoy}`
      });
    }
    res.json({ ok: true, hoy, resumen, alertas, partes });
  } catch (err) {
    logger.error({ err }, "Error en el resumen de la ma\xF1ana");
    res.status(500).json({ error: "Error en el resumen de la ma\xF1ana" });
  }
});
var avisos_default = router3;

// servidor/routes/tasks.ts
import { Router as Router4 } from "express";
import { eq as eq2 } from "drizzle-orm";
import { v2 as cloudinary } from "cloudinary";
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});
var router4 = Router4();
function today() {
  return (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
}
router4.get("/tasks", async (req, res) => {
  const rows = await db.select().from(tasksTable).orderBy(tasksTable.id);
  res.json(ListTasksResponse.parse(rows));
});
router4.post("/tasks", async (req, res) => {
  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ error: parsed.error.message }, "Invalid create task body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const data = parsed.data;
  const createdAt = today();
  const [task] = await db.insert(tasksTable).values({
    unitId: data.unitId,
    level: data.level,
    category: data.category,
    title: data.title,
    description: data.description,
    priority: data.priority,
    type: data.type,
    status: data.status,
    assignee: data.assignee,
    createdAt,
    dueDate: data.dueDate,
    history: [{ date: createdAt, action: "Tarea creada", user: data.assignee || "Sistema" }]
  }).returning();
  res.status(201).json(task);
});
router4.patch("/tasks/:id", async (req, res) => {
  const params = UpdateTaskParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = UpdateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ error: parsed.error.message }, "Invalid update task body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const existing = await db.select().from(tasksTable).where(eq2(tasksTable.id, params.data.id));
  if (!existing[0]) {
    res.status(404).json({ error: "Tarea no encontrada" });
    return;
  }
  const updates = {};
  if (parsed.data.status !== void 0) updates.status = parsed.data.status;
  if (parsed.data.priority !== void 0) updates.priority = parsed.data.priority;
  if (parsed.data.assignee !== void 0) updates.assignee = parsed.data.assignee;
  if (parsed.data.dueDate !== void 0) updates.dueDate = parsed.data.dueDate;
  if (parsed.data.photosStart !== void 0) updates.photosStart = parsed.data.photosStart;
  if (parsed.data.photosComplete !== void 0) updates.photosComplete = parsed.data.photosComplete;
  const rawTitle = typeof req.body?.title === "string" ? req.body.title.trim() : void 0;
  const rawDesc = typeof req.body?.description === "string" ? req.body.description : void 0;
  if (rawTitle) updates.title = rawTitle;
  if (rawDesc !== void 0) updates.description = rawDesc;
  const titleChanged = !!rawTitle && rawTitle !== existing[0].title;
  const historyEntry = {
    date: today(),
    action: titleChanged ? `T\xEDtulo \u2192 ${rawTitle}` : buildUpdateAction(parsed.data),
    user: parsed.data.assignee || existing[0].assignee || "Sistema"
  };
  const hasVisibleChange = parsed.data.status || parsed.data.priority || parsed.data.assignee || parsed.data.dueDate || titleChanged;
  const updatedHistory = hasVisibleChange ? [...existing[0].history ?? [], historyEntry] : existing[0].history ?? [];
  const [task] = await db.update(tasksTable).set({ ...updates, history: updatedHistory }).where(eq2(tasksTable.id, params.data.id)).returning();
  const quien = req.user?.username;
  if (parsed.data.status === "completado" && existing[0].status !== "completado" && task.priority === "urgente" && quien && quien !== "admin") {
    const casa = task.unitId === 100 ? "Recepci\xF3n" : task.unitId === 101 ? "\xC1reas Comunes" : `PAS ${task.unitId}`;
    await avisar(["admin"], { title: "\u2705 Tarea urgente completada", body: `${casa} \xB7 ${task.title} (${req.user?.displayName || quien})`, tag: `hecha-${task.id}` });
  }
  res.json(UpdateTaskResponse.parse(task));
});
router4.delete("/tasks/:id", async (req, res) => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const [task] = await db.delete(tasksTable).where(eq2(tasksTable.id, id)).returning();
  if (!task) {
    res.status(404).json({ error: "Tarea no encontrada" });
    return;
  }
  res.sendStatus(204);
});
router4.post("/tasks/:id/photo", async (req, res) => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(rawId, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const photoType = req.query["type"];
  if (photoType !== "start" && photoType !== "complete") {
    res.status(400).json({ error: "type debe ser 'start' o 'complete'" });
    return;
  }
  const { data } = req.body;
  if (!data || !data.startsWith("data:")) {
    res.status(400).json({ error: "Se requiere campo 'data' con una imagen en base64" });
    return;
  }
  const existing = await db.select().from(tasksTable).where(eq2(tasksTable.id, id));
  if (!existing[0]) {
    res.status(404).json({ error: "Tarea no encontrada" });
    return;
  }
  try {
    const result = await cloudinary.uploader.upload(data, {
      folder: `porta-al-sole/tasks/${id}`,
      public_id: `${photoType}_${Date.now()}`,
      overwrite: false,
      resource_type: "image",
      transformation: [{ quality: "auto", fetch_format: "auto" }]
    });
    const photoUrl = result.secure_url;
    const existingPhotos = (photoType === "start" ? existing[0].photosStart : existing[0].photosComplete) ?? [];
    const newPhotos = [...existingPhotos, photoUrl];
    const updateData = photoType === "start" ? {
      photoStart: existing[0].photoStart ?? photoUrl,
      // keep original, set if first
      photosStart: newPhotos
    } : {
      photoComplete: existing[0].photoComplete ?? photoUrl,
      photosComplete: newPhotos
    };
    if (photoType === "start" && !existing[0].photoStart) {
      updateData.photoStart = photoUrl;
    }
    if (photoType === "complete" && !existing[0].photoComplete) {
      updateData.photoComplete = photoUrl;
    }
    const [task] = await db.update(tasksTable).set(updateData).where(eq2(tasksTable.id, id)).returning();
    res.json(task);
  } catch (err) {
    req.log.error({ err }, "Cloudinary upload failed");
    res.status(500).json({ error: "Error al subir la foto" });
  }
});
router4.post("/tasks/:id/notes", async (req, res) => {
  const params = AddTaskNoteParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const parsed = AddTaskNoteBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ error: parsed.error.message }, "Invalid add note body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const existing = await db.select().from(tasksTable).where(eq2(tasksTable.id, params.data.id));
  if (!existing[0]) {
    res.status(404).json({ error: "Tarea no encontrada" });
    return;
  }
  const historyEntry = {
    date: today(),
    action: parsed.data.note,
    user: parsed.data.user
  };
  const updatedHistory = [...existing[0].history ?? [], historyEntry];
  const [task] = await db.update(tasksTable).set({ history: updatedHistory }).where(eq2(tasksTable.id, params.data.id)).returning();
  res.json(AddTaskNoteResponse.parse(task));
});
function buildUpdateAction(data) {
  const parts = [];
  if (data.status) {
    const statusLabels = {
      pendiente: "Pendiente",
      en_proceso: "En Proceso",
      completado: "Completado"
    };
    parts.push(`Estado \u2192 ${statusLabels[data.status] ?? data.status}`);
  }
  if (data.priority) {
    const priorityLabels = {
      urgente: "Urgente",
      normal: "Normal",
      programado: "Programado"
    };
    parts.push(`Prioridad \u2192 ${priorityLabels[data.priority] ?? data.priority}`);
  }
  if (data.assignee) parts.push(`Asignado \u2192 ${data.assignee}`);
  if (data.dueDate) parts.push(`Fecha l\xEDmite \u2192 ${data.dueDate}`);
  return parts.length > 0 ? parts.join(", ") : "Tarea actualizada";
}
logger.info("Tasks router loaded");
var tasks_default = router4;

// servidor/routes/users.ts
import { Router as Router5 } from "express";
import bcrypt2 from "bcryptjs";
import { eq as eq3 } from "drizzle-orm";
import { z } from "zod";
var router5 = Router5();
var CreateUserBody2 = z.object({
  username: z.string().min(2).max(32),
  password: z.string().min(4),
  displayName: z.string().min(1).max(64)
});
var UpdateUserBody2 = z.object({
  password: z.string().min(4).optional(),
  displayName: z.string().min(1).max(64).optional()
});
router5.get("/users", requireAdmin, async (req, res) => {
  const users = await db.select({
    id: usersTable.id,
    username: usersTable.username,
    displayName: usersTable.displayName
  }).from(usersTable).orderBy(usersTable.id);
  res.json(users);
});
router5.post("/users", requireAdmin, async (req, res) => {
  const parsed = CreateUserBody2.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Datos inv\xE1lidos" });
    return;
  }
  const { username, password, displayName } = parsed.data;
  const passwordHash = await bcrypt2.hash(password, 10);
  try {
    const [user] = await db.insert(usersTable).values({ username: username.toLowerCase().trim(), passwordHash, displayName }).returning({ id: usersTable.id, username: usersTable.username, displayName: usersTable.displayName });
    req.log.info({ username: user.username }, "User created");
    res.status(201).json(user);
  } catch {
    res.status(400).json({ error: "El nombre de usuario ya existe" });
  }
});
router5.patch("/users/:id", requireAdmin, async (req, res) => {
  const id = parseInt(req.params["id"], 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const parsed = UpdateUserBody2.safeParse(req.body);
  if (!parsed.success || !parsed.data.password && !parsed.data.displayName) {
    res.status(400).json({ error: "Datos inv\xE1lidos" });
    return;
  }
  const updates = {};
  if (parsed.data.password) {
    updates.passwordHash = await bcrypt2.hash(parsed.data.password, 10);
  }
  if (parsed.data.displayName) {
    updates.displayName = parsed.data.displayName;
  }
  const [user] = await db.update(usersTable).set(updates).where(eq3(usersTable.id, id)).returning({ id: usersTable.id, username: usersTable.username, displayName: usersTable.displayName });
  if (!user) {
    res.status(404).json({ error: "Usuario no encontrado" });
    return;
  }
  req.log.info({ id, username: user.username }, "User updated");
  res.json(user);
});
router5.delete("/users/:id", requireAdmin, async (req, res) => {
  const id = parseInt(req.params["id"], 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const self = req.user;
  const [existing] = await db.select().from(usersTable).where(eq3(usersTable.id, id));
  if (!existing) {
    res.status(404).json({ error: "Usuario no encontrado" });
    return;
  }
  if (existing.username === self.username) {
    res.status(400).json({ error: "No puedes eliminar tu propio usuario" });
    return;
  }
  await db.delete(usersTable).where(eq3(usersTable.id, id));
  req.log.info({ id, username: existing.username }, "User deleted");
  res.status(204).send();
});
var users_default = router5;

// servidor/routes/measurements.ts
import { Router as Router6 } from "express";
import { eq as eq4, and } from "drizzle-orm";
import { z as z2 } from "zod";
var router6 = Router6();
var PERIODO = /^\d{4}-(W\d{2}|\d{2})$/;
var CreateMeasurementBody = z2.object({
  unitId: z2.number().int().positive(),
  type: z2.enum(["agua", "luz"]),
  week: z2.string().regex(PERIODO, "Periodo invalido: se espera YYYY-Www o YYYY-MM"),
  value: z2.number().nonnegative()
});
var UpdateMeasurementBody = z2.object({
  value: z2.number().nonnegative()
});
router6.get("/measurements", async (req, res) => {
  const unitIdRaw = req.query["unitId"];
  if (unitIdRaw !== void 0) {
    const unitId = parseInt(unitIdRaw, 10);
    if (isNaN(unitId)) {
      res.status(400).json({ error: "unitId inv\xE1lido" });
      return;
    }
    const rows2 = await db.select().from(measurementsTable).where(eq4(measurementsTable.unitId, unitId)).orderBy(measurementsTable.week);
    res.json(rows2);
    return;
  }
  const rows = await db.select().from(measurementsTable).orderBy(measurementsTable.week, measurementsTable.unitId);
  res.json(rows);
});
router6.post("/measurements", async (req, res) => {
  const parsed = CreateMeasurementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { unitId, type, week, value } = parsed.data;
  const existing = await db.select().from(measurementsTable).where(and(
    eq4(measurementsTable.unitId, unitId),
    eq4(measurementsTable.type, type),
    eq4(measurementsTable.week, week)
  )).limit(1);
  if (existing.length > 0) {
    const [updated] = await db.update(measurementsTable).set({ value }).where(eq4(measurementsTable.id, existing[0].id)).returning();
    res.json(updated);
    return;
  }
  const [row] = await db.insert(measurementsTable).values({ unitId, type, week, value }).returning();
  res.status(201).json(row);
});
router6.patch("/measurements/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const parsed = UpdateMeasurementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const existing = await db.select().from(measurementsTable).where(eq4(measurementsTable.id, id)).limit(1);
  if (!existing[0]) {
    res.status(404).json({ error: "Medici\xF3n no encontrada" });
    return;
  }
  const [updated] = await db.update(measurementsTable).set({ value: parsed.data.value }).where(eq4(measurementsTable.id, id)).returning();
  res.json(updated);
});
router6.delete("/measurements/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const [row] = await db.delete(measurementsTable).where(eq4(measurementsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ error: "Medici\xF3n no encontrada" });
    return;
  }
  res.sendStatus(204);
});
logger.info("Measurements router loaded");
var measurements_default = router6;

// servidor/routes/reservations.ts
import { Router as Router7 } from "express";
import { sql as sql2 } from "drizzle-orm";
var router7 = Router7();
var MAX_FILAS = 5e3;
router7.get("/reservations", async (req, res) => {
  try {
    const result = await db.execute(sql2`SELECT * FROM reservations ORDER BY check_in ASC`);
    res.json(result.rows ?? result);
  } catch (e) {
    logger.error({ e }, "Error listando reservaciones");
    res.status(500).json({ error: "Error al obtener reservaciones" });
  }
});
router7.post("/reservations", async (req, res) => {
  const { reservations } = req.body;
  if (!Array.isArray(reservations)) {
    res.status(400).json({ error: "Se requiere array de reservaciones" });
    return;
  }
  if (reservations.length > MAX_FILAS) {
    res.status(400).json({ error: `Demasiadas reservaciones (${reservations.length}). El maximo por carga es ${MAX_FILAS}.` });
    return;
  }
  try {
    if (reservations.length === 0) {
      await db.execute(sql2`DELETE FROM reservations`);
      logger.info({ count: 0 }, "Reservations cleared");
      res.json({ ok: true, count: 0 });
      return;
    }
    const filas = reservations.map((r) => sql2`(
      ${r.unitId},
      ${r.guest || ""},
      ${r.checkIn},
      ${r.checkOut},
      ${r.income || ""},
      ${r.hostawayId || ""},
      ${r.reservationId || null},
      ${r.isOwner === true}
    )`);
    await db.execute(sql2`
      WITH borrado AS (DELETE FROM reservations RETURNING 1)
      INSERT INTO reservations
        (unit_id, guest, check_in, check_out, income, hostaway_id, reservation_id, is_owner)
      VALUES ${sql2.join(filas, sql2`, `)}
    `);
    logger.info({ count: reservations.length }, "Reservations updated");
    res.json({ ok: true, count: reservations.length });
  } catch (e) {
    logger.error({ e }, "Error saving reservations");
    res.status(500).json({ error: "Error al guardar reservaciones" });
  }
});
var reservations_default = router7;

// servidor/routes/cancellations.ts
import { Router as Router8 } from "express";
import { sql as sql3 } from "drizzle-orm";
var router8 = Router8();
var MAX_FILAS2 = 5e3;
router8.get("/cancellations", async (req, res) => {
  try {
    const result = await db.execute(sql3`SELECT * FROM cancellations ORDER BY check_in ASC`);
    res.json(result.rows ?? result);
  } catch (e) {
    logger.error({ e }, "Error listando cancelaciones");
    res.status(500).json({ error: "Error al obtener cancelaciones" });
  }
});
router8.post("/cancellations", async (req, res) => {
  const { cancellations } = req.body;
  if (!Array.isArray(cancellations)) {
    res.status(400).json({ error: "Se requiere array de cancelaciones" });
    return;
  }
  if (cancellations.length > MAX_FILAS2) {
    res.status(400).json({ error: `Demasiadas cancelaciones (${cancellations.length}). El maximo por carga es ${MAX_FILAS2}.` });
    return;
  }
  try {
    if (cancellations.length === 0) {
      await db.execute(sql3`DELETE FROM cancellations`);
      logger.info({ count: 0 }, "Cancellations cleared");
      res.json({ ok: true, count: 0 });
      return;
    }
    const filas = cancellations.map((r) => sql3`(
      ${r.unitId},
      ${r.guest || ""},
      ${r.checkIn},
      ${r.checkOut},
      ${r.income || ""},
      ${r.hostawayId || ""},
      ${r.reservationId || null}
    )`);
    await db.execute(sql3`
      WITH borrado AS (DELETE FROM cancellations RETURNING 1)
      INSERT INTO cancellations
        (unit_id, guest, check_in, check_out, income, hostaway_id, reservation_id)
      VALUES ${sql3.join(filas, sql3`, `)}
    `);
    logger.info({ count: cancellations.length }, "Cancellations updated");
    res.json({ ok: true, count: cancellations.length });
  } catch (e) {
    logger.error({ e }, "Error saving cancellations");
    res.status(500).json({ error: "Error al guardar cancelaciones" });
  }
});
var cancellations_default = router8;

// servidor/routes/expenses.ts
import { Router as Router9 } from "express";
import { sql as sql4 } from "drizzle-orm";
var router9 = Router9();
function soloAdmin(req, res, next) {
  const username = req.user?.username;
  if (username === "admin") {
    next();
    return;
  }
  logger.warn({ username, method: req.method, path: req.path }, "Acceso denegado a gastos");
  res.status(403).json({ error: "Solo el administrador puede acceder a los gastos" });
}
router9.use("/expenses", soloAdmin);
var FECHA = /^\d{4}-\d{2}-\d{2}$/;
router9.get("/expenses", async (req, res) => {
  try {
    const result = await db.execute(sql4`SELECT * FROM expenses ORDER BY date DESC, id DESC`);
    res.json(result.rows);
  } catch (e) {
    logger.error({ e }, "Error fetching expenses");
    res.status(500).json({ error: "Error al obtener gastos" });
  }
});
router9.post("/expenses", async (req, res) => {
  const { unitId, concept, amount, category, date } = req.body;
  if (unitId == null || !concept || amount == null) {
    res.status(400).json({ error: "Faltan datos (unitId, concept, amount)" });
    return;
  }
  try {
    const result = await db.execute(sql4`
      INSERT INTO expenses (unit_id, concept, amount, category, date, created_by)
      VALUES (${unitId}, ${concept}, ${amount}, ${category || ""}, ${date || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}, ${req.user?.username || ""})
      RETURNING *
    `);
    logger.info({ unitId, amount }, "Expense created");
    res.json(result.rows[0]);
  } catch (e) {
    logger.error({ e }, "Error saving expense");
    res.status(500).json({ error: "Error al guardar gasto" });
  }
});
router9.post("/expenses/bulk", async (req, res) => {
  const { expenses } = req.body;
  if (!Array.isArray(expenses) || expenses.length === 0) {
    res.status(400).json({ error: "Se requiere array de gastos" });
    return;
  }
  try {
    let count = 0;
    for (const e of expenses) {
      if (e.unitId == null || !e.concept || e.amount == null) continue;
      await db.execute(sql4`
        INSERT INTO expenses (unit_id, concept, amount, category, date, created_by)
        VALUES (${e.unitId}, ${e.concept}, ${e.amount}, ${e.category || ""}, ${e.date || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}, ${req.user?.username || ""})
      `);
      count++;
    }
    logger.info({ count }, "Bulk expenses imported");
    res.json({ ok: true, count });
  } catch (e) {
    logger.error({ e }, "Error bulk importing expenses");
    res.status(500).json({ error: "Error al importar gastos" });
  }
});
router9.patch("/expenses/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const { unitId, concept, amount, category, date } = req.body;
  try {
    const result = await db.execute(sql4`
      UPDATE expenses SET
        unit_id  = COALESCE(${unitId ?? null}, unit_id),
        concept  = COALESCE(${concept ?? null}, concept),
        amount   = COALESCE(${amount ?? null}, amount),
        category = COALESCE(${category ?? null}, category),
        date     = COALESCE(${date ?? null}, date)
      WHERE id = ${id}
      RETURNING *
    `);
    if (!result.rows.length) {
      res.status(404).json({ error: "Gasto no encontrado" });
      return;
    }
    res.json(result.rows[0]);
  } catch (e) {
    logger.error({ e }, "Error updating expense");
    res.status(500).json({ error: "Error al actualizar gasto" });
  }
});
router9.post("/expenses/delete-range", async (req, res) => {
  const { from, to } = req.body;
  if (typeof from !== "string" || typeof to !== "string" || !FECHA.test(from) || !FECHA.test(to)) {
    res.status(400).json({ error: "Se requiere from y to (YYYY-MM-DD)" });
    return;
  }
  if (from > to) {
    res.status(400).json({ error: "El rango es inv\xE1lido: from es posterior a to" });
    return;
  }
  try {
    const result = await db.execute(sql4`
      DELETE FROM expenses WHERE date >= ${from} AND date <= ${to}
    `);
    const count = result.rowCount ?? 0;
    logger.warn({ from, to, count, by: req.user?.username }, "Expenses range deleted");
    res.json({ ok: true, count });
  } catch (e) {
    logger.error({ e }, "Error deleting expenses range");
    res.status(500).json({ error: "Error al borrar gastos del per\xEDodo" });
  }
});
router9.delete("/expenses/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  try {
    await db.execute(sql4`DELETE FROM expenses WHERE id = ${id}`);
    res.status(204).end();
  } catch (e) {
    logger.error({ e }, "Error deleting expense");
    res.status(500).json({ error: "Error al borrar gasto" });
  }
});
var expenses_default = router9;

// servidor/routes/maintTemplates.ts
import { Router as Router10 } from "express";
import { sql as sql5 } from "drizzle-orm";
var router10 = Router10();
router10.get("/maint-templates", async (req, res) => {
  try {
    const result = await db.execute(sql5`SELECT * FROM maint_templates ORDER BY title ASC`);
    res.json(result.rows);
  } catch (e) {
    logger.error({ e }, "Error fetching maint templates");
    res.status(500).json({ error: "Error al obtener plantillas" });
  }
});
router10.post("/maint-templates", async (req, res) => {
  const { title, description, category, intervalDays, assignee, unitIds } = req.body;
  if (!title || !intervalDays || !Array.isArray(unitIds) || unitIds.length === 0) {
    res.status(400).json({ error: "Faltan datos (title, intervalDays, unitIds)" });
    return;
  }
  try {
    const result = await db.execute(sql5`
      INSERT INTO maint_templates (title, description, category, interval_days, assignee, unit_ids)
      VALUES (
        ${title}, ${description || ""}, ${category || "mantenimiento"},
        ${intervalDays}, ${assignee || ""}, ${sql5.raw(`ARRAY[${unitIds.map(Number).join(",")}]::integer[]`)}
      )
      RETURNING *
    `);
    logger.info({ title }, "Maint template created");
    res.json(result.rows[0]);
  } catch (e) {
    logger.error({ e }, "Error creating maint template");
    res.status(500).json({ error: "Error al crear plantilla" });
  }
});
router10.patch("/maint-templates/:id", async (req, res) => {
  const { title, description, category, intervalDays, assignee, unitIds, active } = req.body;
  try {
    const unitsClause = Array.isArray(unitIds) && unitIds.length ? sql5.raw(`ARRAY[${unitIds.map(Number).join(",")}]::integer[]`) : null;
    const result = await db.execute(sql5`
      UPDATE maint_templates SET
        title         = COALESCE(${title ?? null}, title),
        description   = COALESCE(${description ?? null}, description),
        category      = COALESCE(${category ?? null}, category),
        interval_days = COALESCE(${intervalDays ?? null}, interval_days),
        assignee      = COALESCE(${assignee ?? null}, assignee),
        unit_ids      = COALESCE(${unitsClause}, unit_ids),
        active        = COALESCE(${active ?? null}, active)
      WHERE id = ${Number(req.params.id)}
      RETURNING *
    `);
    if (!result.rows.length) {
      res.status(404).json({ error: "Plantilla no encontrada" });
      return;
    }
    res.json(result.rows[0]);
  } catch (e) {
    logger.error({ e }, "Error updating maint template");
    res.status(500).json({ error: "Error al actualizar plantilla" });
  }
});
router10.delete("/maint-templates/:id", async (req, res) => {
  try {
    await db.execute(sql5`DELETE FROM maint_templates WHERE id = ${Number(req.params.id)}`);
    res.status(204).end();
  } catch (e) {
    logger.error({ e }, "Error deleting maint template");
    res.status(500).json({ error: "Error al borrar plantilla" });
  }
});
var maintTemplates_default = router10;

// servidor/routes/occupancy.ts
import { Router as Router11 } from "express";
import { sql as sql6 } from "drizzle-orm";
import { z as z3 } from "zod";
var router11 = Router11();
var TZ2 = "America/Aruba";
var OccupancyQuery = z3.object({
  from: z3.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z3.string().regex(/^\d{4}-\d{2}-\d{2}$/)
});
router11.get("/occupancy/weekly", async (req, res) => {
  const parsed = OccupancyQuery.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "Parametros 'from' y 'to' requeridos (YYYY-MM-DD)" });
    return;
  }
  const { from, to } = parsed.data;
  if (from > to) {
    res.status(400).json({ error: "'from' no puede ser posterior a 'to'" });
    return;
  }
  try {
    const result = await db.execute(sql6`
      WITH noches AS (
        SELECT DISTINCT
          r.unit_id,
          gs::date AS noche
        FROM reservations r
        CROSS JOIN LATERAL generate_series(
          (r.check_in  AT TIME ZONE ${TZ2})::date,
          (r.check_out AT TIME ZONE ${TZ2})::date - INTERVAL '1 day',
          INTERVAL '1 day'
        ) AS gs
        WHERE r.unit_id IS NOT NULL
          AND (r.check_out AT TIME ZONE ${TZ2})::date >  ${from}::date
          AND (r.check_in  AT TIME ZONE ${TZ2})::date <= ${to}::date
      )
      SELECT
        unit_id AS "unitId",
        to_char(noche, 'IYYY-"W"IW') AS week,
        COUNT(*)::int AS nights
      FROM noches
      WHERE noche BETWEEN ${from}::date AND ${to}::date
      GROUP BY unit_id, to_char(noche, 'IYYY-"W"IW')
      ORDER BY unit_id, week
    `);
    const rows = result?.rows ?? result ?? [];
    res.json(rows);
  } catch (err) {
    logger.error({ err }, "Error calculando ocupacion");
    res.status(500).json({ error: "Error al calcular la ocupacion" });
  }
});
logger.info("Occupancy router loaded");
var occupancy_default = router11;

// servidor/routes/invoices.ts
import { Router as Router12 } from "express";
import { sql as sql7 } from "drizzle-orm";
import { z as z4 } from "zod";
import { v2 as cloudinary2 } from "cloudinary";
cloudinary2.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});
var router12 = Router12();
var userOf2 = (req) => req.user;
var Destino = z4.enum(["mbl", "condominio"]);
var CreateInvoiceBody = z4.object({
  vendor: z4.string().trim().min(1, "Falta el proveedor").max(120),
  destino: Destino,
  amountAwg: z4.number().positive().max(1e6).optional(),
  notes: z4.string().max(1e3).optional(),
  data: z4.string().regex(/^data:(image\/[a-z+.-]+|application\/pdf);base64,/, "Se requiere una imagen o un PDF").optional(),
  photoUrl: z4.string().url().optional(),
  fileType: z4.enum(["image", "pdf"]).optional(),
  pageCount: z4.number().int().min(1).max(500).optional()
}).refine((b) => b.data || b.photoUrl, { message: "Falta el archivo de la factura" });
var UpdateInvoiceBody = z4.object({
  vendor: z4.string().trim().min(1).max(120).optional(),
  destino: Destino.optional(),
  amountAwg: z4.number().positive().max(1e6).nullable().optional(),
  notes: z4.string().max(1e3).optional()
});
var toNum = (v) => v === null || v === void 0 ? null : Number(v);
var rowsOf2 = (result) => result?.rows ?? result ?? [];
var CAMPOS = sql7`
  id,
  uploaded_by AS "uploadedBy",
  vendor,
  destino,
  amount_awg  AS "amountAwg",
  notes,
  photo_url   AS "photoUrl",
  COALESCE(file_type, 'image') AS "fileType",
  COALESCE(page_count, 1)      AS "pageCount",
  created_at  AS "createdAt"
`;
router12.get("/invoices", async (req, res) => {
  const user = userOf2(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const esAdmin = user.username === "admin";
  try {
    const result = await db.execute(sql7`
      SELECT ${CAMPOS}
      FROM invoices
      WHERE ${esAdmin ? sql7`TRUE` : sql7`uploaded_by = ${user.username}`}
      ORDER BY created_at DESC
      LIMIT 500
    `);
    res.json(rowsOf2(result).map((r) => ({ ...r, amountAwg: toNum(r.amountAwg) })));
  } catch (err) {
    logger.error({ err }, "Error listando facturas");
    res.status(500).json({ error: "Error al leer las facturas" });
  }
});
router12.post("/invoices", async (req, res) => {
  const user = userOf2(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const parsed = CreateInvoiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" });
    return;
  }
  const { vendor, destino, amountAwg, notes, data } = parsed.data;
  let fileType = parsed.data.fileType ?? "image";
  let pageCount = parsed.data.pageCount ?? 1;
  let photoUrl;
  if (parsed.data.photoUrl) {
    const propio = `https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`;
    if (!parsed.data.photoUrl.startsWith(propio)) {
      res.status(400).json({ error: "Archivo de origen no v\xE1lido" });
      return;
    }
    photoUrl = parsed.data.photoUrl;
  } else {
    const esPdf = data.startsWith("data:application/pdf");
    fileType = esPdf ? "pdf" : "image";
    try {
      const result = await cloudinary2.uploader.upload(data, {
        folder: `porta-al-sole/invoices/${destino}`,
        public_id: `${user.username}_${Date.now()}`,
        overwrite: false,
        resource_type: "image",
        ...esPdf ? {} : { transformation: [{ quality: "auto", fetch_format: "auto" }] }
      });
      photoUrl = result.secure_url;
      pageCount = esPdf ? Math.max(1, Number(result.pages) || 1) : 1;
    } catch (err) {
      logger.error({ err }, "Cloudinary upload failed (invoices)");
      res.status(500).json({ error: "Error al subir el archivo de la factura" });
      return;
    }
  }
  try {
    const result = await db.execute(sql7`
      INSERT INTO invoices (uploaded_by, vendor, destino, amount_awg, notes, photo_url, file_type, page_count)
      VALUES (${user.username}, ${vendor}, ${destino}, ${amountAwg ?? null}, ${notes ?? ""}, ${photoUrl}, ${fileType}, ${pageCount})
      RETURNING ${CAMPOS}
    `);
    const row = rowsOf2(result)[0];
    res.status(201).json({ ...row, amountAwg: toNum(row?.amountAwg) });
  } catch (err) {
    logger.error({ err, photoUrl }, "Error guardando la factura");
    res.status(500).json({ error: "La foto se subio pero no se pudo guardar la factura" });
  }
});
router12.post("/invoices/firma", async (req, res) => {
  const user = userOf2(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const destino = Destino.safeParse(req.body?.destino);
  if (!destino.success) {
    res.status(400).json({ error: "Eleg\xED si es de MBL o del Condominio" });
    return;
  }
  const timestamp3 = Math.round(Date.now() / 1e3);
  const params = {
    folder: `porta-al-sole/invoices/${destino.data}`,
    public_id: `${user.username}_${Date.now()}`,
    timestamp: timestamp3
  };
  const signature = cloudinary2.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET);
  res.json({ ...params, signature, apiKey: process.env.CLOUDINARY_API_KEY, cloudName: process.env.CLOUDINARY_CLOUD_NAME });
});
router12.patch("/invoices/:id", async (req, res) => {
  const user = userOf2(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID invalido" });
    return;
  }
  const parsed = UpdateInvoiceBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" });
    return;
  }
  const { vendor, destino, amountAwg, notes } = parsed.data;
  if (vendor === void 0 && destino === void 0 && amountAwg === void 0 && notes === void 0) {
    res.status(400).json({ error: "Nada para actualizar" });
    return;
  }
  const esAdmin = user.username === "admin";
  try {
    const result = await db.execute(sql7`
      UPDATE invoices SET
        vendor     = COALESCE(${vendor ?? null}, vendor),
        destino    = COALESCE(${destino ?? null}, destino),
        notes      = COALESCE(${notes ?? null}, notes),
        amount_awg = ${amountAwg === void 0 ? sql7`amount_awg` : sql7`${amountAwg}`}
      WHERE id = ${id}
        AND ${esAdmin ? sql7`TRUE` : sql7`uploaded_by = ${user.username}`}
      RETURNING ${CAMPOS}
    `);
    const row = rowsOf2(result)[0];
    if (!row) {
      res.status(404).json({ error: "Factura no encontrada" });
      return;
    }
    res.json({ ...row, amountAwg: toNum(row.amountAwg) });
  } catch (err) {
    logger.error({ err }, "Error actualizando la factura");
    res.status(500).json({ error: "Error al actualizar la factura" });
  }
});
router12.delete("/invoices/:id", async (req, res) => {
  const user = userOf2(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID invalido" });
    return;
  }
  const esAdmin = user.username === "admin";
  try {
    const result = await db.execute(sql7`
      DELETE FROM invoices
      WHERE id = ${id}
        AND ${esAdmin ? sql7`TRUE` : sql7`uploaded_by = ${user.username}`}
      RETURNING id
    `);
    if (rowsOf2(result).length === 0) {
      res.status(404).json({ error: "Factura no encontrada" });
      return;
    }
    res.sendStatus(204);
  } catch (err) {
    logger.error({ err }, "Error borrando la factura");
    res.status(500).json({ error: "Error al borrar la factura" });
  }
});
logger.info("Invoices router loaded");
var invoices_default = router12;

// servidor/routes/findings.ts
import { Router as Router13 } from "express";
import { sql as sql8 } from "drizzle-orm";
import { z as z5 } from "zod";
import { v2 as cloudinary3 } from "cloudinary";
cloudinary3.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});
var router13 = Router13();
var userOf3 = (req) => req.user;
var Severity = z5.enum(["leve", "normal", "grave"]);
var Status = z5.enum(["pendiente", "reclamado", "resuelto"]);
var Kind = z5.enum(["unidad", "servicio"]);
var CreateBody = z5.object({
  // Los problemas de servicio (recepcion sin personal, sin respuesta) no
  // pertenecen a ninguna unidad.
  kind: Kind.optional(),
  unitId: z5.number().int().positive().nullable().optional(),
  guest: z5.string().max(120).optional(),
  detectedTime: z5.string().max(10).optional(),
  title: z5.string().trim().min(1, "Falta la descripcion breve").max(200),
  description: z5.string().max(2e3).optional(),
  category: z5.string().max(40).optional(),
  severity: Severity.optional(),
  detectedAt: z5.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  photos: z5.array(z5.string().startsWith("data:image/")).max(6).optional()
});
var UpdateBody = z5.object({
  kind: Kind.optional(),
  unitId: z5.number().int().positive().nullable().optional(),
  guest: z5.string().max(120).optional(),
  detectedTime: z5.string().max(10).optional(),
  title: z5.string().trim().min(1).max(200).optional(),
  description: z5.string().max(2e3).optional(),
  category: z5.string().max(40).optional(),
  severity: Severity.optional(),
  status: Status.optional(),
  detectedAt: z5.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes: z5.string().max(2e3).optional()
});
var rowsOf3 = (r) => r?.rows ?? r ?? [];
var CAMPOS2 = sql8`
  id,
  kind,
  unit_id     AS "unitId",
  guest,
  detected_time AS "detectedTime",
  title,
  description,
  category,
  severity,
  status,
  photos,
  reported_by AS "reportedBy",
  detected_at AS "detectedAt",
  claimed_at  AS "claimedAt",
  resolved_at AS "resolvedAt",
  notes,
  created_at  AS "createdAt"
`;
var fecha = (v) => {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};
var limpiar = (r) => ({
  ...r,
  detectedAt: fecha(r.detectedAt),
  claimedAt: fecha(r.claimedAt),
  resolvedAt: fecha(r.resolvedAt),
  photos: Array.isArray(r.photos) ? r.photos : []
});
router13.get("/findings", async (req, res) => {
  try {
    const result = await db.execute(sql8`
      SELECT ${CAMPOS2} FROM findings
      ORDER BY detected_at DESC, id DESC
      LIMIT 1000
    `);
    res.json(rowsOf3(result).map(limpiar));
  } catch (err) {
    logger.error({ err }, "Error listando hallazgos");
    res.status(500).json({ error: "Error al leer los hallazgos" });
  }
});
router13.post("/findings", async (req, res) => {
  const user = userOf3(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const parsed = CreateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" });
    return;
  }
  const { kind, unitId, guest, detectedTime, title, description, category, severity, detectedAt, photos } = parsed.data;
  const esServicio = (kind ?? "unidad") === "servicio";
  if (!esServicio && !unitId) {
    res.status(400).json({ error: "Falta la unidad" });
    return;
  }
  const urls = [];
  try {
    for (const data of photos ?? []) {
      const up = await cloudinary3.uploader.upload(data, {
        folder: `porta-al-sole/findings/${esServicio ? "servicio" : unitId}`,
        public_id: `hallazgo_${Date.now()}_${urls.length}`,
        overwrite: false,
        resource_type: "image",
        transformation: [{ quality: "auto", fetch_format: "auto" }]
      });
      urls.push(up.secure_url);
    }
  } catch (err) {
    logger.error({ err }, "Cloudinary upload failed (findings)");
    res.status(500).json({ error: "Error al subir las fotos del hallazgo" });
    return;
  }
  try {
    const result = await db.execute(sql8`
      INSERT INTO findings
        (kind, unit_id, guest, detected_time, title, description, category,
         severity, photos, reported_by, detected_at)
      VALUES (
        ${kind ?? "unidad"}, ${esServicio ? null : unitId}, ${guest ?? ""},
        ${detectedTime ?? ""}, ${title}, ${description ?? ""}, ${category ?? "otro"},
        ${severity ?? "normal"}, ${JSON.stringify(urls)}::jsonb,
        ${user.username}, ${detectedAt ?? null}::date
      )
      RETURNING ${CAMPOS2}
    `);
    res.status(201).json(limpiar(rowsOf3(result)[0]));
  } catch (err) {
    logger.error({ err }, "Error guardando el hallazgo");
    res.status(500).json({ error: "Error al guardar el hallazgo" });
  }
});
router13.patch("/findings/:id", async (req, res) => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID invalido" });
    return;
  }
  const parsed = UpdateBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" });
    return;
  }
  const d = parsed.data;
  if (Object.keys(d).length === 0) {
    res.status(400).json({ error: "Nada para actualizar" });
    return;
  }
  try {
    const result = await db.execute(sql8`
      UPDATE findings SET
        kind        = COALESCE(${d.kind ?? null}, kind),
        unit_id     = CASE WHEN ${d.kind ?? null} = 'servicio' THEN NULL
                           ELSE COALESCE(${d.unitId ?? null}, unit_id) END,
        guest       = COALESCE(${d.guest ?? null}, guest),
        detected_time = COALESCE(${d.detectedTime ?? null}, detected_time),
        title       = COALESCE(${d.title ?? null}, title),
        description = COALESCE(${d.description ?? null}, description),
        category    = COALESCE(${d.category ?? null}, category),
        severity    = COALESCE(${d.severity ?? null}, severity),
        status      = COALESCE(${d.status ?? null}, status),
        notes       = COALESCE(${d.notes ?? null}, notes),
        detected_at = COALESCE(${d.detectedAt ?? null}::date, detected_at),
        claimed_at  = CASE WHEN ${d.status ?? null} = 'reclamado' AND claimed_at IS NULL
                           THEN CURRENT_DATE ELSE claimed_at END,
        resolved_at = CASE WHEN ${d.status ?? null} = 'resuelto' THEN CURRENT_DATE
                           WHEN ${d.status ?? null} IN ('pendiente','reclamado') THEN NULL
                           ELSE resolved_at END
      WHERE id = ${id}
      RETURNING ${CAMPOS2}
    `);
    const row = rowsOf3(result)[0];
    if (!row) {
      res.status(404).json({ error: "Hallazgo no encontrado" });
      return;
    }
    res.json(limpiar(row));
  } catch (err) {
    logger.error({ err }, "Error actualizando el hallazgo");
    res.status(500).json({ error: "Error al actualizar el hallazgo" });
  }
});
router13.post("/findings/:id/photo", async (req, res) => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID invalido" });
    return;
  }
  const { data } = req.body;
  if (!data || !data.startsWith("data:image/")) {
    res.status(400).json({ error: "Se requiere una imagen en base64" });
    return;
  }
  try {
    const existe = rowsOf3(await db.execute(sql8`SELECT unit_id FROM findings WHERE id = ${id}`))[0];
    if (!existe) {
      res.status(404).json({ error: "Hallazgo no encontrado" });
      return;
    }
    const up = await cloudinary3.uploader.upload(data, {
      folder: `porta-al-sole/findings/${existe.unit_id ?? "servicio"}`,
      public_id: `hallazgo_${id}_${Date.now()}`,
      overwrite: false,
      resource_type: "image",
      transformation: [{ quality: "auto", fetch_format: "auto" }]
    });
    const result = await db.execute(sql8`
      UPDATE findings
      SET photos = photos || ${JSON.stringify([up.secure_url])}::jsonb
      WHERE id = ${id}
      RETURNING ${CAMPOS2}
    `);
    res.json(limpiar(rowsOf3(result)[0]));
  } catch (err) {
    logger.error({ err }, "Error agregando foto al hallazgo");
    res.status(500).json({ error: "Error al subir la foto" });
  }
});
router13.delete("/findings/:id", async (req, res) => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID invalido" });
    return;
  }
  try {
    const result = await db.execute(sql8`DELETE FROM findings WHERE id = ${id} RETURNING id`);
    if (rowsOf3(result).length === 0) {
      res.status(404).json({ error: "Hallazgo no encontrado" });
      return;
    }
    res.sendStatus(204);
  } catch (err) {
    logger.error({ err }, "Error borrando el hallazgo");
    res.status(500).json({ error: "Error al borrar el hallazgo" });
  }
});
logger.info("Findings router loaded");
var findings_default = router13;

// servidor/routes/unitAccess.ts
import { Router as Router14 } from "express";
import { sql as sql9 } from "drizzle-orm";
import { z as z6 } from "zod";
var router14 = Router14();
var CON_ACCESO = /* @__PURE__ */ new Set(["admin", "ricardo"]);
var userOf4 = (req) => req.user;
function requireAccess(req, res, next) {
  const user = userOf4(req);
  if (!user || !CON_ACCESO.has(user.username)) {
    res.status(404).json({ error: "No encontrado" });
    return;
  }
  next();
}
var UpsertBody = z6.object({
  doorPin: z6.string().max(40).optional(),
  wifiName: z6.string().max(80).optional(),
  wifiPass: z6.string().max(120).optional(),
  notes: z6.string().max(500).optional()
});
var rowsOf4 = (r) => r?.rows ?? r ?? [];
var CAMPOS3 = sql9`
  unit_id    AS "unitId",
  door_pin   AS "doorPin",
  wifi_name  AS "wifiName",
  wifi_pass  AS "wifiPass",
  notes,
  updated_by AS "updatedBy",
  updated_at AS "updatedAt"
`;
router14.get("/unit-access", requireAccess, async (req, res) => {
  try {
    const result = await db.execute(sql9`
      SELECT ${CAMPOS3} FROM unit_access ORDER BY unit_id
    `);
    res.json(rowsOf4(result));
  } catch (err) {
    logger.error({ err }, "Error listando accesos");
    res.status(500).json({ error: "Error al leer los accesos" });
  }
});
router14.put("/unit-access/:unitId", requireAccess, async (req, res) => {
  const user = userOf4(req);
  const raw = Array.isArray(req.params.unitId) ? req.params.unitId[0] : req.params.unitId;
  const unitId = parseInt(raw, 10);
  if (isNaN(unitId) || unitId <= 0) {
    res.status(400).json({ error: "Unidad invalida" });
    return;
  }
  const parsed = UpsertBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" });
    return;
  }
  const { doorPin, wifiName, wifiPass, notes } = parsed.data;
  try {
    const result = await db.execute(sql9`
      INSERT INTO unit_access (unit_id, door_pin, wifi_name, wifi_pass, notes, updated_by, updated_at)
      VALUES (
        ${unitId}, ${doorPin ?? ""}, ${wifiName ?? ""}, ${wifiPass ?? ""},
        ${notes ?? ""}, ${user.username}, now()
      )
      ON CONFLICT (unit_id) DO UPDATE SET
        door_pin   = COALESCE(${doorPin ?? null}, unit_access.door_pin),
        wifi_name  = COALESCE(${wifiName ?? null}, unit_access.wifi_name),
        wifi_pass  = COALESCE(${wifiPass ?? null}, unit_access.wifi_pass),
        notes      = COALESCE(${notes ?? null}, unit_access.notes),
        updated_by = ${user.username},
        updated_at = now()
      RETURNING ${CAMPOS3}
    `);
    res.json(rowsOf4(result)[0]);
  } catch (err) {
    logger.error({ err }, "Error guardando el acceso");
    res.status(500).json({ error: "Error al guardar los accesos" });
  }
});
router14.delete("/unit-access/:unitId", requireAccess, async (req, res) => {
  const raw = Array.isArray(req.params.unitId) ? req.params.unitId[0] : req.params.unitId;
  const unitId = parseInt(raw, 10);
  if (isNaN(unitId)) {
    res.status(400).json({ error: "Unidad invalida" });
    return;
  }
  try {
    const result = await db.execute(sql9`
      DELETE FROM unit_access WHERE unit_id = ${unitId} RETURNING unit_id
    `);
    if (rowsOf4(result).length === 0) {
      res.status(404).json({ error: "No encontrado" });
      return;
    }
    res.sendStatus(204);
  } catch (err) {
    logger.error({ err }, "Error borrando el acceso");
    res.status(500).json({ error: "Error al borrar los accesos" });
  }
});
logger.info("Unit access router loaded");
var unitAccess_default = router14;

// servidor/routes/equipos.ts
import { Router as Router15 } from "express";
import { sql as sql10 } from "drizzle-orm";
import { z as z7 } from "zod";
import { v2 as cloudinary4 } from "cloudinary";
cloudinary4.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});
var router15 = Router15();
var userOf5 = (req) => req.user;
var rowsOf5 = (r) => r?.rows ?? r ?? [];
var tablaLista = null;
var asegurarTabla = () => {
  if (!tablaLista) {
    tablaLista = db.execute(sql10`
      CREATE TABLE IF NOT EXISTS equipos (
        id             SERIAL PRIMARY KEY,
        unit_id        INTEGER NOT NULL,
        tipo           TEXT NOT NULL,
        ubicacion      TEXT NOT NULL DEFAULT '',
        marca          TEXT NOT NULL DEFAULT '',
        modelo         TEXT NOT NULL DEFAULT '',
        serie          TEXT NOT NULL DEFAULT '',
        fecha_compra   DATE,
        garantia_hasta DATE,
        proveedor      TEXT NOT NULL DEFAULT '',
        notas          TEXT NOT NULL DEFAULT '',
        foto_url       TEXT,
        creado_por     TEXT NOT NULL DEFAULT '',
        created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `).then(() => void 0).catch((e) => {
      tablaLista = null;
      throw e;
    });
  }
  return tablaLista;
};
var Fecha = z7.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
var Texto = (max) => z7.string().max(max).optional();
var Base = {
  unitId: z7.number().int().positive(),
  tipo: z7.string().trim().min(1, "Falta el tipo de equipo").max(40),
  ubicacion: Texto(80),
  marca: Texto(80),
  modelo: Texto(120),
  serie: Texto(120),
  fechaCompra: Fecha,
  garantiaHasta: Fecha,
  proveedor: Texto(120),
  notas: Texto(1e3),
  fotoUrl: z7.string().url().nullable().optional()
};
var CreateBody2 = z7.object(Base);
var UpdateBody2 = z7.object(Base).partial();
var CAMPOS4 = sql10`
  id, unit_id AS "unitId", tipo, ubicacion, marca, modelo, serie,
  to_char(fecha_compra, 'YYYY-MM-DD')   AS "fechaCompra",
  to_char(garantia_hasta, 'YYYY-MM-DD') AS "garantiaHasta",
  proveedor, notas, foto_url AS "fotoUrl", creado_por AS "creadoPor",
  created_at AS "createdAt", updated_at AS "updatedAt"
`;
var fotoValida = (u) => !u || u.startsWith(`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`);
router15.get("/equipos", async (_req, res) => {
  try {
    await asegurarTabla();
    const r = await db.execute(sql10`SELECT ${CAMPOS4} FROM equipos ORDER BY unit_id, tipo, ubicacion, id`);
    res.json(rowsOf5(r));
  } catch (err) {
    logger.error({ err }, "Error listando equipos");
    res.status(500).json({ error: "Error al leer los equipos" });
  }
});
router15.post("/equipos/firma", async (req, res) => {
  const user = userOf5(req);
  if (!user) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const timestamp3 = Math.round(Date.now() / 1e3);
  const params = { folder: "porta-al-sole/equipos", public_id: `${user.username}_${Date.now()}`, timestamp: timestamp3 };
  const signature = cloudinary4.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET);
  res.json({ ...params, signature, apiKey: process.env.CLOUDINARY_API_KEY, cloudName: process.env.CLOUDINARY_CLOUD_NAME });
});
router15.post("/equipos", async (req, res) => {
  const user = userOf5(req);
  const p = CreateBody2.safeParse(req.body);
  if (!p.success) {
    res.status(400).json({ error: p.error.issues[0]?.message ?? "Datos inv\xE1lidos" });
    return;
  }
  const d = p.data;
  if (!fotoValida(d.fotoUrl)) {
    res.status(400).json({ error: "Foto de origen no v\xE1lido" });
    return;
  }
  try {
    await asegurarTabla();
    const r = await db.execute(sql10`
      INSERT INTO equipos (unit_id, tipo, ubicacion, marca, modelo, serie, fecha_compra, garantia_hasta, proveedor, notas, foto_url, creado_por)
      VALUES (${d.unitId}, ${d.tipo}, ${d.ubicacion ?? ""}, ${d.marca ?? ""}, ${d.modelo ?? ""}, ${d.serie ?? ""},
              ${d.fechaCompra ?? null}::date, ${d.garantiaHasta ?? null}::date, ${d.proveedor ?? ""}, ${d.notas ?? ""},
              ${d.fotoUrl ?? null}, ${user?.username ?? ""})
      RETURNING ${CAMPOS4}
    `);
    res.status(201).json(rowsOf5(r)[0]);
  } catch (err) {
    logger.error({ err }, "Error creando equipo");
    res.status(500).json({ error: "Error al guardar el equipo" });
  }
});
router15.patch("/equipos/:id", async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  const p = UpdateBody2.safeParse(req.body);
  if (!p.success) {
    res.status(400).json({ error: p.error.issues[0]?.message ?? "Datos inv\xE1lidos" });
    return;
  }
  const d = p.data;
  if (!fotoValida(d.fotoUrl)) {
    res.status(400).json({ error: "Foto de origen no v\xE1lido" });
    return;
  }
  const fecha2 = (v, col) => v === void 0 ? sql10.raw(col) : v === null ? sql10`NULL` : sql10`${v}::date`;
  try {
    await asegurarTabla();
    const r = await db.execute(sql10`
      UPDATE equipos SET
        unit_id        = COALESCE(${d.unitId ?? null}, unit_id),
        tipo           = COALESCE(${d.tipo ?? null}, tipo),
        ubicacion      = COALESCE(${d.ubicacion ?? null}, ubicacion),
        marca          = COALESCE(${d.marca ?? null}, marca),
        modelo         = COALESCE(${d.modelo ?? null}, modelo),
        serie          = COALESCE(${d.serie ?? null}, serie),
        fecha_compra   = ${fecha2(d.fechaCompra, "fecha_compra")},
        garantia_hasta = ${fecha2(d.garantiaHasta, "garantia_hasta")},
        proveedor      = COALESCE(${d.proveedor ?? null}, proveedor),
        notas          = COALESCE(${d.notas ?? null}, notas),
        foto_url       = ${d.fotoUrl === void 0 ? sql10.raw("foto_url") : sql10`${d.fotoUrl}`},
        updated_at     = now()
      WHERE id = ${id}
      RETURNING ${CAMPOS4}
    `);
    const row = rowsOf5(r)[0];
    if (!row) {
      res.status(404).json({ error: "Equipo no encontrado" });
      return;
    }
    res.json(row);
  } catch (err) {
    logger.error({ err }, "Error editando equipo");
    res.status(500).json({ error: "Error al guardar el equipo" });
  }
});
router15.delete("/equipos/:id", async (req, res) => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inv\xE1lido" });
    return;
  }
  try {
    await asegurarTabla();
    const r = await db.execute(sql10`DELETE FROM equipos WHERE id = ${id} RETURNING id`);
    if (!rowsOf5(r).length) {
      res.status(404).json({ error: "Equipo no encontrado" });
      return;
    }
    res.sendStatus(204);
  } catch (err) {
    logger.error({ err }, "Error borrando equipo");
    res.status(500).json({ error: "Error al borrar el equipo" });
  }
});
var equipos_default = router15;

// servidor/routes/index.ts
var router16 = Router16();
router16.use(health_default);
router16.use(auth_default);
router16.use(avisosCron);
router16.use(requireAuth, tasks_default);
router16.use(requireAuth, users_default);
router16.use(requireAuth, measurements_default);
router16.use(requireAuth, reservations_default);
router16.use(requireAuth, cancellations_default);
router16.use(requireAuth, expenses_default);
router16.use(requireAuth, maintTemplates_default);
router16.use(requireAuth, occupancy_default);
router16.use(requireAuth, invoices_default);
router16.use(requireAuth, findings_default);
router16.use(requireAuth, unitAccess_default);
router16.use(requireAuth, equipos_default);
router16.use(requireAuth, avisos_default);
var routes_default = router16;

// servidor/app.ts
var app = express();
app.use((req, _res, next) => {
  req.log = logger;
  next();
});
app.use(cors());
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));
app.use("/api", routes_default);
var app_default = app;
export {
  app_default as default
};

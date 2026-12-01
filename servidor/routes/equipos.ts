/**
 * Ficha de equipos por casa — 2026-12-01
 *
 * A/C, calentador, nevera, lavadora… de cada unidad, con marca, modelo, número de
 * serie, fecha de compra, garantía y foto de la placa. Sirve para pedir el repuesto
 * correcto y saber si algo todavía está en garantía.
 *
 *   GET    /api/equipos              → todos los equipos
 *   POST   /api/equipos              → crear
 *   PATCH  /api/equipos/:id          → editar
 *   DELETE /api/equipos/:id          → borrar
 *   POST   /api/equipos/firma        → firma para subir la foto de la placa directo a Cloudinary
 *
 * La tabla «equipos» se crea sola la primera vez (y entra en las copias de seguridad).
 */
import { Router, type IRouter } from "express";
import type { Request } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import type { JwtPayload } from "../lib/auth";
import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const router: IRouter = Router();
const userOf = (req: Request): JwtPayload | undefined => (req as Request & { user?: JwtPayload }).user;
const rowsOf = (r: unknown): any[] => (r as any)?.rows ?? (r as any) ?? [];

let tablaLista: Promise<void> | null = null;
const asegurarTabla = () => {
  if (!tablaLista) {
    tablaLista = db.execute(sql`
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
    `).then(() => undefined).catch(e => { tablaLista = null; throw e; });
  }
  return tablaLista;
};

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
const Texto = (max: number) => z.string().max(max).optional();
const Base = {
  unitId:        z.number().int().positive(),
  tipo:          z.string().trim().min(1, "Falta el tipo de equipo").max(40),
  ubicacion:     Texto(80),
  marca:         Texto(80),
  modelo:        Texto(120),
  serie:         Texto(120),
  fechaCompra:   Fecha,
  garantiaHasta: Fecha,
  proveedor:     Texto(120),
  notas:         Texto(1000),
  fotoUrl:       z.string().url().nullable().optional(),
};
const CreateBody = z.object(Base);
const UpdateBody = z.object(Base).partial();

const CAMPOS = sql`
  id, unit_id AS "unitId", tipo, ubicacion, marca, modelo, serie,
  to_char(fecha_compra, 'YYYY-MM-DD')   AS "fechaCompra",
  to_char(garantia_hasta, 'YYYY-MM-DD') AS "garantiaHasta",
  proveedor, notas, foto_url AS "fotoUrl", creado_por AS "creadoPor",
  created_at AS "createdAt", updated_at AS "updatedAt"
`;

// La foto tiene que ser de nuestra cuenta de Cloudinary
const fotoValida = (u?: string | null) => !u || u.startsWith(`https://res.cloudinary.com/${process.env.CLOUDINARY_CLOUD_NAME}/`);

router.get("/equipos", async (_req, res): Promise<void> => {
  try {
    await asegurarTabla();
    const r = await db.execute(sql`SELECT ${CAMPOS} FROM equipos ORDER BY unit_id, tipo, ubicacion, id`);
    res.json(rowsOf(r));
  } catch (err) {
    logger.error({ err }, "Error listando equipos");
    res.status(500).json({ error: "Error al leer los equipos" });
  }
});

router.post("/equipos/firma", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }
  const timestamp = Math.round(Date.now() / 1000);
  const params = { folder: "porta-al-sole/equipos", public_id: `${user.username}_${Date.now()}`, timestamp };
  const signature = cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET as string);
  res.json({ ...params, signature, apiKey: process.env.CLOUDINARY_API_KEY, cloudName: process.env.CLOUDINARY_CLOUD_NAME });
});

router.post("/equipos", async (req, res): Promise<void> => {
  const user = userOf(req);
  const p = CreateBody.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.issues[0]?.message ?? "Datos inválidos" }); return; }
  const d = p.data;
  if (!fotoValida(d.fotoUrl)) { res.status(400).json({ error: "Foto de origen no válido" }); return; }
  try {
    await asegurarTabla();
    const r = await db.execute(sql`
      INSERT INTO equipos (unit_id, tipo, ubicacion, marca, modelo, serie, fecha_compra, garantia_hasta, proveedor, notas, foto_url, creado_por)
      VALUES (${d.unitId}, ${d.tipo}, ${d.ubicacion ?? ""}, ${d.marca ?? ""}, ${d.modelo ?? ""}, ${d.serie ?? ""},
              ${d.fechaCompra ?? null}::date, ${d.garantiaHasta ?? null}::date, ${d.proveedor ?? ""}, ${d.notas ?? ""},
              ${d.fotoUrl ?? null}, ${user?.username ?? ""})
      RETURNING ${CAMPOS}
    `);
    res.status(201).json(rowsOf(r)[0]);
  } catch (err) {
    logger.error({ err }, "Error creando equipo");
    res.status(500).json({ error: "Error al guardar el equipo" });
  }
});

router.patch("/equipos/:id", async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }
  const p = UpdateBody.safeParse(req.body);
  if (!p.success) { res.status(400).json({ error: p.error.issues[0]?.message ?? "Datos inválidos" }); return; }
  const d = p.data;
  if (!fotoValida(d.fotoUrl)) { res.status(400).json({ error: "Foto de origen no válido" }); return; }
  // Para las fechas y la foto, «null» significa borrar; «ausente» significa no tocar
  const fecha = (v: string | null | undefined, col: string) =>
    v === undefined ? sql.raw(col) : v === null ? sql`NULL` : sql`${v}::date`;
  try {
    await asegurarTabla();
    const r = await db.execute(sql`
      UPDATE equipos SET
        unit_id        = COALESCE(${d.unitId ?? null}, unit_id),
        tipo           = COALESCE(${d.tipo ?? null}, tipo),
        ubicacion      = COALESCE(${d.ubicacion ?? null}, ubicacion),
        marca          = COALESCE(${d.marca ?? null}, marca),
        modelo         = COALESCE(${d.modelo ?? null}, modelo),
        serie          = COALESCE(${d.serie ?? null}, serie),
        fecha_compra   = ${fecha(d.fechaCompra, "fecha_compra")},
        garantia_hasta = ${fecha(d.garantiaHasta, "garantia_hasta")},
        proveedor      = COALESCE(${d.proveedor ?? null}, proveedor),
        notas          = COALESCE(${d.notas ?? null}, notas),
        foto_url       = ${d.fotoUrl === undefined ? sql.raw("foto_url") : sql`${d.fotoUrl}`},
        updated_at     = now()
      WHERE id = ${id}
      RETURNING ${CAMPOS}
    `);
    const row = rowsOf(r)[0];
    if (!row) { res.status(404).json({ error: "Equipo no encontrado" }); return; }
    res.json(row);
  } catch (err) {
    logger.error({ err }, "Error editando equipo");
    res.status(500).json({ error: "Error al guardar el equipo" });
  }
});

router.delete("/equipos/:id", async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id), 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }
  try {
    await asegurarTabla();
    const r = await db.execute(sql`DELETE FROM equipos WHERE id = ${id} RETURNING id`);
    if (!rowsOf(r).length) { res.status(404).json({ error: "Equipo no encontrado" }); return; }
    res.sendStatus(204);
  } catch (err) {
    logger.error({ err }, "Error borrando equipo");
    res.status(500).json({ error: "Error al borrar el equipo" });
  }
});

export default router;

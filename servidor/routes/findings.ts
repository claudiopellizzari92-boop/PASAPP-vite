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

const userOf = (req: Request): JwtPayload | undefined =>
  (req as Request & { user?: JwtPayload }).user;

const Severity = z.enum(["leve", "normal", "grave"]);
const Status   = z.enum(["pendiente", "reclamado", "resuelto"]);
/** "unidad" = problema fisico en un apartamento · "servicio" = falla de Bocobay */
const Kind     = z.enum(["unidad", "servicio"]);

const CreateBody = z.object({
  // Los problemas de servicio (recepcion sin personal, sin respuesta) no
  // pertenecen a ninguna unidad.
  kind:        Kind.optional(),
  unitId:      z.number().int().positive().nullable().optional(),
  guest:       z.string().max(120).optional(),
  detectedTime: z.string().max(10).optional(),
  title:       z.string().trim().min(1, "Falta la descripcion breve").max(200),
  description: z.string().max(2000).optional(),
  category:    z.string().max(40).optional(),
  severity:    Severity.optional(),
  detectedAt:  z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  photos:      z.array(z.string().startsWith("data:image/")).max(6).optional(),
});

const UpdateBody = z.object({
  kind:        Kind.optional(),
  unitId:      z.number().int().positive().nullable().optional(),
  guest:       z.string().max(120).optional(),
  detectedTime: z.string().max(10).optional(),
  title:       z.string().trim().min(1).max(200).optional(),
  description: z.string().max(2000).optional(),
  category:    z.string().max(40).optional(),
  severity:    Severity.optional(),
  status:      Status.optional(),
  detectedAt:  z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  notes:       z.string().max(2000).optional(),
});

const rowsOf = (r: unknown): any[] => (r as any)?.rows ?? (r as any) ?? [];

const CAMPOS = sql`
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

/** Las fechas DATE vuelven como Date u objeto segun el driver: normalizar a texto. */
const fecha = (v: unknown): string | null => {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};
const limpiar = (r: any) => ({
  ...r,
  detectedAt: fecha(r.detectedAt),
  claimedAt:  fecha(r.claimedAt),
  resolvedAt: fecha(r.resolvedAt),
  photos:     Array.isArray(r.photos) ? r.photos : [],
});

/**
 * GET /api/findings
 *
 * Hallazgos sobre el mantenimiento que hace Bocobay. Todos los usuarios
 * autenticados los ven: Ricardo los carga, el admin los lleva a la reunion.
 */
router.get("/findings", async (req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`
      SELECT ${CAMPOS} FROM findings
      ORDER BY detected_at DESC, id DESC
      LIMIT 1000
    `);
    res.json(rowsOf(result).map(limpiar));
  } catch (err) {
    logger.error({ err }, "Error listando hallazgos");
    res.status(500).json({ error: "Error al leer los hallazgos" });
  }
});

/**
 * POST /api/findings
 * Las fotos llegan en base64 y se suben a Cloudinary antes de guardar.
 */
router.post("/findings", async (req, res): Promise<void> => {
  const user = userOf(req);
  if (!user) { res.status(401).json({ error: "No autorizado" }); return; }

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

  const urls: string[] = [];
  try {
    for (const data of photos ?? []) {
      const up = await cloudinary.uploader.upload(data, {
        folder: `porta-al-sole/findings/${esServicio ? "servicio" : unitId}`,
        public_id: `hallazgo_${Date.now()}_${urls.length}`,
        overwrite: false,
        resource_type: "image",
        transformation: [{ quality: "auto", fetch_format: "auto" }],
      });
      urls.push(up.secure_url);
    }
  } catch (err) {
    logger.error({ err }, "Cloudinary upload failed (findings)");
    res.status(500).json({ error: "Error al subir las fotos del hallazgo" });
    return;
  }

  try {
    const result = await db.execute(sql`
      INSERT INTO findings
        (kind, unit_id, guest, detected_time, title, description, category,
         severity, photos, reported_by, detected_at)
      VALUES (
        ${kind ?? "unidad"}, ${esServicio ? null : unitId}, ${guest ?? ""},
        ${detectedTime ?? ""}, ${title}, ${description ?? ""}, ${category ?? "otro"},
        ${severity ?? "normal"}, ${JSON.stringify(urls)}::jsonb,
        ${user.username}, ${detectedAt ?? null}::date
      )
      RETURNING ${CAMPOS}
    `);
    res.status(201).json(limpiar(rowsOf(result)[0]));
  } catch (err) {
    logger.error({ err }, "Error guardando el hallazgo");
    res.status(500).json({ error: "Error al guardar el hallazgo" });
  }
});

/**
 * PATCH /api/findings/:id
 *
 * Al cambiar de estado se sellan las fechas correspondientes: claimed_at marca
 * cuando se reclamo en una reunion, y es lo que permite decir despues "esto lo
 * vengo reclamando hace tres meses".
 */
router.patch("/findings/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID invalido" }); return; }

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
    const result = await db.execute(sql`
      UPDATE findings SET
        kind        = COALESCE(${d.kind ?? null}, kind),
        unit_id     = CASE WHEN ${d.kind ?? null} = 'servicio' THEN NULL
                           ELSE COALESCE(${d.unitId ?? null}, unit_id) END,
        guest       = COALESCE(${d.guest ?? null}, guest),
        detected_time = COALESCE(${d.detectedTime ?? null}, detected_time),
        title       = COALESCE(${d.title       ?? null}, title),
        description = COALESCE(${d.description ?? null}, description),
        category    = COALESCE(${d.category    ?? null}, category),
        severity    = COALESCE(${d.severity    ?? null}, severity),
        status      = COALESCE(${d.status      ?? null}, status),
        notes       = COALESCE(${d.notes       ?? null}, notes),
        detected_at = COALESCE(${d.detectedAt  ?? null}::date, detected_at),
        claimed_at  = CASE WHEN ${d.status ?? null} = 'reclamado' AND claimed_at IS NULL
                           THEN CURRENT_DATE ELSE claimed_at END,
        resolved_at = CASE WHEN ${d.status ?? null} = 'resuelto' THEN CURRENT_DATE
                           WHEN ${d.status ?? null} IN ('pendiente','reclamado') THEN NULL
                           ELSE resolved_at END
      WHERE id = ${id}
      RETURNING ${CAMPOS}
    `);
    const row = rowsOf(result)[0];
    if (!row) { res.status(404).json({ error: "Hallazgo no encontrado" }); return; }
    res.json(limpiar(row));
  } catch (err) {
    logger.error({ err }, "Error actualizando el hallazgo");
    res.status(500).json({ error: "Error al actualizar el hallazgo" });
  }
});

/**
 * POST /api/findings/:id/photo
 * Agregar una foto a un hallazgo ya cargado.
 */
router.post("/findings/:id/photo", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID invalido" }); return; }

  const { data } = req.body as { data?: string };
  if (!data || !data.startsWith("data:image/")) {
    res.status(400).json({ error: "Se requiere una imagen en base64" });
    return;
  }

  try {
    const existe = rowsOf(await db.execute(sql`SELECT unit_id FROM findings WHERE id = ${id}`))[0];
    if (!existe) { res.status(404).json({ error: "Hallazgo no encontrado" }); return; }

    const up = await cloudinary.uploader.upload(data, {
      folder: `porta-al-sole/findings/${existe.unit_id ?? "servicio"}`,
      public_id: `hallazgo_${id}_${Date.now()}`,
      overwrite: false,
      resource_type: "image",
      transformation: [{ quality: "auto", fetch_format: "auto" }],
    });

    const result = await db.execute(sql`
      UPDATE findings
      SET photos = photos || ${JSON.stringify([up.secure_url])}::jsonb
      WHERE id = ${id}
      RETURNING ${CAMPOS}
    `);
    res.json(limpiar(rowsOf(result)[0]));
  } catch (err) {
    logger.error({ err }, "Error agregando foto al hallazgo");
    res.status(500).json({ error: "Error al subir la foto" });
  }
});

/** DELETE /api/findings/:id */
router.delete("/findings/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID invalido" }); return; }

  try {
    const result = await db.execute(sql`DELETE FROM findings WHERE id = ${id} RETURNING id`);
    if (rowsOf(result).length === 0) {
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

export default router;

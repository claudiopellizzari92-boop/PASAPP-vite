import { Router, type IRouter } from "express";
import type { Request, Response, NextFunction } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
import type { JwtPayload } from "../lib/auth";

const router: IRouter = Router();

/**
 * Quienes pueden ver y editar los accesos de las unidades.
 * Son credenciales de acceso fisico: la restriccion va en el servidor, no en
 * la interfaz, para que conocer la URL no alcance para leerlas.
 */
const CON_ACCESO = new Set(["admin", "ricardo"]);

const userOf = (req: Request): JwtPayload | undefined =>
  (req as Request & { user?: JwtPayload }).user;

function requireAccess(req: Request, res: Response, next: NextFunction): void {
  const user = userOf(req);
  if (!user || !CON_ACCESO.has(user.username)) {
    // 404 y no 403: no hace falta confirmar que estos datos existen.
    res.status(404).json({ error: "No encontrado" });
    return;
  }
  next();
}

const UpsertBody = z.object({
  doorPin:  z.string().max(40).optional(),
  wifiName: z.string().max(80).optional(),
  wifiPass: z.string().max(120).optional(),
  notes:    z.string().max(500).optional(),
});

const rowsOf = (r: unknown): any[] => (r as any)?.rows ?? (r as any) ?? [];

const CAMPOS = sql`
  unit_id    AS "unitId",
  door_pin   AS "doorPin",
  wifi_name  AS "wifiName",
  wifi_pass  AS "wifiPass",
  notes,
  updated_by AS "updatedBy",
  updated_at AS "updatedAt"
`;

/** GET /api/unit-access — todos los accesos de una sola vez */
router.get("/unit-access", requireAccess, async (req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`
      SELECT ${CAMPOS} FROM unit_access ORDER BY unit_id
    `);
    res.json(rowsOf(result));
  } catch (err) {
    logger.error({ err }, "Error listando accesos");
    res.status(500).json({ error: "Error al leer los accesos" });
  }
});

/**
 * PUT /api/unit-access/:unitId
 *
 * Crea o actualiza en una sola sentencia. La unidad es clave primaria, asi que
 * ON CONFLICT garantiza que nunca haya dos registros para la misma casa.
 */
router.put("/unit-access/:unitId", requireAccess, async (req, res): Promise<void> => {
  const user = userOf(req)!;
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
    const result = await db.execute(sql`
      INSERT INTO unit_access (unit_id, door_pin, wifi_name, wifi_pass, notes, updated_by, updated_at)
      VALUES (
        ${unitId}, ${doorPin ?? ""}, ${wifiName ?? ""}, ${wifiPass ?? ""},
        ${notes ?? ""}, ${user.username}, now()
      )
      ON CONFLICT (unit_id) DO UPDATE SET
        door_pin   = COALESCE(${doorPin  ?? null}, unit_access.door_pin),
        wifi_name  = COALESCE(${wifiName ?? null}, unit_access.wifi_name),
        wifi_pass  = COALESCE(${wifiPass ?? null}, unit_access.wifi_pass),
        notes      = COALESCE(${notes    ?? null}, unit_access.notes),
        updated_by = ${user.username},
        updated_at = now()
      RETURNING ${CAMPOS}
    `);
    res.json(rowsOf(result)[0]);
  } catch (err) {
    logger.error({ err }, "Error guardando el acceso");
    res.status(500).json({ error: "Error al guardar los accesos" });
  }
});

/** DELETE /api/unit-access/:unitId */
router.delete("/unit-access/:unitId", requireAccess, async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.unitId) ? req.params.unitId[0] : req.params.unitId;
  const unitId = parseInt(raw, 10);
  if (isNaN(unitId)) { res.status(400).json({ error: "Unidad invalida" }); return; }

  try {
    const result = await db.execute(sql`
      DELETE FROM unit_access WHERE unit_id = ${unitId} RETURNING unit_id
    `);
    if (rowsOf(result).length === 0) {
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

export default router;

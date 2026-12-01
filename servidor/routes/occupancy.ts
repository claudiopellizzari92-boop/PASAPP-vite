import { Router, type IRouter } from "express";
import { sql } from "drizzle-orm";
import { db } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";

const router: IRouter = Router();

/** Aruba es UTC-4 fijo, sin horario de verano. */
const TZ = "America/Aruba";

const OccupancyQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/**
 * GET /api/occupancy/weekly?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * Noches ocupadas por unidad y semana ISO, para normalizar los consumos
 * de measurements (que se guardan con la misma clave "YYYY-Www").
 *
 * Una noche pertenece al dia del check-in y siguientes, pero NO al dia del
 * check-out: una reserva del 24 al 28 son 4 noches (24, 25, 26, 27).
 *
 * Respuesta:
 * [
 *   { "unitId": 8, "week": "2026-W31", "nights": 5 },
 *   { "unitId": 8, "week": "2026-W32", "nights": 7 }
 * ]
 */
router.get("/occupancy/weekly", async (req, res): Promise<void> => {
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
    // Una noche puede quedar cubierta por dos reservas solapadas (datos sucios
    // de Hostaway). El DISTINCT dentro de la CTE evita contarla dos veces.
    const result = await db.execute(sql`
      WITH noches AS (
        SELECT DISTINCT
          r.unit_id,
          gs::date AS noche
        FROM reservations r
        CROSS JOIN LATERAL generate_series(
          (r.check_in  AT TIME ZONE ${TZ})::date,
          (r.check_out AT TIME ZONE ${TZ})::date - INTERVAL '1 day',
          INTERVAL '1 day'
        ) AS gs
        WHERE r.unit_id IS NOT NULL
          AND (r.check_out AT TIME ZONE ${TZ})::date >  ${from}::date
          AND (r.check_in  AT TIME ZONE ${TZ})::date <= ${to}::date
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

    // Drizzle devuelve { rows } con node-postgres y un array plano con postgres-js.
    const rows = (result as any)?.rows ?? result ?? [];
    res.json(rows);
  } catch (err) {
    logger.error({ err }, "Error calculando ocupacion");
    res.status(500).json({ error: "Error al calcular la ocupacion" });
  }
});

logger.info("Occupancy router loaded");

export default router;

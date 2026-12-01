import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// 7 parametros por fila y Postgres admite 65535 por sentencia.
const MAX_FILAS = 5000;

// Get all cancellations
router.get("/cancellations", async (req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`SELECT * FROM cancellations ORDER BY check_in ASC`);
    res.json((result as any).rows ?? result);
  } catch (e) {
    logger.error({ e }, "Error listando cancelaciones");
    res.status(500).json({ error: "Error al obtener cancelaciones" });
  }
});

/**
 * POST /api/cancellations
 *
 * Reemplaza el listado completo. La app fusiona el CSV nuevo con lo que ya
 * tenia y manda la lista final, asi que aca no hay logica de mezcla.
 *
 * El borrado y la insercion van en UNA sola sentencia: Postgres la ejecuta de
 * forma atomica, de modo que un corte de conexion no puede dejar la tabla vacia
 * a medio camino.
 */
router.post("/cancellations", async (req, res): Promise<void> => {
  const { cancellations } = req.body as { cancellations: any[] };
  if (!Array.isArray(cancellations)) {
    res.status(400).json({ error: "Se requiere array de cancelaciones" });
    return;
  }
  if (cancellations.length > MAX_FILAS) {
    res.status(400).json({ error: `Demasiadas cancelaciones (${cancellations.length}). El maximo por carga es ${MAX_FILAS}.` });
    return;
  }

  try {
    if (cancellations.length === 0) {
      await db.execute(sql`DELETE FROM cancellations`);
      logger.info({ count: 0 }, "Cancellations cleared");
      res.json({ ok: true, count: 0 });
      return;
    }

    const filas = cancellations.map(r => sql`(
      ${r.unitId},
      ${r.guest || ""},
      ${r.checkIn},
      ${r.checkOut},
      ${r.income || ""},
      ${r.hostawayId || ""},
      ${r.reservationId || null}
    )`);

    await db.execute(sql`
      WITH borrado AS (DELETE FROM cancellations RETURNING 1)
      INSERT INTO cancellations
        (unit_id, guest, check_in, check_out, income, hostaway_id, reservation_id)
      VALUES ${sql.join(filas, sql`, `)}
    `);

    logger.info({ count: cancellations.length }, "Cancellations updated");
    res.json({ ok: true, count: cancellations.length });
  } catch (e) {
    logger.error({ e }, "Error saving cancellations");
    res.status(500).json({ error: "Error al guardar cancelaciones" });
  }
});

export default router;

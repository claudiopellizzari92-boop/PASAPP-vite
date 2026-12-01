import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// 8 parametros por fila y Postgres admite 65535 por sentencia.
// El tope real esta muy por encima de lo que puede tener la propiedad.
const MAX_FILAS = 5000;

// Get all reservations
router.get("/reservations", async (req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`SELECT * FROM reservations ORDER BY check_in ASC`);
    res.json((result as any).rows ?? result);
  } catch (e) {
    logger.error({ e }, "Error listando reservaciones");
    res.status(500).json({ error: "Error al obtener reservaciones" });
  }
});

/**
 * POST /api/reservations
 *
 * Reemplaza el listado completo. La app fusiona el CSV nuevo con lo que ya
 * tenia y manda la lista final, asi que aca no hay logica de mezcla.
 *
 * El borrado y la insercion van en UNA sola sentencia a proposito: Postgres la
 * ejecuta de forma atomica, de modo que un corte de conexion no puede dejar la
 * tabla vacia a medio camino. La version anterior borraba primero e insertaba
 * fila por fila, lo que con miles de reservas era una perdida de datos esperando
 * a ocurrir.
 */
router.post("/reservations", async (req, res): Promise<void> => {
  const { reservations } = req.body as { reservations: any[] };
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
      await db.execute(sql`DELETE FROM reservations`);
      logger.info({ count: 0 }, "Reservations cleared");
      res.json({ ok: true, count: 0 });
      return;
    }

    const filas = reservations.map(r => sql`(
      ${r.unitId},
      ${r.guest || ""},
      ${r.checkIn},
      ${r.checkOut},
      ${r.income || ""},
      ${r.hostawayId || ""},
      ${r.reservationId || null},
      ${r.isOwner === true}
    )`);

    await db.execute(sql`
      WITH borrado AS (DELETE FROM reservations RETURNING 1)
      INSERT INTO reservations
        (unit_id, guest, check_in, check_out, income, hostaway_id, reservation_id, is_owner)
      VALUES ${sql.join(filas, sql`, `)}
    `);

    logger.info({ count: reservations.length }, "Reservations updated");
    res.json({ ok: true, count: reservations.length });
  } catch (e) {
    logger.error({ e }, "Error saving reservations");
    res.status(500).json({ error: "Error al guardar reservaciones" });
  }
});

export default router;

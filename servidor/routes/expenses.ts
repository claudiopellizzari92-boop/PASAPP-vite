import { Router, type IRouter, type Request, type Response, type NextFunction } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// Los gastos son información financiera: solo el administrador puede verlos o modificarlos.
// Antes cualquier usuario con sesión (Ricardo, Toro, Carlos...) podía leerlos y, con
// /expenses/delete-range, borrar todos los de un rango de fechas.
//
// IMPORTANTE: el control va con la ruta ("/expenses"), no en todo el router. En index.ts cada
// router recibe TODAS las peticiones; si el control fuera global, bloquearía también las
// pantallas que se montan después de gastos (facturas, hallazgos, accesos...).
function soloAdmin(req: Request, res: Response, next: NextFunction): void {
  const username = (req as any).user?.username;
  if (username === "admin") { next(); return; }
  logger.warn({ username, method: req.method, path: req.path }, "Acceso denegado a gastos");
  res.status(403).json({ error: "Solo el administrador puede acceder a los gastos" });
}
router.use("/expenses", soloAdmin);

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// Get all expenses
router.get("/expenses", async (req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`SELECT * FROM expenses ORDER BY date DESC, id DESC`);
    res.json(result.rows);
  } catch (e) {
    logger.error({ e }, "Error fetching expenses");
    res.status(500).json({ error: "Error al obtener gastos" });
  }
});

// Create a single expense
router.post("/expenses", async (req, res): Promise<void> => {
  const { unitId, concept, amount, category, date } = req.body as {
    unitId: number; concept: string; amount: number; category?: string; date?: string;
  };

  if (unitId == null || !concept || amount == null) {
    res.status(400).json({ error: "Faltan datos (unitId, concept, amount)" });
    return;
  }

  try {
    const result = await db.execute(sql`
      INSERT INTO expenses (unit_id, concept, amount, category, date, created_by)
      VALUES (${unitId}, ${concept}, ${amount}, ${category || ''}, ${date || new Date().toISOString().slice(0,10)}, ${(req as any).user?.username || ''})
      RETURNING *
    `);
    logger.info({ unitId, amount }, "Expense created");
    res.json(result.rows[0]);
  } catch (e) {
    logger.error({ e }, "Error saving expense");
    res.status(500).json({ error: "Error al guardar gasto" });
  }
});

// Bulk import (e.g. from QuickBooks CSV)
router.post("/expenses/bulk", async (req, res): Promise<void> => {
  const { expenses } = req.body as { expenses: any[] };
  if (!Array.isArray(expenses) || expenses.length === 0) {
    res.status(400).json({ error: "Se requiere array de gastos" });
    return;
  }

  try {
    let count = 0;
    for (const e of expenses) {
      if (e.unitId == null || !e.concept || e.amount == null) continue;
      await db.execute(sql`
        INSERT INTO expenses (unit_id, concept, amount, category, date, created_by)
        VALUES (${e.unitId}, ${e.concept}, ${e.amount}, ${e.category || ''}, ${e.date || new Date().toISOString().slice(0,10)}, ${(req as any).user?.username || ''})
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

// Update an expense
router.patch("/expenses/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "ID inválido" }); return; }
  const { unitId, concept, amount, category, date } = req.body as {
    unitId?: number; concept?: string; amount?: number; category?: string; date?: string;
  };
  try {
    const result = await db.execute(sql`
      UPDATE expenses SET
        unit_id  = COALESCE(${unitId ?? null}, unit_id),
        concept  = COALESCE(${concept ?? null}, concept),
        amount   = COALESCE(${amount ?? null}, amount),
        category = COALESCE(${category ?? null}, category),
        date     = COALESCE(${date ?? null}, date)
      WHERE id = ${id}
      RETURNING *
    `);
    if (!result.rows.length) { res.status(404).json({ error: "Gasto no encontrado" }); return; }
    res.json(result.rows[0]);
  } catch (e) {
    logger.error({ e }, "Error updating expense");
    res.status(500).json({ error: "Error al actualizar gasto" });
  }
});

// Bulk delete by date range (used by "Borrar período" and re-imports)
router.post("/expenses/delete-range", async (req, res): Promise<void> => {
  const { from, to } = req.body as { from: string; to: string };
  // Formato estricto: un valor mal formado no debe llegar a la base, y un rango invertido
  // no tiene sentido. (No se limita la duración: una reimportación puede abarcar años.)
  if (typeof from !== "string" || typeof to !== "string" || !FECHA.test(from) || !FECHA.test(to)) {
    res.status(400).json({ error: "Se requiere from y to (YYYY-MM-DD)" });
    return;
  }
  if (from > to) {
    res.status(400).json({ error: "El rango es inválido: from es posterior a to" });
    return;
  }
  try {
    const result = await db.execute(sql`
      DELETE FROM expenses WHERE date >= ${from} AND date <= ${to}
    `);
    const count = (result as any).rowCount ?? 0;
    // Queda en el registro quién borró qué: es la operación más destructiva de este archivo.
    logger.warn({ from, to, count, by: (req as any).user?.username }, "Expenses range deleted");
    res.json({ ok: true, count });
  } catch (e) {
    logger.error({ e }, "Error deleting expenses range");
    res.status(500).json({ error: "Error al borrar gastos del período" });
  }
});

// Delete an expense
router.delete("/expenses/:id", async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: "ID inválido" }); return; }
  try {
    await db.execute(sql`DELETE FROM expenses WHERE id = ${id}`);
    res.status(204).end();
  } catch (e) {
    logger.error({ e }, "Error deleting expense");
    res.status(500).json({ error: "Error al borrar gasto" });
  }
});

export default router;

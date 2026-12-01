import { Router, type IRouter } from "express";
import { eq, and } from "drizzle-orm";
import { db, measurementsTable } from "@workspace/db";
import { z } from "zod";
import { logger } from "../lib/logger";
const router: IRouter = Router();

// El agua se lee cada lunes y se guarda por semana ISO ("2026-W36").
// La luz llega en la factura mensual de ELMAR y se guarda por mes ("2026-09").
// El propio formato distingue los dos casos, asi que no hace falta una columna
// nueva: lo unico que cambia es que la validacion acepte ambos.
const PERIODO = /^\d{4}-(W\d{2}|\d{2})$/;

const CreateMeasurementBody = z.object({
  unitId: z.number().int().positive(),
  type: z.enum(["agua", "luz"]),
  week: z.string().regex(PERIODO, "Periodo invalido: se espera YYYY-Www o YYYY-MM"),
  value: z.number().nonnegative(),
});
const UpdateMeasurementBody = z.object({
  value: z.number().nonnegative(),
});
router.get("/measurements", async (req, res): Promise<void> => {
  const unitIdRaw = req.query["unitId"] as string | undefined;
  if (unitIdRaw !== undefined) {
    const unitId = parseInt(unitIdRaw, 10);
    if (isNaN(unitId)) {
      res.status(400).json({ error: "unitId inválido" });
      return;
    }
    const rows = await db
      .select()
      .from(measurementsTable)
      .where(eq(measurementsTable.unitId, unitId))
      .orderBy(measurementsTable.week);
    res.json(rows);
    return;
  }
  const rows = await db
    .select()
    .from(measurementsTable)
    .orderBy(measurementsTable.week, measurementsTable.unitId);
  res.json(rows);
});
router.post("/measurements", async (req, res): Promise<void> => {
  const parsed = CreateMeasurementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { unitId, type, week, value } = parsed.data;
  const existing = await db
    .select()
    .from(measurementsTable)
    .where(and(
      eq(measurementsTable.unitId, unitId),
      eq(measurementsTable.type, type),
      eq(measurementsTable.week, week),
    ))
    .limit(1);
  if (existing.length > 0) {
    const [updated] = await db
      .update(measurementsTable)
      .set({ value })
      .where(eq(measurementsTable.id, existing[0].id))
      .returning();
    res.json(updated);
    return;
  }
  const [row] = await db
    .insert(measurementsTable)
    .values({ unitId, type, week, value })
    .returning();
  res.status(201).json(row);
});
router.patch("/measurements/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }
  const parsed = UpdateMeasurementBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const existing = await db
    .select()
    .from(measurementsTable)
    .where(eq(measurementsTable.id, id))
    .limit(1);
  if (!existing[0]) { res.status(404).json({ error: "Medición no encontrada" }); return; }
  const [updated] = await db
    .update(measurementsTable)
    .set({ value: parsed.data.value })
    .where(eq(measurementsTable.id, id))
    .returning();
  res.json(updated);
});
router.delete("/measurements/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }
  const [row] = await db
    .delete(measurementsTable)
    .where(eq(measurementsTable.id, id))
    .returning();
  if (!row) { res.status(404).json({ error: "Medición no encontrada" }); return; }
  res.sendStatus(204);
});
logger.info("Measurements router loaded");
export default router;

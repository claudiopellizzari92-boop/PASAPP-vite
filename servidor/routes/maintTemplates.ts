import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { logger } from "../lib/logger";

const router: IRouter = Router();

// Get all templates
router.get("/maint-templates", async (req, res): Promise<void> => {
  try {
    const result = await db.execute(sql`SELECT * FROM maint_templates ORDER BY title ASC`);
    res.json(result.rows);
  } catch (e) {
    logger.error({ e }, "Error fetching maint templates");
    res.status(500).json({ error: "Error al obtener plantillas" });
  }
});

// Create a template
router.post("/maint-templates", async (req, res): Promise<void> => {
  const { title, description, category, intervalDays, assignee, unitIds } = req.body as {
    title: string; description?: string; category?: string;
    intervalDays: number; assignee?: string; unitIds: number[];
  };

  if (!title || !intervalDays || !Array.isArray(unitIds) || unitIds.length === 0) {
    res.status(400).json({ error: "Faltan datos (title, intervalDays, unitIds)" });
    return;
  }

  try {
    const result = await db.execute(sql`
      INSERT INTO maint_templates (title, description, category, interval_days, assignee, unit_ids)
      VALUES (
        ${title}, ${description || ''}, ${category || 'mantenimiento'},
        ${intervalDays}, ${assignee || ''}, ${sql.raw(`ARRAY[${unitIds.map(Number).join(',')}]::integer[]`)}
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

// Update a template
router.patch("/maint-templates/:id", async (req, res): Promise<void> => {
  const { title, description, category, intervalDays, assignee, unitIds, active } = req.body as any;
  try {
    const unitsClause = Array.isArray(unitIds) && unitIds.length
      ? sql.raw(`ARRAY[${unitIds.map(Number).join(',')}]::integer[]`)
      : null;
    const result = await db.execute(sql`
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
    if (!result.rows.length) { res.status(404).json({ error: "Plantilla no encontrada" }); return; }
    res.json(result.rows[0]);
  } catch (e) {
    logger.error({ e }, "Error updating maint template");
    res.status(500).json({ error: "Error al actualizar plantilla" });
  }
});

// Delete a template
router.delete("/maint-templates/:id", async (req, res): Promise<void> => {
  try {
    await db.execute(sql`DELETE FROM maint_templates WHERE id = ${Number(req.params.id)}`);
    res.status(204).end();
  } catch (e) {
    logger.error({ e }, "Error deleting maint template");
    res.status(500).json({ error: "Error al borrar plantilla" });
  }
});

export default router;

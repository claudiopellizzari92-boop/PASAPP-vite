import { avisar } from "./avisos";
import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, tasksTable } from "@workspace/db";
import {
  ListTasksResponse,
  CreateTaskBody,
  UpdateTaskParams,
  UpdateTaskBody,
  UpdateTaskResponse,
  DeleteTaskParams,
  AddTaskNoteParams,
  AddTaskNoteBody,
  AddTaskNoteResponse,
} from "@workspace/api-zod";
import { logger } from "../lib/logger";
import { v2 as cloudinary } from "cloudinary";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const router: IRouter = Router();

function today(): string {
  return new Date().toISOString().split("T")[0];
}

router.get("/tasks", async (req, res): Promise<void> => {
  const rows = await db.select().from(tasksTable).orderBy(tasksTable.id);
  res.json(ListTasksResponse.parse(rows));
});

router.post("/tasks", async (req, res): Promise<void> => {
  const parsed = CreateTaskBody.safeParse(req.body);
  if (!parsed.success) {
    req.log.warn({ error: parsed.error.message }, "Invalid create task body");
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const createdAt = today();

  const [task] = await db
    .insert(tasksTable)
    .values({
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
      history: [{ date: createdAt, action: "Tarea creada", user: data.assignee || "Sistema" }],
    })
    .returning();

  res.status(201).json(task);
});

router.patch("/tasks/:id", async (req, res): Promise<void> => {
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

  const existing = await db
    .select()
    .from(tasksTable)
    .where(eq(tasksTable.id, params.data.id));

  if (!existing[0]) {
    res.status(404).json({ error: "Tarea no encontrada" });
    return;
  }

  const updates: Partial<typeof tasksTable.$inferInsert> = {};
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.priority !== undefined) updates.priority = parsed.data.priority;
  if (parsed.data.assignee !== undefined) updates.assignee = parsed.data.assignee;
  if (parsed.data.dueDate !== undefined) updates.dueDate = parsed.data.dueDate;
  if (parsed.data.photosStart !== undefined) updates.photosStart = parsed.data.photosStart;
  if (parsed.data.photosComplete !== undefined) updates.photosComplete = parsed.data.photosComplete;

  // Título y descripción: el schema zod los filtra, así que se leen directo del body
  // con validación manual (solo strings, título no vacío).
  const rawTitle = typeof (req.body as any)?.title === "string" ? (req.body as any).title.trim() : undefined;
  const rawDesc  = typeof (req.body as any)?.description === "string" ? (req.body as any).description : undefined;
  if (rawTitle) updates.title = rawTitle;
  if (rawDesc !== undefined) updates.description = rawDesc;

  const titleChanged = !!rawTitle && rawTitle !== existing[0].title;

  const historyEntry = {
    date: today(),
    action: titleChanged
      ? `Título → ${rawTitle}`
      : buildUpdateAction(parsed.data),
    user: parsed.data.assignee || existing[0].assignee || "Sistema",
  };

  // Only add history entry if something meaningful changed
  const hasVisibleChange = parsed.data.status || parsed.data.priority ||
    parsed.data.assignee || parsed.data.dueDate || titleChanged;

  const updatedHistory = hasVisibleChange
    ? [...(existing[0].history ?? []), historyEntry]
    : (existing[0].history ?? []);

  const [task] = await db
    .update(tasksTable)
    .set({ ...updates, history: updatedHistory })
    .where(eq(tasksTable.id, params.data.id))
    .returning();

  // 2026-12-01: aviso a Claudio cuando Ricardo (u otro técnico) cierra una tarea urgente
  const quien = (req as any).user?.username;
  if (parsed.data.status === "completado" && existing[0].status !== "completado" && task.priority === "urgente" && quien && quien !== "admin") {
    const casa = task.unitId === 100 ? "Recepción" : task.unitId === 101 ? "Áreas Comunes" : `PAS ${task.unitId}`;
    await avisar(["admin"], { title: "✅ Tarea urgente completada", body: `${casa} · ${task.title} (${(req as any).user?.displayName || quien})`, tag: `hecha-${task.id}` });
  }

  res.json(UpdateTaskResponse.parse(task));
});

router.delete("/tasks/:id", async (req, res): Promise<void> => {
  const raw = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(raw, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  const [task] = await db
    .delete(tasksTable)
    .where(eq(tasksTable.id, id))
    .returning();

  if (!task) {
    res.status(404).json({ error: "Tarea no encontrada" });
    return;
  }

  res.sendStatus(204);
});

router.post("/tasks/:id/photo", async (req, res): Promise<void> => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const id = parseInt(rawId, 10);
  if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }

  const photoType = req.query["type"] as string;
  if (photoType !== "start" && photoType !== "complete") {
    res.status(400).json({ error: "type debe ser 'start' o 'complete'" });
    return;
  }

  const { data } = req.body as { data?: string };
  if (!data || !data.startsWith("data:")) {
    res.status(400).json({ error: "Se requiere campo 'data' con una imagen en base64" });
    return;
  }

  const existing = await db.select().from(tasksTable).where(eq(tasksTable.id, id));
  if (!existing[0]) { res.status(404).json({ error: "Tarea no encontrada" }); return; }

  try {
    // Upload to Cloudinary
    const result = await cloudinary.uploader.upload(data, {
      folder: `porta-al-sole/tasks/${id}`,
      public_id: `${photoType}_${Date.now()}`,
      overwrite: false,
      resource_type: "image",
      transformation: [{ quality: "auto", fetch_format: "auto" }],
    });

    const photoUrl = result.secure_url;

    // Append to the photos array instead of overwriting
    const existingPhotos: string[] =
      (photoType === "start"
        ? existing[0].photosStart
        : existing[0].photosComplete) ?? [];

    const newPhotos = [...existingPhotos, photoUrl];

    const updateData = photoType === "start"
      ? {
          photoStart: existing[0].photoStart ?? photoUrl, // keep original, set if first
          photosStart: newPhotos,
        }
      : {
          photoComplete: existing[0].photoComplete ?? photoUrl,
          photosComplete: newPhotos,
        };

    // If it's the very first photo, also set the legacy single field
    if (photoType === "start" && !existing[0].photoStart) {
      updateData.photoStart = photoUrl;
    }
    if (photoType === "complete" && !existing[0].photoComplete) {
      updateData.photoComplete = photoUrl;
    }

    const [task] = await db
      .update(tasksTable)
      .set(updateData)
      .where(eq(tasksTable.id, id))
      .returning();

    res.json(task);
  } catch (err) {
    req.log.error({ err }, "Cloudinary upload failed");
    res.status(500).json({ error: "Error al subir la foto" });
  }
});

router.post("/tasks/:id/notes", async (req, res): Promise<void> => {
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

  const existing = await db
    .select()
    .from(tasksTable)
    .where(eq(tasksTable.id, params.data.id));

  if (!existing[0]) {
    res.status(404).json({ error: "Tarea no encontrada" });
    return;
  }

  const historyEntry = {
    date: today(),
    action: parsed.data.note,
    user: parsed.data.user,
  };

  const updatedHistory = [...(existing[0].history ?? []), historyEntry];

  const [task] = await db
    .update(tasksTable)
    .set({ history: updatedHistory })
    .where(eq(tasksTable.id, params.data.id))
    .returning();

  res.json(AddTaskNoteResponse.parse(task));
});

function buildUpdateAction(data: {
  status?: string;
  priority?: string;
  assignee?: string;
  dueDate?: string;
}): string {
  const parts: string[] = [];
  if (data.status) {
    const statusLabels: Record<string, string> = {
      pendiente: "Pendiente",
      en_proceso: "En Proceso",
      completado: "Completado",
    };
    parts.push(`Estado → ${statusLabels[data.status] ?? data.status}`);
  }
  if (data.priority) {
    const priorityLabels: Record<string, string> = {
      urgente: "Urgente",
      normal: "Normal",
      programado: "Programado",
    };
    parts.push(`Prioridad → ${priorityLabels[data.priority] ?? data.priority}`);
  }
  if (data.assignee) parts.push(`Asignado → ${data.assignee}`);
  if (data.dueDate) parts.push(`Fecha límite → ${data.dueDate}`);
  return parts.length > 0 ? parts.join(", ") : "Tarea actualizada";
}

logger.info("Tasks router loaded");

export default router;
